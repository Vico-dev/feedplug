const { randomUUID } = require('node:crypto');
const { buildShopifyAdminGraphqlUrl, normalizeShopifyShop } = require('./config');
const { getPlan } = require('./managed-pricing');
const { lockShopifyInstallation } = require('./provisioning');

const PARTNER_API_VERSION = '2026-10';
const MANAGED_SUBSCRIPTION_PREFIX = 'shopify-app-pricing:';
const SUBSCRIPTION_QUERY = `
  query FeedPlugActiveSubscription($appId: ID!, $shopId: ID!) {
    activeSubscription(appId: $appId, shopId: $shopId) {
      app { id }
      shop { id myshopifyDomain }
      legacySubscriptionId
      billingPeriod
      cancelAtEndOfCycle
      trialEndsAt
      currentBillingCycle { endTime }
      items {
        handle
        price { currency ... on FlatRatePrice { amount } }
      }
    }
  }
`;

function isConfigured(env = process.env) {
  return Boolean(env.SHOPIFY_PARTNER_API_TOKEN);
}

async function graphql(fetchImpl, url, token, query, variables) {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
    body: JSON.stringify({ query, variables }),
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error(`Consultation Shopify indisponible (HTTP ${response.status})`);
  const body = await response.json();
  if (body.errors?.length || !body.data) throw new Error('Consultation Shopify incomplète');
  return body.data;
}

async function findShopifyBillingConnection(db, accountId, shop) {
  const rows = await db.$queryRawUnsafe(
    `SELECT DISTINCT a.id AS accountid, c.id AS credentialid, c.secretjson->>'shop' AS shop
     FROM "Account" a
     JOIN "FeedSource" s ON s.accountid = a.id
     JOIN "Credential" c ON c.id = s.credentialid AND c.accountid = a.id
     WHERE a.billing_provider = 'SHOPIFY' AND s.connector = 'SHOPIFY' AND s.status = 'ACTIVE'
       AND c.connector = 'SHOPIFY' AND COALESCE(c.secretjson->>'appId', 'listed') = 'listed'
       AND c.secretjson->>'auditId' IS NULL
       AND COALESCE(s.configjson->>'shop', s.configjson->>'Shop') = c.secretjson->>'shop'
       AND ($1::text IS NULL OR a.id = $1::text)
       AND ($2::text IS NULL OR c.secretjson->>'shop' = $2::text)
     LIMIT 2`,
    accountId || null, shop || null,
  );
  if (rows.length > 1) throw new Error('Connexion de facturation Shopify ambiguë');
  return rows[0] || null;
}

function readSubscription(data, { appId, shopId, shop }) {
  if (!Object.hasOwn(data, 'activeSubscription')) throw new Error('Réponse Shopify App Pricing incomplète');
  const current = data.activeSubscription;
  if (current === null) return null;
  if (current.app?.id !== appId || current.shop?.id !== shopId ||
      normalizeShopifyShop(current.shop?.myshopifyDomain) !== shop) {
    throw new Error('Abonnement Shopify reçu pour une autre installation');
  }
  // The contract is active even when Shopify has retired the price it uses.
  const matchingItems = (current.items || []).filter(item => getPlan(item.handle)?.handle);
  const [item] = matchingItems;
  const price = item?.price;
  const plan = getPlan(item?.handle);
  if (matchingItems.length !== 1 || price?.amount == null || price.amount === '' ||
      !Number.isFinite(Number(price.amount)) || Number(price.amount) < 0 ||
      !/^[A-Z]{3}$/.test(price.currency || '') || !['EVERY_30_DAYS', 'ANNUAL'].includes(current.billingPeriod)) {
    throw new Error('Forfait Shopify App Pricing inconnu ou incomplet');
  }
  const amount = Number(price.amount);
  return {
    shopify_subscription_id: /^gid:\/\/shopify\/AppSubscription\/\d+$/.test(current.legacySubscriptionId)
      ? current.legacySubscriptionId
      : `${MANAGED_SUBSCRIPTION_PREFIX}${appId}:${shopId}`,
    plan_key: plan.handle.toUpperCase(),
    price_amount: amount,
    currency: price.currency,
    interval: current.billingPeriod,
    status: 'ACTIVE',
    cancel_at_end_of_cycle: current.cancelAtEndOfCycle === true,
    trial_ends_at: current.trialEndsAt || null,
    current_period_end: current.currentBillingCycle?.endTime || null,
    test_mode: amount === 0 && plan.priceAmount > 0,
    includesAI: plan.includesAI,
  };
}

async function persistSubscription(tx, target, subscription) {
  const accountId = target.accountid;
  const shop = target.shop;
  const subscriptionId = subscription?.shopify_subscription_id || null;
  if (subscription) {
    const saved = await tx.$executeRawUnsafe(
      `INSERT INTO shopify_subscriptions
        (id, accountid, shop_domain, shopify_subscription_id, plan_key, price_amount, currency,
         interval, status, trial_ends_at, current_period_end, test_mode)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE', $9::timestamptz, $10::timestamptz, $11)
       ON CONFLICT (shopify_subscription_id) DO UPDATE SET
         plan_key = EXCLUDED.plan_key, price_amount = EXCLUDED.price_amount, currency = EXCLUDED.currency,
         interval = EXCLUDED.interval, status = 'ACTIVE', trial_ends_at = EXCLUDED.trial_ends_at,
         current_period_end = EXCLUDED.current_period_end, test_mode = EXCLUDED.test_mode,
         cancelled_at = NULL, updatedat = NOW()
       WHERE shopify_subscriptions.accountid = EXCLUDED.accountid
         AND shopify_subscriptions.shop_domain = EXCLUDED.shop_domain`,
      randomUUID(), accountId, shop, subscriptionId, subscription.plan_key, subscription.price_amount,
      subscription.currency, subscription.interval, subscription.trial_ends_at,
      subscription.current_period_end, subscription.test_mode,
    );
    if (saved !== 1) throw new Error('Abonnement Shopify déjà associé à un autre compte');
  }

  await tx.$executeRawUnsafe(
    `UPDATE shopify_subscriptions SET status = 'CANCELLED', cancelled_at = NOW(), updatedat = NOW()
     WHERE accountid = $1 AND shop_domain = $2
       AND (status = 'ACTIVE' OR ($3::text IS NOT NULL AND status = 'PENDING'))
       AND ($3::text IS NULL OR shopify_subscription_id <> $3::text)`,
    accountId, shop, subscriptionId,
  );

  if (subscription) {
    await tx.$executeRawUnsafe(
      `UPDATE "Account" SET plan = $2, billingstatus = 'active', addonia = $3,
         paymentgraceuntil = NULL, updatedat = NOW()
       WHERE id = $1 AND billing_provider = 'SHOPIFY'
         AND (plan IS DISTINCT FROM $2 OR billingstatus IS DISTINCT FROM 'active'
              OR addonia IS DISTINCT FROM $3 OR paymentgraceuntil IS NOT NULL)`,
      accountId, subscription.plan_key, subscription.includesAI,
    );
  } else {
    await tx.$executeRawUnsafe(
      `UPDATE "Account" SET billingstatus = 'pending', addonia = false, updatedat = NOW()
       WHERE id = $1 AND billing_provider = 'SHOPIFY' AND billingstatus = 'active'
         AND NOT EXISTS (SELECT 1 FROM shopify_subscriptions WHERE accountid = $1 AND status = 'ACTIVE')`,
      accountId,
    );
  }
}

async function syncSubscription({ prisma, accountId, shop, resolveCredential, fetchImpl = fetch, env = process.env }) {
  if (!isConfigured(env) || (!accountId && !shop)) return undefined;
  const normalizedShop = shop == null ? null : normalizeShopifyShop(shop);
  if (shop != null && !normalizedShop) throw new Error('Boutique Shopify invalide');
  const target = await findShopifyBillingConnection(prisma, accountId, normalizedShop);
  if (!target) return undefined;
  const partnerId = env.SHOPIFY_PARTNER_ID;
  const appId = env.SHOPIFY_PARTNER_APP_ID;
  if (!/^\d+$/.test(partnerId) || !/^gid:\/\/shopify\/App\/\d+$/.test(appId)) {
    throw new Error('Configuration Shopify Partner incomplète');
  }
  const credential = await resolveCredential(target);
  if (!credential?.accessToken || credential.shop !== target.shop) throw new Error('Connexion Shopify indisponible');
  const admin = await graphql(fetchImpl, buildShopifyAdminGraphqlUrl(target.shop), credential.accessToken, 'query FeedPlugBillingShop { shop { id } }');
  const shopId = admin.shop?.id;
  if (!/^gid:\/\/shopify\/Shop\/\d+$/.test(shopId)) throw new Error('Identifiant de boutique Shopify indisponible');

  return prisma.$transaction(async tx => {
    // Keep the read and write ordered for simultaneous redirects and webhooks.
    await lockShopifyInstallation(tx, 'SHOPIFY', target.shop);
    const connected = await findShopifyBillingConnection(tx, target.accountid, target.shop);
    if (connected?.credentialid !== target.credentialid) throw new Error('La connexion Shopify a changé');
    const data = await graphql(
      fetchImpl, `https://partners.shopify.com/${partnerId}/api/${PARTNER_API_VERSION}/graphql.json`,
      env.SHOPIFY_PARTNER_API_TOKEN, SUBSCRIPTION_QUERY, { appId, shopId },
    );
    const subscription = readSubscription(data, { appId, shopId, shop: target.shop });
    await persistSubscription(tx, target, subscription);
    return subscription;
  }, { maxWait: 5000, timeout: 15000 });
}

module.exports = { isConfigured, syncSubscription, MANAGED_SUBSCRIPTION_PREFIX };
