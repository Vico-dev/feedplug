const test = require('node:test');
const assert = require('node:assert/strict');

// Logs d'ingestion coupés : émis depuis des contextes async (streaming), ils
// déclenchent un bug d'entrelacement du canal de report du test-runner Node
// (« Unable to deserialize cloned data ») quand les fichiers tournent en parallèle.
console.log = () => {};

// Streaming de l'ingestion CSV (fix segfault flux 70k+, incident 18/07/2026) :
//   1. le plafond background interrompt le stream SANS matérialiser le flux entier ;
//   2. le chemin SYNCHRONE garde sa garantie historique : 413 => AUCUNE écriture
//      FeedItem (les lignes sont bufferisées jusqu'au petit plafond avant tout
//      traitement) ;
//   3. le run est marqué FAILED quand le plafond est dépassé.
process.env.MAX_INGEST_PRODUCTS = '50';
process.env.MAX_INGEST_PRODUCTS_BACKGROUND = '300';

const { ingestCsvFromUrl } = require('../../ingestion/csv.js');

function buildCsv(count) {
  const lines = ['id,title,price'];
  for (let i = 0; i < count; i++) lines.push(`SKU-${i},Produit ${i},9.99`);
  return lines.join('\n');
}

function createRecordingPrisma() {
  const stats = { feedItemWrites: 0, runFailed: 0, runSuccess: 0 };
  return {
    stats,
    async $queryRawUnsafe() { return []; },
    async $executeRawUnsafe(sql, ...args) {
      const s = String(sql).trim();
      if (/^INSERT INTO "FeedItem" \(/.test(s) || /^UPDATE "FeedItem" AS fi/.test(s)) stats.feedItemWrites++;
      if (/^UPDATE "IngestionRun"/.test(s)) {
        if (args[0] === 'FAILED') stats.runFailed++;
        if (args[0] === 'SUCCESS') stats.runSuccess++;
      }
      return 1;
    },
  };
}

test('chemin synchrone : 413 au-delà du plafond => AUCUNE écriture FeedItem, run FAILED', async () => {
  const prisma = createRecordingPrisma();
  await assert.rejects(
    () => ingestCsvFromUrl({ prisma, feed: { id: 'f1' }, csvText: buildCsv(60) }), // 60 > 50
    (err) => err.code === 'INGEST_TOO_LARGE' && err.statusCode === 413
  );
  assert.equal(prisma.stats.feedItemWrites, 0,
    'garantie historique : aucun produit écrit quand l\'import synchrone est refusé');
  assert.equal(prisma.stats.runFailed, 1, 'le run est marqué FAILED');
});

test('chemin background : le plafond interrompt le stream (413), run FAILED', async () => {
  const prisma = createRecordingPrisma();
  await assert.rejects(
    () => ingestCsvFromUrl({ prisma, feed: { id: 'f1' }, csvText: buildCsv(400), background: true }), // 400 > 300
    (err) => err.code === 'INGEST_TOO_LARGE' && err.statusCode === 413
  );
  assert.equal(prisma.stats.runFailed, 1, 'le run est marqué FAILED');
});

test('background sous le plafond : streaming complet, counts corrects, run SUCCESS', async () => {
  process.env.INGEST_ROW_CHUNK = '64'; // plusieurs tranches sur 250 lignes
  try {
    const prisma = createRecordingPrisma();
    const result = await ingestCsvFromUrl({ prisma, feed: { id: 'f1' }, csvText: buildCsv(250), background: true });
    assert.equal(result.totalFetched, 250);
    assert.equal(result.totalInserted, 250);
    assert.equal(prisma.stats.runSuccess, 1);
    assert.equal(prisma.stats.runFailed, 0);
  } finally {
    delete process.env.INGEST_ROW_CHUNK;
  }
});

test('CSV vide : diagnostic empty_or_invalid conservé', async () => {
  const prisma = createRecordingPrisma();
  const result = await ingestCsvFromUrl({ prisma, feed: { id: 'f1' }, csvText: 'id,title,price' });
  assert.equal(result.totalFetched, 0);
  assert.equal(result.diagnostic.skipReason, 'empty_or_invalid');
});
