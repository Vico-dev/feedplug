'use strict';
const test = require('node:test');
const assert = require('node:assert');
const {
  normalizeGtin,
  pickBestAsin,
  resolveAsinBatch,
} = require('../../domains/amazon-affiliate/asin-resolver');
const {
  MAX_PRICE_AGE_MS,
  isOfferFresh,
  toComparatorOffer,
} = require('../../domains/amazon-affiliate/offers');

// ── Résolution GTIN -> ASIN ──────────────────────────────────────────────────

test('normalizeGtin : accepte EAN-8/UPC-12/EAN-13/GTIN-14, rejette le reste', () => {
  assert.strictEqual(normalizeGtin('3574661534954'), '3574661534954'); // EAN-13
  assert.strictEqual(normalizeGtin('  012345678905 '), '012345678905'); // UPC-12
  assert.strictEqual(normalizeGtin('12345678'), '12345678');           // EAN-8
  assert.strictEqual(normalizeGtin('ean: 3574-661-534-954'), '3574661534954'); // nettoie
  assert.strictEqual(normalizeGtin('123'), '');        // trop court
  assert.strictEqual(normalizeGtin('ABCDEFGH'), '');   // pas de chiffres
  assert.strictEqual(normalizeGtin(null), '');
});

test('pickBestAsin : prend le 1er résultat AVEC prix, sinon rien', () => {
  assert.strictEqual(pickBestAsin([{ asin: 'A1', price: 10 }, { asin: 'A2', price: 5 }]), 'A1');
  // Un résultat sans prix n'est pas une offre : on préfère AUCUNE offre à une fausse.
  assert.strictEqual(pickBestAsin([{ asin: 'A1', price: null }]), null);
  assert.strictEqual(pickBestAsin([]), null);
  assert.strictEqual(pickBestAsin(null), null);
});

// mockPrisma : cache ASIN en mémoire.
function mockPrisma(seed = {}) {
  const store = new Map(Object.entries(seed)); // gtin -> { asin, notfound }
  return {
    store,
    async $queryRawUnsafe(sql, gtin) {
      if (/FROM "AmazonAsinMap"/.test(sql)) {
        const hit = store.get(gtin);
        return hit ? [{ asin: hit.asin, notfound: hit.notfound }] : [];
      }
      return [];
    },
    async $executeRawUnsafe(sql, _id, gtin, _mk, asin, notfound) {
      if (/INSERT INTO "AmazonAsinMap"/.test(sql)) store.set(gtin, { asin, notfound });
      return 1;
    },
  };
}

test('resolveAsinBatch : un GTIN déjà en cache ne coûte AUCUNE requête', async () => {
  const prisma = mockPrisma({ '3574661534954': { asin: 'B0CACHED', notfound: false } });
  const fetchImpl = () => { throw new Error('aucun appel réseau ne devrait avoir lieu'); };
  const r = await resolveAsinBatch(prisma, ['3574661534954'], { fetchImpl, budget: 10 });
  assert.strictEqual(r.spent, 0);
  assert.strictEqual(r.resolved.get('3574661534954'), 'B0CACHED');
});

test('resolveAsinBatch : un ÉCHEC est mémorisé — il ne re-brûle pas de quota', async () => {
  // notfound = true en cache : on ne doit pas retenter, et ne rien résoudre.
  const prisma = mockPrisma({ '3574661534954': { asin: null, notfound: true } });
  const fetchImpl = () => { throw new Error('ne doit pas retenter un échec mémorisé'); };
  const r = await resolveAsinBatch(prisma, ['3574661534954'], { fetchImpl, budget: 10 });
  assert.strictEqual(r.spent, 0);
  assert.strictEqual(r.resolved.size, 0);
});

test('resolveAsinBatch : respecte le BUDGET et reporte le reste (protection du quota)', async () => {
  const prisma = mockPrisma();
  const env = { AMAZON_CREATORS_CLIENT_ID: 'c', AMAZON_CREATORS_CLIENT_SECRET: 's', AMAZON_PARTNER_TAG: 't' };
  const { resetTokenCache } = require('../../domains/amazon-affiliate/creators-api');
  resetTokenCache();
  let searchCalls = 0;
  const fetchImpl = async (url) => {
    if (String(url).includes('/auth/o2/token')) {
      return { ok: true, json: async () => ({ access_token: 'tok', expires_in: 3600 }) };
    }
    searchCalls++;
    return { ok: true, json: async () => ({ searchResult: { items: [{ asin: `B${searchCalls}`, offersV2: { listings: [{ price: { amount: 9.9, currency: 'EUR' } }] } }] } }) };
  };

  const gtins = ['3574661534954', '012345678905', '4006381333931'];
  const r = await resolveAsinBatch(prisma, gtins, { env, fetchImpl, budget: 2 });

  assert.strictEqual(r.spent, 2);        // budget respecté
  assert.strictEqual(r.skipped, 1);      // le 3e est reporté, pas forcé
  assert.strictEqual(r.remaining, 0);
  assert.strictEqual(r.resolved.size, 2);
  resetTokenCache();
});

// ── Offres (conformité 24 h) ─────────────────────────────────────────────────

test('isOfferFresh : 24 h est une limite de LICENCE, pas une optimisation', () => {
  const now = Date.parse('2026-07-14T12:00:00Z');
  assert.strictEqual(isOfferFresh(new Date(now - 1000), now), true);
  assert.strictEqual(isOfferFresh(new Date(now - MAX_PRICE_AGE_MS + 60_000), now), true);
  // Au-delà de 24 h : NON servable (interdiction de conserver un prix Amazon).
  assert.strictEqual(isOfferFresh(new Date(now - MAX_PRICE_AGE_MS - 1), now), false);
  assert.strictEqual(isOfferFresh(null, now), false); // pas de date => périmé
  assert.strictEqual(isOfferFresh('pas une date', now), false);
});

test('toComparatorOffer : même format que les autres marchands, préfixe amazon:', () => {
  const o = toComparatorOffer({
    asin: 'B08N5WRWNW', price: 49.99, currency: 'EUR', instock: true,
    detailurl: 'https://www.amazon.fr/dp/B08N5WRWNW?tag=feedplug-21',
  });
  assert.strictEqual(o.offerId, 'amazon:B08N5WRWNW');
  assert.strictEqual(o.merchant, 'Amazon');
  assert.strictEqual(o.price, 49.99);
  assert.strictEqual(o.source, 'amazon');
  assert.match(o.visitUrl, /tag=feedplug-21/);
});

test('toComparatorOffer : une offre sans prix n’est pas comparable => écartée', () => {
  assert.strictEqual(toComparatorOffer({ asin: 'B1', price: null }), null);
  assert.strictEqual(toComparatorOffer(null), null);
});
