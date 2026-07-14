'use strict';
const test = require('node:test');
const assert = require('node:assert');
const {
  shouldPurgeDelisted,
  purgeDelistedItems,
  DEFAULT_MIN_SEEN_RATIO,
} = require('../../domains/comparator/delisted');

// ── Le garde-fou (c'est LUI qui empêche un flux buggé de vider le catalogue) ──

test('shouldPurgeDelisted : flux crédible => purge autorisée', () => {
  const v = shouldPurgeDelisted({ itemsBefore: 1000, itemsSeen: 980 });
  assert.strictEqual(v.purge, true);
});

test('shouldPurgeDelisted : quelques délistages normaux => purge autorisée', () => {
  // 1000 -> 900 : le marchand a retiré 100 produits. Cas nominal.
  assert.strictEqual(shouldPurgeDelisted({ itemsBefore: 1000, itemsSeen: 900 }).purge, true);
  // Pile au seuil (50 %) : autorisé.
  assert.strictEqual(shouldPurgeDelisted({ itemsBefore: 1000, itemsSeen: 500 }).purge, true);
});

test('shouldPurgeDelisted : FLUX VIDE => on ne purge PAS (panne, pas délistage total)', () => {
  const v = shouldPurgeDelisted({ itemsBefore: 2777, itemsSeen: 0 });
  assert.strictEqual(v.purge, false);
  assert.match(v.reason, /flux vide/);
});

test('shouldPurgeDelisted : CHUTE SUSPECTE => on ne purge PAS (un bug ne doit pas vider le catalogue)', () => {
  // Le flux ne renvoie que 10 % du catalogue : export partiel probable.
  const v = shouldPurgeDelisted({ itemsBefore: 2777, itemsSeen: 250 });
  assert.strictEqual(v.purge, false);
  assert.match(v.reason, /suspect/);
  // On préfère garder des offres périmées plutôt qu'anéantir le catalogue.
});

test('shouldPurgeDelisted : catalogue initialement vide => rien à purger', () => {
  assert.strictEqual(shouldPurgeDelisted({ itemsBefore: 0, itemsSeen: 500 }).purge, false);
});

test('shouldPurgeDelisted : seuil configurable', () => {
  // Avec un seuil très permissif, une grosse chute passe.
  assert.strictEqual(shouldPurgeDelisted({ itemsBefore: 1000, itemsSeen: 200, minSeenRatio: 0.1 }).purge, true);
  // Avec un seuil strict, même une petite chute est refusée.
  assert.strictEqual(shouldPurgeDelisted({ itemsBefore: 1000, itemsSeen: 900, minSeenRatio: 0.95 }).purge, false);
  assert.strictEqual(DEFAULT_MIN_SEEN_RATIO, 0.5);
});

// ── purgeDelistedItems (DB mockée) ───────────────────────────────────────────

function mockPrisma(countBefore) {
  const calls = [];
  return {
    calls,
    async $queryRawUnsafe() { return [{ n: countBefore }]; },
    async $executeRawUnsafe(sql, ...params) { calls.push({ sql, params }); return 7; },
  };
}

test('purgeDelistedItems : supprime les non-revus quand le flux est crédible', async () => {
  const prisma = mockPrisma(1000);
  const r = await purgeDelistedItems(prisma, 'feed-1', new Date('2026-07-14T10:00:00Z'), { itemsSeen: 950 });
  assert.strictEqual(r.purged, 7);
  assert.strictEqual(prisma.calls.length, 1);
  // La suppression cible bien lastseenat (et NON updatedat : les produits au prix stable
  // sont skippés par l'ingestion, leur updatedat ne bouge pas → ils seraient effacés à tort).
  assert.match(prisma.calls[0].sql, /DELETE FROM "FeedItem"/);
  assert.match(prisma.calls[0].sql, /lastseenat/);
  assert.doesNotMatch(prisma.calls[0].sql, /updatedat/);
});

test('purgeDelistedItems : flux suspect => AUCUNE suppression exécutée', async () => {
  const prisma = mockPrisma(2777);
  const r = await purgeDelistedItems(prisma, 'feed-1', new Date(), { itemsSeen: 3 });
  assert.strictEqual(r.purged, 0);
  assert.strictEqual(prisma.calls.length, 0); // le DELETE n'a même pas été tenté
  assert.match(r.reason, /suspect/);
});
