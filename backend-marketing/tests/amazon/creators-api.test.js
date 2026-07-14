'use strict';
const test = require('node:test');
const assert = require('node:assert');
const {
  chunkAsins,
  buildGetItemsBody,
  buildSearchItemsBody,
  parseItem,
  extractItems,
  isAmazonConfigured,
  resetTokenCache,
  getAccessToken,
  getItems,
  MAX_ITEMS_PER_CALL,
} = require('../../domains/amazon-affiliate/creators-api');

const ENV = {
  AMAZON_CREATORS_CLIENT_ID: 'cid',
  AMAZON_CREATORS_CLIENT_SECRET: 'secret',
  AMAZON_PARTNER_TAG: 'feedplug-21',
};

test('chunkAsins : lots de 10 max (limite dure de l’API)', () => {
  const asins = Array.from({ length: 23 }, (_, i) => `A${i}`);
  const chunks = chunkAsins(asins);
  assert.strictEqual(chunks.length, 3);
  assert.strictEqual(chunks[0].length, MAX_ITEMS_PER_CALL);
  assert.strictEqual(chunks[2].length, 3);
  assert.deepStrictEqual(chunkAsins([]), []);
});

test('buildGetItemsBody : itemIdType ASIN, tronque à 10, porte le partnerTag', () => {
  const body = buildGetItemsBody({
    asins: Array.from({ length: 15 }, (_, i) => `A${i}`),
    partnerTag: 'feedplug-21',
    marketplace: 'www.amazon.fr',
  });
  assert.strictEqual(body.itemIdType, 'ASIN');
  assert.strictEqual(body.itemIds.length, 10);
  assert.strictEqual(body.partnerTag, 'feedplug-21');
  assert.strictEqual(body.partnerType, 'Associates');
  assert.strictEqual(body.marketplace, 'www.amazon.fr');
  assert.ok(body.resources.includes('offersV2.listings.price'));
});

test('buildSearchItemsBody : passe le GTIN en mot-clé (pas de lookup EAN natif)', () => {
  const body = buildSearchItemsBody({ keywords: '3574661534954', partnerTag: 'feedplug-21' });
  assert.strictEqual(body.keywords, '3574661534954');
  assert.strictEqual(body.partnerType, 'Associates');
});

test('parseItem : normalise un item complet', () => {
  const item = {
    asin: 'B08N5WRWNW',
    detailPageUrl: 'https://www.amazon.fr/dp/B08N5WRWNW?tag=feedplug-21',
    itemInfo: { title: { displayValue: 'Echo Dot' } },
    images: { primary: { large: { url: 'https://img/echo.jpg' } } },
    offersV2: { listings: [{ price: { amount: 49.99, currency: 'EUR' }, availability: { type: 'Now' } }] },
  };
  const o = parseItem(item);
  assert.strictEqual(o.asin, 'B08N5WRWNW');
  assert.strictEqual(o.price, 49.99);
  assert.strictEqual(o.currency, 'EUR');
  assert.strictEqual(o.title, 'Echo Dot');
  assert.strictEqual(o.inStock, true);
  assert.match(o.detailUrl, /tag=feedplug-21/);
});

test('parseItem : DÉFENSIF — tolère des chemins alternatifs et l’absence de prix', () => {
  // Chemin alternatif (offers au lieu de offersV2) : le parsing ne doit pas casser.
  const alt = parseItem({
    ASIN: 'B01',
    offers: { listings: [{ price: { amount: 10, currency: 'EUR' } }] },
  });
  assert.strictEqual(alt.asin, 'B01');
  assert.strictEqual(alt.price, 10);

  // Sans prix : l'offre existe mais price = null (non comparable en aval).
  const noPrice = parseItem({ asin: 'B02', itemInfo: { title: { displayValue: 'X' } } });
  assert.strictEqual(noPrice.price, null);
  assert.strictEqual(noPrice.inStock, null); // pas d'info dispo => on ne PRÉTEND pas en stock

  // Sans ASIN : inexploitable.
  assert.strictEqual(parseItem({ itemInfo: {} }), null);
  assert.strictEqual(parseItem(null), null);
});

test('parseItem : ne prétend pas "en stock" quand Amazon dit indisponible', () => {
  const o = parseItem({
    asin: 'B03',
    offersV2: { listings: [{ price: { amount: 5, currency: 'EUR' }, availability: { message: 'Currently out of stock' } }] },
  });
  assert.strictEqual(o.inStock, false);
});

test('extractItems : tolère les différents emballages de réponse', () => {
  assert.strictEqual(extractItems({ itemsResult: { items: [1, 2] } }).length, 2);
  assert.strictEqual(extractItems({ searchResult: { items: [1] } }).length, 1);
  assert.strictEqual(extractItems({ items: [1, 2, 3] }).length, 3);
  assert.deepStrictEqual(extractItems({}), []);
  assert.deepStrictEqual(extractItems(null), []);
});

test('isAmazonConfigured : exige les 3 secrets', () => {
  assert.strictEqual(isAmazonConfigured(ENV), true);
  assert.strictEqual(isAmazonConfigured({ ...ENV, AMAZON_PARTNER_TAG: '' }), false);
  assert.strictEqual(isAmazonConfigured({}), false);
});

test('getAccessToken : met le jeton en cache et ne rappelle pas OAuth', async () => {
  resetTokenCache();
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return { ok: true, json: async () => ({ access_token: 'Atza|xyz', expires_in: 3600 }) };
  };
  const t1 = await getAccessToken({ env: ENV, fetchImpl, now: 1_000_000 });
  const t2 = await getAccessToken({ env: ENV, fetchImpl, now: 1_000_000 + 60_000 });
  assert.strictEqual(t1, 'Atza|xyz');
  assert.strictEqual(t2, 'Atza|xyz');
  assert.strictEqual(calls, 1); // 2e appel servi par le cache
  resetTokenCache();
});

test('getItems : erreur typée AMAZON_THROTTLED sur 429 (pour reculer, pas insister)', async () => {
  resetTokenCache();
  const fetchImpl = async (url) => {
    if (String(url).includes('/auth/o2/token')) {
      return { ok: true, json: async () => ({ access_token: 'tok', expires_in: 3600 }) };
    }
    return { ok: false, status: 429, text: async () => 'Too Many Requests' };
  };
  await assert.rejects(
    () => getItems(['B08N5WRWNW'], { env: ENV, fetchImpl }),
    (e) => e.code === 'AMAZON_THROTTLED',
  );
  resetTokenCache();
});

test('getItems : liste vide => aucun appel réseau', async () => {
  const fetchImpl = () => { throw new Error('ne doit pas être appelé'); };
  assert.deepStrictEqual(await getItems([], { env: ENV, fetchImpl }), []);
});
