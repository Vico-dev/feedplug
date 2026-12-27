const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { buildShopifyAdminGraphqlUrl } = require('../domains/shopify/config');
const { shopifyPlanForAccount } = require('../lib/plan-limits');
const { calculateQualityScore } = require('../scoring/quality');

const PAGE_SIZE = 200;
const WRITE_SIZE = 500;
const VARIANTS_QUERY = `query FeedPlugCatalogPage($first: Int!, $filter: String!) {
  productVariants(first: $first, sortKey: ID, query: $filter) {
    pageInfo { hasNextPage }
    nodes {
      id title sku price compareAtPrice inventoryQuantity availableForSale updatedAt
      product {
        id title handle description descriptionHtml vendor productType tags status createdAt updatedAt
        featuredImage { url }
      }
    }
  }
}`;

async function fetchPage({ url, accessToken, afterId, fetchImpl }) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await fetchImpl(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
      body: JSON.stringify({ query: VARIANTS_QUERY, variables: { first: PAGE_SIZE, filter: `id:>${afterId}` } }),
    });
    const body = response.ok ? await response.json() : null;
    const throttled = response.status === 429 || body?.errors?.some(error => error.extensions?.code === 'THROTTLED');
    if (throttled && attempt < 4) {
      const { requestedQueryCost = 0, throttleStatus } = body?.extensions?.cost || {};
      const retrySeconds = Number(response.headers.get('retry-after'));
      const refillSeconds = throttleStatus?.restoreRate > 0
        ? (requestedQueryCost - throttleStatus.currentlyAvailable) / throttleStatus.restoreRate : 0;
      await delay(1000 * Math.min(20, Math.max(retrySeconds || 0, refillSeconds, attempt + 1)));
      continue;
    }
    if (!response.ok || body?.errors?.length || !Array.isArray(body?.data?.productVariants?.nodes)
      || typeof body.data.productVariants.pageInfo?.hasNextPage !== 'boolean') {
      throw new Error(`Impossible de lire le catalogue Shopify (HTTP ${response.status}).`);
    }
    return body.data.productVariants;
  }
}

async function fetchManagedShopifyCatalog({ shop, accessToken, toItems, fetchImpl = fetch }) {
  const url = buildShopifyAdminGraphqlUrl(shop);
  const technicalCap = Number(process.env.MAX_INGEST_PRODUCTS_BACKGROUND) || 200000;
  const items = [];
  let afterId = 0n;
  for (;;) {
    // Chaque tranche a son propre filtre ID : la pagination Shopify est bornée à 25 000 par ensemble.
    const page = await fetchPage({ url, accessToken, afterId: afterId.toString(), fetchImpl });
    for (const { product, ...variant } of page.nodes) {
      const match = /^gid:\/\/shopify\/ProductVariant\/(\d+)$/.exec(variant.id);
      if (!match || BigInt(match[1]) <= afterId || !product?.id || !product?.handle) {
        throw new Error('Page du catalogue Shopify incomplète ou hors ordre.');
      }
      afterId = BigInt(match[1]);
      items.push(...toItems({
        ...product,
        variants: { edges: [{ node: variant }] },
        images: { edges: product.featuredImage ? [{ node: product.featuredImage }] : [] },
      }));
      if (items.length > technicalCap) {
        throw Object.assign(new Error(`Le catalogue Shopify dépasse ${technicalCap} variantes.`), { statusCode: 413, code: 'INGEST_TOO_LARGE' });
      }
    }
    if (!page.pageInfo.hasNextPage) return items;
    if (page.nodes.length === 0) throw new Error('Page du catalogue Shopify vide avant la fin.');
  }
}

async function getManagedCatalogAccount(db, feedId, lock = false) {
  const [account] = await db.$queryRawUnsafe(
    `SELECT a.id, a.billing_provider, a.plan, a.billingstatus, a.paymentgraceuntil
     FROM "Feed" f JOIN "Account" a ON a.id = f.accountid
     JOIN "FeedSource" s ON s.id = f.sourceid AND s.accountid = a.id
     WHERE f.id = $1 AND a.billing_provider = 'SHOPIFY' AND s.connector = 'SHOPIFY'
     ${lock ? 'FOR NO KEY UPDATE OF a' : ''}`,
    feedId,
  );
  return account || null;
}

function selectCatalogChanges(items, existingRows, relatedRows, otherProductKeys, productLimit, complete) {
  const itemIds = new Set(items.map(item => item.originId));
  const staleIds = (complete ? existingRows : relatedRows).filter(row => !itemIds.has(row.originId)).map(row => row.id);
  const stale = new Set(staleIds);
  const existingById = new Map(existingRows.map(row => [row.originId, row]));
  const occupied = new Set(otherProductKeys);
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.url)) groups.set(item.url, []);
    groups.get(item.url).push(item);
  }
  const existingProductKeys = new Set(existingRows.map(row => row.url || row.id));
  if (!complete) {
    for (const row of existingRows) {
      if (!stale.has(row.id) && !itemIds.has(row.originId)) occupied.add(row.url || row.id);
    }
  }
  for (const [productKey, group] of groups) {
    if (existingProductKeys.has(productKey) || group.some(item => existingById.has(item.originId))) {
      occupied.add(productKey);
    }
  }
  const accepted = [];
  let skippedVariants = 0;
  let skippedProducts = 0;
  for (const [productKey, group] of groups) {
    if (!occupied.has(productKey) && occupied.size >= productLimit) {
      skippedVariants += group.length;
      skippedProducts++;
    } else {
      occupied.add(productKey);
      accepted.push(...group);
    }
  }
  return { accepted, existingById, staleIds, skippedVariants, skippedProducts };
}

async function writeItems(tx, feedId, items, buildSnapshot) {
  const payload = items.map(item => ({
    id: randomUUID(), originid: item.originId, url: item.url, title: item.title,
    descriptionhtml: item.descriptionHtml, descriptiontext: item.descriptionText,
    imageurl: item.imageUrl, brand: item.brand, sku: item.sku, price: item.price,
    currency: item.currency, inventory: item.inventory, publishedat: item.publishedAt,
    contenthash: item.contentHash,
  }));
  const saved = await tx.$queryRawUnsafe(`
    INSERT INTO "FeedItem" (id, feedid, originid, url, title, descriptionhtml, descriptiontext, imageurl,
      brand, sku, price, currency, inventory, publishedat, updatedat, contenthash, createdat)
    SELECT id, $1, originid, url, title, descriptionhtml, descriptiontext, imageurl,
      brand, sku, price, currency, inventory, publishedat, NOW(), contenthash, NOW()
    FROM jsonb_to_recordset($2::jsonb) AS data(id text, originid text, url text, title text,
      descriptionhtml text, descriptiontext text, imageurl text, brand text, sku text, price double precision,
      currency text, inventory integer, publishedat timestamptz, contenthash text)
    ON CONFLICT (feedid, originid) DO UPDATE SET
      url = EXCLUDED.url, title = EXCLUDED.title, descriptionhtml = EXCLUDED.descriptionhtml,
      descriptiontext = EXCLUDED.descriptiontext, imageurl = EXCLUDED.imageurl, brand = EXCLUDED.brand,
      sku = EXCLUDED.sku, price = EXCLUDED.price, currency = EXCLUDED.currency, inventory = EXCLUDED.inventory,
      publishedat = EXCLUDED.publishedat, updatedat = NOW(), contenthash = EXCLUDED.contenthash
    RETURNING id, originid`, feedId, JSON.stringify(payload));
  const snapshots = new Map(items.map(item => [item.originId, buildSnapshot(item)]));
  await tx.feedItemRevision.createMany({ data: saved.map(row => ({
    feedItemId: row.id, snapshotJson: snapshots.get(row.originid), source: 'ingestion',
  })) });
}

async function writeScores(tx, feedId, originIds) {
  const items = await tx.feedItem.findMany({ where: { feedId, originId: { in: originIds } } });
  const scores = items.map(item => {
    const { qualityScore, qualityDetails } = calculateQualityScore(item, item.customFields || {});
    return { id: randomUUID(), itemid: item.id, qualityscore: qualityScore, qualitydetails: qualityDetails };
  });
  await tx.$executeRawUnsafe(`
    INSERT INTO "ProductScore" (id, itemid, qualityscore, qualitydetails, createdat, updatedat)
    SELECT id, itemid, qualityscore, qualitydetails, NOW(), NOW()
    FROM jsonb_to_recordset($1::jsonb) AS score(id text, itemid text, qualityscore integer, qualitydetails jsonb)
    ON CONFLICT (itemid) DO UPDATE SET qualityscore = EXCLUDED.qualityscore,
      qualitydetails = EXCLUDED.qualitydetails, updatedat = NOW()`, JSON.stringify(scores));
}

async function reconcileManagedShopifyCatalog({ prisma, feed, items, complete, startedAt, buildSnapshot }) {
  return prisma.$transaction(async tx => {
    const account = await getManagedCatalogAccount(tx, feed.id, true);
    if (!account) throw new Error('La source Shopify a changé pendant la synchronisation.');
    const sourceId = feed.sourceId || feed.sourceid;
    const source = await tx.feedSource.findUnique({
      where: { id: sourceId }, select: { status: true, accountId: true, lastRunAt: true },
    });
    if (source?.status !== 'ACTIVE' || source.accountId !== account.id) {
      throw new Error('La source Shopify est en pause ou indisponible.');
    }
    if (complete && source.lastRunAt && source.lastRunAt > new Date(startedAt)) {
      throw new Error('Une synchronisation Shopify plus récente a déjà mis à jour le catalogue.');
    }
    const existingRows = await tx.feedItem.findMany({
      where: { feedId: feed.id }, select: { id: true, originId: true, url: true, contentHash: true },
    });
    const otherRows = await tx.$queryRawUnsafe(`
      SELECT DISTINCT COALESCE(NULLIF(i.url, ''), i.id) AS key
      FROM "FeedItem" i JOIN "Feed" f ON f.id = i.feedid
      WHERE f.accountid = $1 AND f.id <> $2 AND i.sourceactive = true`, account.id, feed.id);
    const incomingIds = new Set(items.map(item => item.originId));
    const relatedUrls = new Set(items.map(item => item.url));
    for (const row of existingRows) {
      if (incomingIds.has(row.originId) && row.url) relatedUrls.add(row.url);
    }
    const relatedRows = complete ? [] : existingRows.filter(row => relatedUrls.has(row.url));
    const productLimit = shopifyPlanForAccount(account).productsLimit;
    const { accepted, existingById, staleIds, skippedVariants, skippedProducts } = selectCatalogChanges(
      items, existingRows, relatedRows, otherRows.map(row => row.key), productLimit, complete,
    );
    let totalInserted = 0;
    let totalUpdated = 0;
    for (let offset = 0; offset < accepted.length; offset += WRITE_SIZE) {
      const batch = accepted.slice(offset, offset + WRITE_SIZE);
      const changes = batch.filter(item => {
        const existing = existingById.get(item.originId);
        if (!existing) { totalInserted++; return true; }
        if (existing.contentHash === item.contentHash && existing.url === item.url) return false;
        totalUpdated++;
        return true;
      });
      if (changes.length) await writeItems(tx, feed.id, changes, buildSnapshot);
      await writeScores(tx, feed.id, batch.map(item => item.originId));
    }
    for (let offset = 0; offset < staleIds.length; offset += WRITE_SIZE) {
      await tx.feedItem.deleteMany({ where: { id: { in: staleIds.slice(offset, offset + WRITE_SIZE) } } });
    }
    await tx.feedSource.update({ where: { id: sourceId }, data: { lastRunAt: new Date() } });
    return {
      totalFetched: items.length, totalInserted, totalUpdated, totalDeleted: staleIds.length,
      totalSkipped: accepted.length - totalInserted - totalUpdated + skippedVariants,
      productsSkippedByPlan: skippedProducts,
    };
  }, { maxWait: 10000, timeout: 240000 });
}

module.exports = { fetchManagedShopifyCatalog, getManagedCatalogAccount, reconcileManagedShopifyCatalog };
