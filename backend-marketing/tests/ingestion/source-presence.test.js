const test = require('node:test');
const assert = require('node:assert/strict');

const {
  decideSourceReconciliation,
  reconcileSourcePresence,
} = require('../../domains/ingestion/source-presence');

test('réconciliation : un instantané crédible autorise l’archivage', () => {
  const result = decideSourceReconciliation({ activeItems: 7856, seenItems: 4008 });
  assert.equal(result.archive, true);
  assert.equal(result.status, 'APPLIED');
});

test('réconciliation : un flux vide ne désactive jamais le catalogue', () => {
  const result = decideSourceReconciliation({ activeItems: 7856, seenItems: 0 });
  assert.equal(result.archive, false);
  assert.equal(result.status, 'SKIPPED_EMPTY');
});

test('réconciliation : une chute anormale conserve les produits existants', () => {
  const result = decideSourceReconciliation({ activeItems: 4000, seenItems: 100 });
  assert.equal(result.archive, false);
  assert.equal(result.status, 'SKIPPED_SUSPICIOUS');
});

test('réconciliation : réactive les produits revus puis archive seulement les absents', async () => {
  const calls = [];
  const prisma = {
    async $queryRawUnsafe(sql) {
      calls.push(String(sql));
      if (String(sql).includes('sourceactive = true')) return [{ n: 100 }];
      if (String(sql).includes('sourceactive = false')) return [{ n: 2 }];
      return [];
    },
    async $executeRawUnsafe(sql) {
      calls.push(String(sql));
      return String(sql).includes('SET sourceactive = false') ? 4 : 96;
    },
  };

  const result = await reconcileSourcePresence(prisma, {
    feedId: 'feed-1',
    runStartedAt: '2026-09-20T10:00:00.000Z',
    seenOriginIds: Array.from({ length: 96 }, (_, index) => `sku-${index}`),
  });

  assert.equal(result.archived, 4);
  assert.equal(result.reactivated, 2);
  assert.equal(result.status, 'APPLIED');
  assert.ok(calls.some((sql) => sql.includes('SET lastseenat')));
  assert.ok(calls.some((sql) => sql.includes('SET sourceactive = false')));
});

test('réconciliation : un flux suspect réactive les produits vus sans archiver les autres', async () => {
  let archiveCalls = 0;
  const prisma = {
    async $queryRawUnsafe(sql) {
      if (String(sql).includes('sourceactive = true')) return [{ n: 1000 }];
      if (String(sql).includes('sourceactive = false')) return [{ n: 1 }];
      return [];
    },
    async $executeRawUnsafe(sql) {
      if (String(sql).includes('SET sourceactive = false')) archiveCalls += 1;
      return 10;
    },
  };

  const result = await reconcileSourcePresence(prisma, {
    feedId: 'feed-1',
    runStartedAt: '2026-09-20T10:00:00.000Z',
    seenOriginIds: ['sku-1'],
  });

  assert.equal(result.archived, 0);
  assert.equal(result.reactivated, 1);
  assert.equal(result.status, 'SKIPPED_SUSPICIOUS');
  assert.equal(archiveCalls, 0);
});

test('réconciliation : deux imports simultanés ne peuvent pas archiver le catalogue', async () => {
  let archiveCalls = 0;
  const prisma = {
    async $queryRawUnsafe(sql) {
      const query = String(sql);
      if (query.includes('FROM "IngestionRun"')) return [{ n: 1 }];
      if (query.includes('sourceactive = true')) return [{ n: 100 }];
      if (query.includes('sourceactive = false')) return [{ n: 0 }];
      return [];
    },
    async $executeRawUnsafe(sql) {
      if (String(sql).includes('SET sourceactive = false')) archiveCalls += 1;
      return 1;
    },
  };

  const result = await reconcileSourcePresence(prisma, {
    feedId: 'feed-1',
    runId: 'run-1',
    runStartedAt: '2026-09-20T10:00:00.000Z',
    seenOriginIds: Array.from({ length: 95 }, (_, index) => `sku-${index}`),
  });

  assert.equal(result.status, 'SKIPPED_CONCURRENT');
  assert.equal(result.archived, 0);
  assert.equal(archiveCalls, 0);
});
