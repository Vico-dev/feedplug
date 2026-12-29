'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getOptimizedContentForPlatform } = require('../../utils/platform-content');

const {
  normalizeAvailabilityForGMC,
  normalizeConditionForGMC,
  toMerchantAvailability,
  toMerchantCondition,
  priceToAmountMicros,
  parseGmcMerchantOptions,
  resolveGmcOfferId,
  buildProductInput,
  createGmcPush,
} = require('../../domains/gmc/push');

// ---------------------------------------------------------------------------
// normalizeAvailabilityForGMC (valeurs v2.1 minuscules — réutilisées Amazon/Meta)
// ---------------------------------------------------------------------------
test('normalizeAvailabilityForGMC keeps canonical v2.1 values', () => {
  assert.equal(normalizeAvailabilityForGMC('in_stock', null), 'in_stock');
  assert.equal(normalizeAvailabilityForGMC('preorder', null), 'preorder');
  assert.equal(normalizeAvailabilityForGMC('backorder', null), 'backorder');
});

test('normalizeAvailabilityForGMC maps free-text synonyms', () => {
  assert.equal(normalizeAvailabilityForGMC('Pre-Order soon', null), 'preorder');
  assert.equal(normalizeAvailabilityForGMC('on back-order', null), 'backorder');
  assert.equal(normalizeAvailabilityForGMC('In Stock now', null), 'in_stock');
  assert.equal(normalizeAvailabilityForGMC('instock', null), 'in_stock');
});

test('normalizeAvailabilityForGMC falls back on inventory then out_of_stock', () => {
  assert.equal(normalizeAvailabilityForGMC(null, 5), 'in_stock');
  assert.equal(normalizeAvailabilityForGMC(null, '3'), 'in_stock');
  assert.equal(normalizeAvailabilityForGMC(null, 0), 'out_of_stock');
  assert.equal(normalizeAvailabilityForGMC(null, null), 'out_of_stock');
  assert.equal(normalizeAvailabilityForGMC('whatever', null), 'out_of_stock');
});

// ---------------------------------------------------------------------------
// normalizeConditionForGMC
// ---------------------------------------------------------------------------
test('normalizeConditionForGMC keeps canonical values and defaults to new', () => {
  assert.equal(normalizeConditionForGMC('used'), 'used');
  assert.equal(normalizeConditionForGMC('refurbished'), 'refurbished');
  assert.equal(normalizeConditionForGMC('new'), 'new');
  assert.equal(normalizeConditionForGMC(''), 'new');
  assert.equal(normalizeConditionForGMC(null), 'new');
  assert.equal(normalizeConditionForGMC('unknown-stuff'), 'new');
});

test('normalizeConditionForGMC maps multilingual synonyms', () => {
  assert.equal(normalizeConditionForGMC('Neuf'), 'new');
  assert.equal(normalizeConditionForGMC('nuevo'), 'new');
  assert.equal(normalizeConditionForGMC('reconditionné'), 'refurbished');
  assert.equal(normalizeConditionForGMC('occasion'), 'used');
  assert.equal(normalizeConditionForGMC('second hand'), 'used');
});

// ---------------------------------------------------------------------------
// Mapping vers les enums Merchant API + prix en micros
// ---------------------------------------------------------------------------
test('toMerchantAvailability uppercases v2.1 values to Merchant API enum', () => {
  assert.equal(toMerchantAvailability('in_stock'), 'IN_STOCK');
  assert.equal(toMerchantAvailability('out_of_stock'), 'OUT_OF_STOCK');
  assert.equal(toMerchantAvailability('preorder'), 'PREORDER');
  assert.equal(toMerchantAvailability('backorder'), 'BACKORDER');
  assert.equal(toMerchantAvailability(null), 'OUT_OF_STOCK');
});

test('toMerchantCondition uppercases v2.1 values to Merchant API enum', () => {
  assert.equal(toMerchantCondition('new'), 'NEW');
  assert.equal(toMerchantCondition('refurbished'), 'REFURBISHED');
  assert.equal(toMerchantCondition('used'), 'USED');
  assert.equal(toMerchantCondition(null), 'NEW');
});

test('priceToAmountMicros converts to integer micros string, null when absent', () => {
  assert.equal(priceToAmountMicros(19.99), '19990000');
  assert.equal(priceToAmountMicros('5'), '5000000');
  assert.equal(priceToAmountMicros(0), '0');
  assert.equal(priceToAmountMicros(null), null);
  assert.equal(priceToAmountMicros(''), null);
  assert.equal(priceToAmountMicros('abc'), null);
});

// ---------------------------------------------------------------------------
// parseGmcMerchantOptions — désormais nourri par accounts.list (Merchant API)
// ---------------------------------------------------------------------------
test('parseGmcMerchantOptions parses accounts.list, dedupes and labels', () => {
  const out = parseGmcMerchantOptions({
    accounts: [
      { name: 'accounts/123', accountName: 'Boutique A' },
      { name: 'accounts/123', accountName: 'dup ignored' },
      { name: 'accounts/456' }, // pas de accountName → fallback label
    ],
  });
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], {
    merchantId: '123',
    merchantName: 'Boutique A',
    aggregatorId: '',
    label: 'Boutique A (123)',
  });
  assert.equal(out[1].merchantId, '456');
  assert.equal(out[1].merchantName, '');
  assert.equal(out[1].label, 'Merchant Center 456');
});

test('parseGmcMerchantOptions returns [] for malformed input', () => {
  assert.deepEqual(parseGmcMerchantOptions(null), []);
  assert.deepEqual(parseGmcMerchantOptions({}), []);
  assert.deepEqual(parseGmcMerchantOptions({ accounts: 'nope' }), []);
});

// ---------------------------------------------------------------------------
// resolveGmcOfferId — inchangé
// ---------------------------------------------------------------------------
test('resolveGmcOfferId uses clean originid when ≤50 chars', () => {
  assert.equal(resolveGmcOfferId({ originid: 'SKU-123', id: 'uuid-aaa' }), 'SKU-123');
  assert.equal(resolveGmcOfferId({ originId: 'SKU-CAMEL', id: 'uuid-aaa' }), 'SKU-CAMEL');
});

test('resolveGmcOfferId falls back to FeedItem id when originid >50 chars', () => {
  const longOrigin = 'X'.repeat(80);
  const out = resolveGmcOfferId({ originid: longOrigin, id: 'feeditem-uuid-36-chars-aaaaaaaaaaaa' });
  assert.equal(out, 'feeditem-uuid-36-chars-aaaaaaaaaaaa');
});

test('resolveGmcOfferId falls back to id when originid empty, and caps at 50', () => {
  assert.equal(resolveGmcOfferId({ originid: '', id: 'fallback-id' }), 'fallback-id');
  const id60 = 'Y'.repeat(60);
  assert.equal(resolveGmcOfferId({ originid: '', id: id60 }).length, 50);
});

// ---------------------------------------------------------------------------
// buildProductInput — corps ProductInput Merchant API
// ---------------------------------------------------------------------------
function stubGetOptimized(item) {
  return { title: item.title, description: item.descriptionText || '' };
}

test('buildProductInput builds a well-formed Merchant API ProductInput', () => {
  const item = {
    id: 'feed-uuid',
    originid: 'SKU-42',
    title: 'Robe rouge',
    descriptionText: '<b>Belle</b> robe',
    url: 'https://shop/p/42',
    imageurl: 'https://img/42.jpg',
    brand: 'ACME',
    sku: 'SKU-42',
    price: 19.9,
    currency: 'EUR',
    inventory: 7,
    gtin: '0123456789012',
    mpn: 'MPN-42',
    customfields: { google_product_category: 'Apparel > Dresses', condition: 'neuf' },
  };
  const pi = buildProductInput(item, {
    contentLanguage: 'fr',
    feedLabel: 'FR',
    getOptimizedContentForPlatform: stubGetOptimized,
  });

  assert.equal(pi.offerId, 'SKU-42');
  assert.equal(pi.contentLanguage, 'fr');
  assert.equal(pi.feedLabel, 'FR');
  const a = pi.productAttributes;
  assert.equal(a.title, 'Robe rouge');
  assert.equal(a.description, 'Belle robe'); // HTML stripped
  assert.equal(a.link, 'https://shop/p/42');
  assert.equal(a.imageLink, 'https://img/42.jpg');
  assert.deepEqual(a.price, { amountMicros: '19900000', currencyCode: 'EUR' });
  assert.equal(a.availability, 'IN_STOCK'); // inventory > 0, uppercased
  assert.equal(a.condition, 'NEW'); // "neuf"
  assert.deepEqual(a.gtins, ['0123456789012']); // plural array
  assert.equal(a.mpn, 'MPN-42');
  assert.equal(a.googleProductCategory, 'Apparel > Dresses');
  // plus de champ v2.1 : ni channel, ni targetCountry, ni price.value
  assert.equal(a.channel, undefined);
  assert.equal(a.targetCountry, undefined);
});

test('buildProductInput omits category, price, GTINs and MPN when absent', () => {
  const item = { id: 'id1', title: 'T', customfields: null };
  const pi = buildProductInput(item, {
    contentLanguage: 'en',
    feedLabel: 'GB',
    currencyCode: 'GBP',
    getOptimizedContentForPlatform: stubGetOptimized,
  });
  assert.equal(pi.productAttributes.googleProductCategory, undefined);
  assert.equal(pi.productAttributes.price, undefined);
  assert.equal(pi.productAttributes.gtins, undefined);
  assert.equal(pi.productAttributes.mpn, undefined);
  assert.equal(pi.productAttributes.availability, 'OUT_OF_STOCK');
  assert.equal(pi.offerId, 'id1');
});

test('buildProductInput uses destination currency fallback when item has none', () => {
  const item = { id: 'id1', title: 'T', price: 5, customfields: {} };
  const pi = buildProductInput(item, {
    contentLanguage: 'es',
    feedLabel: 'ES',
    currencyCode: 'USD',
    getOptimizedContentForPlatform: stubGetOptimized,
  });
  assert.deepEqual(pi.productAttributes.price, { amountMicros: '5000000', currencyCode: 'USD' });
});

// ---------------------------------------------------------------------------
// createGmcPush.executeGmcPush — chemin nominal via stubs (pas de réseau réel)
// ---------------------------------------------------------------------------
test('buildProductInput preserves translated text and labels only generated product text', () => {
  const item = {
    id: 'translated',
    title: 'Source translated',
    descriptionText: 'Translated description',
    generatedTranslation: { description: true },
    customfields: { optimized: { gmc: { title: 'Source language', generated: { title: true } } } },
  };
  const ctx = { contentLanguage: 'en', feedLabel: 'GB', destinationId: 'dest', getOptimizedContentForPlatform };
  const sourceInput = buildProductInput(item, ctx);
  assert.deepEqual(sourceInput.productAttributes.structuredTitle, {
    digitalSourceType: 'TRAINED_ALGORITHMIC_MEDIA', content: 'Source language',
  });
  const translatedInput = buildProductInput(item, { ...ctx, translationApplied: true });
  assert.equal(translatedInput.productAttributes.title, 'Source translated');
  assert.deepEqual(translatedInput.productAttributes.structuredDescription, {
    digitalSourceType: 'TRAINED_ALGORITHMIC_MEDIA', content: 'Translated description',
  });
});

const pushRequest = { accountId: 'acc1', userId: 'u1', feedId: 'feed1' };
const merchantId = '12345';
const source = `accounts/${merchantId}/dataSources/100`;
const externalSource = `accounts/${merchantId}/dataSources/200`;

function makeDeps(overrides = {}) {
  const calls = [];
  const offers = new Map(overrides.offers || []);
  const remote = new Map(overrides.remote || []);
  let savedSource = overrides.savedSource || null;
  let locked = false;
  const prisma = {
    queries: [],
    async $queryRawUnsafe(sql, ...args) {
      this.queries.push({ sql, args });
      if (sql.includes('FROM "Account"')) return [{ id: 'acc1', billingstatus: overrides.billingStatus ?? 'active' }];
      if (sql.includes('SELECT id FROM "Feed"')) return args[0] === 'feed1' && args[1] === 'acc1' ? [{ id: 'feed1' }] : [];
      if (sql.includes('FROM "FeedItem"')) return overrides.items ?? [
        { id: 'i1', originid: 'O1', title: 'P1', price: 10, currency: 'EUR', inventory: 1, customfields: {} },
      ];
      if (sql.includes('FROM "Rule"')) {
        if (overrides.ruleError) throw new Error('Configured rule failure');
        return [];
      }
      if (sql.includes('FROM "ExportLog"')) return [{ published: overrides.legacyHistory === true }];
      throw new Error('Unexpected query: ' + sql);
    },
    async $executeRawUnsafe(sql, ...args) {
      this.queries.push({ sql, args, write: true });
      return 1;
    },
  };
  const fetch = async (value, options = {}) => {
    const url = new URL(value);
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ url, method, body });
    assert.equal(url.origin, 'https://merchantapi.googleapis.com');
    if (url.pathname.endsWith('/dataSources')) {
      if (method === 'POST') return Response.json({ name: source });
      return Response.json({ dataSources: [] });
    }
    if (url.pathname.endsWith('/dataSources/200')) {
      return Response.json({ name: externalSource, input: 'API', primaryProductDataSource: {} });
    }
    if (method === 'GET' && /\/products\/[^/]+$/.test(url.pathname)) {
      const offer = Buffer.from(url.pathname.split('/').at(-1), 'base64url').toString().split('~').slice(2).join('~');
      if (remote.has(offer)) return Response.json({ dataSource: remote.get(offer) });
      return new Response('', { status: 404 });
    }
    if (url.pathname.endsWith('/productInputs:insert')) {
      if (body.offerId === overrides.failOffer) return new Response('invalid attribute', { status: overrides.failStatus || 400 });
      remote.set(body.offerId, source);
      return Response.json({});
    }
    if (method === 'DELETE' || method === 'PATCH') return Response.json({});
    throw new Error('Unexpected Merchant API request: ' + value);
  };
  const deps = {
    getPrisma: () => prisma,
    fetch,
    crypto: { randomUUID: () => 'log-uuid-1' },
    getActivePlatformConnectionForPush: async () => ({ id: 'conn1', merchantid: merchantId, accesstoken: 'fixture-token' }),
    refreshGMCToken: async () => 'fixture-renewed',
    filterItemsForDestinationActivation: async (items) => items,
    getOptimizedContentForPlatform: stubGetOptimized,
    translateItemsForDestination: async (_p, items) => ({ items, stats: { skipped: true } }),
    findUserById: async () => null,
    sendExportCompleteEmail: async () => {},
    buildDestinationPushLabel: () => null,
    createPushError: (message, statusCode = 400, extras = {}) => Object.assign(new Error(message), { statusCode, ...extras }),
    publicationStore: () => ({
      async lock() {
        if (locked) return null;
        locked = true;
        return 'owner';
      },
      async release() { locked = false; },
      async source() { return savedSource; },
      async saveSource(value) { savedSource = value; },
      async offers() { return [...offers].map(([offerid, confirmed]) => ({ offerid, confirmed })); },
      async hasPublication(id) { return offers.has(id); },
      async isManagedSource(id) { return id === savedSource; },
      async reserve(id) {
        if (offers.has(id)) return false;
        offers.set(id, false);
        return true;
      },
      async confirm(id) { offers.set(id, true); },
      async forget(id) { offers.delete(id); },
    }),
    ...overrides.deps,
  };
  return { deps, prisma, calls, offers };
}

test('executeGmcPush creates a dedicated source, sends each product and records ownership', async () => {
  const { deps, prisma, calls, offers } = makeDeps();
  const result = await createGmcPush(deps).executeGmcPush(pushRequest);

  assert.equal(result.succeeded, 1);
  assert.equal(result.failed, 0);
  assert.equal(result.logId, 'log-uuid-1');
  assert.match(calls.find(call => call.method === 'POST' && call.url.pathname.endsWith('/dataSources')).body.displayName, /^FeedPlug [a-f0-9]+$/);
  assert.equal(calls.find(call => call.url.pathname.endsWith('/productInputs:insert')).url.searchParams.get('dataSource'), source);
  assert.equal(offers.get('O1'), true);
  assert.ok(prisma.queries.some(query => query.write && /INSERT INTO "ExportLog"/.test(query.sql)));
});

test('executeGmcPush preserves stale offers on an incomplete push', async () => {
  const { deps, offers, calls } = makeDeps({
    savedSource: source, offers: [['older', true]], remote: [['older', source]], failOffer: 'O1',
  });
  const result = await createGmcPush(deps).executeGmcPush(pushRequest);
  assert.equal(result.failed, 1);
  assert.equal(offers.has('O1'), false);
  assert.equal(offers.has('older'), true);
  assert.equal(calls.some(call => call.method === 'DELETE'), false);
});

test('executeGmcPush removes only tracked offers from its own source after a complete empty push', async () => {
  const { deps, offers, calls } = makeDeps({
    items: [],
    savedSource: source,
    offers: [['ours', true], ['moved', true], ['ambiguous', false]],
    remote: [['ours', source], ['moved', externalSource], ['external', externalSource]],
  });
  const result = await createGmcPush(deps).executeGmcPush(pushRequest);
  assert.equal(result.total, 0);
  assert.equal(result.removed, 1);
  assert.equal(result.reconciliationPending, 1);
  const deletions = calls.filter(call => call.method === 'DELETE');
  assert.equal(deletions.length, 1);
  assert.equal(deletions[0].url.searchParams.get('dataSource'), source);
  assert.match(Buffer.from(deletions[0].url.pathname.split('/').at(-1), 'base64url').toString(), /~ours$/);
  assert.deepEqual([...offers], [['ambiguous', false]]);
});

test('executeGmcPush updates a legacy API offer in place without taking ownership', async () => {
  const { deps, offers, calls } = makeDeps({ remote: [['O1', externalSource]], legacyHistory: true });
  const result = await createGmcPush(deps).executeGmcPush(pushRequest);
  assert.equal(result.legacyUpdated, 1);
  assert.equal(offers.has('O1'), false);
  const patch = calls.find(call => call.method === 'PATCH');
  assert.equal(patch.url.searchParams.get('dataSource'), externalSource);
  assert.equal(calls.some(call => call.url.pathname.endsWith('/productInputs:insert')), false);
});

test('executeGmcPush marks connection expired and throws on 401', async () => {
  const { deps, prisma } = makeDeps({ failOffer: 'O1', failStatus: 401 });
  await assert.rejects(() => createGmcPush(deps).executeGmcPush(pushRequest),
    error => error.statusCode === 401 && error.reconnect === true);
  assert.ok(prisma.queries.some(query => query.write && /status = 'expired'/.test(query.sql)));
});

test('executeGmcPush throws when GMC is not connected', async () => {
  const { deps } = makeDeps({ deps: { getActivePlatformConnectionForPush: async () => null } });
  await assert.rejects(() => createGmcPush(deps).executeGmcPush(pushRequest),
    error => error.statusCode === 400 && /non connecté/i.test(error.message));
});

test('executeGmcPush stops before Google on billing, foreign feed and rule errors', async () => {
  for (const [options, request, status] of [
    [{ billingStatus: 'pending' }, pushRequest, 402],
    [{}, { ...pushRequest, feedId: 'other-feed' }, 404],
    [{ ruleError: true }, pushRequest, 503],
  ]) {
    const { deps, calls } = makeDeps(options);
    await assert.rejects(() => createGmcPush(deps).executeGmcPush(request), error => error.statusCode === status);
    assert.deepEqual(calls, []);
  }
});
