const test = require('node:test');
const assert = require('node:assert/strict');

// Logs d'ingestion coupés : émis depuis des contextes async (streaming), ils
// déclenchent un bug d'entrelacement du canal de report du test-runner Node
// (« Unable to deserialize cloned data ») quand les fichiers tournent en parallèle.
console.log = () => {};

// Import par lots (flux >10k) — vérifie que :
//   1. les écritures FeedItem partent en multi-row VALUES par paquets de
//      INGEST_WRITE_BATCH (500), donc nb de requêtes = ceil(N/500), pas N ;
//   2. le plafond background (MAX_INGEST_PRODUCTS_BACKGROUND) remplace le
//      plafond synchrone quand background: true (worker Cloud Tasks) ;
//   3. les révisions partent aussi par lots, dans une table distincte.
process.env.MAX_INGEST_PRODUCTS = '100';
process.env.MAX_INGEST_PRODUCTS_BACKGROUND = '5000';

const { ingestCsvFromUrl } = require('../../ingestion/csv.js');

function buildCsv(count) {
  const lines = ['id,title,price'];
  for (let i = 0; i < count; i++) lines.push(`SKU-${i},Produit ${i},9.99`);
  return lines.join('\n');
}

function createCountingPrisma() {
  const stats = { feedItemInsertStmts: 0, feedItemInsertRows: 0, revisionStmts: 0, updates: 0 };
  return {
    stats,
    async $queryRawUnsafe() { return []; },
    async $executeRawUnsafe(sql, ...args) {
      const s = String(sql).trim();
      if (/^INSERT INTO "FeedItem" \(/.test(s)) {
        stats.feedItemInsertStmts++;
        stats.feedItemInsertRows += args.length / 21; // FEEDITEM_INSERT_COLUMNS
      } else if (/^INSERT INTO "FeedItemRevision"/.test(s)) {
        stats.revisionStmts++;
      } else if (/^UPDATE "FeedItem" AS fi/.test(s)) {
        stats.updates++;
      }
      return 1;
    },
  };
}

test('flux de 1200 produits : ceil(1200/500) = 3 INSERT multi-row, pas 1200', async () => {
  const prisma = createCountingPrisma();
  const result = await ingestCsvFromUrl({
    prisma,
    feed: { id: 'f1', mappingJson: {} },
    csvText: buildCsv(1200),
    background: true, // 1200 > MAX_INGEST_PRODUCTS (100), <= plafond background
  });

  assert.equal(result.totalInserted, 1200);
  assert.equal(prisma.stats.feedItemInsertRows, 1200, 'toutes les lignes insérées');
  assert.equal(prisma.stats.feedItemInsertStmts, 3, '3 requêtes INSERT (lots de 500)');
  assert.equal(prisma.stats.revisionStmts, 3, 'révisions par lots elles aussi');
});

test('background: true lève le plafond synchrone (413 sinon)', async () => {
  const prisma = createCountingPrisma();
  const csvText = buildCsv(150); // > 100 (sync), <= 5000 (background)

  await assert.rejects(
    () => ingestCsvFromUrl({ prisma, feed: { id: 'f1' }, csvText }),
    (err) => err.code === 'INGEST_TOO_LARGE' && err.statusCode === 413,
    'chemin synchrone : toujours plafonné'
  );

  const result = await ingestCsvFromUrl({ prisma, feed: { id: 'f1' }, csvText, background: true });
  assert.equal(result.totalFetched, 150, 'chemin background : accepté');
});

test('le plafond background reste un garde-fou (413 au-delà)', async () => {
  process.env.MAX_INGEST_PRODUCTS_BACKGROUND = '120';
  try {
    const prisma = createCountingPrisma();
    await assert.rejects(
      () => ingestCsvFromUrl({ prisma, feed: { id: 'f1' }, csvText: buildCsv(150), background: true }),
      (err) => err.code === 'INGEST_TOO_LARGE' && err.statusCode === 413
    );
  } finally {
    process.env.MAX_INGEST_PRODUCTS_BACKGROUND = '5000';
  }
});
