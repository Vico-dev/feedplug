const test = require('node:test');
const assert = require('node:assert/strict');

test.beforeEach(t => t.mock.method(console, 'log', () => {}));

// B-STOP2 — plafond d'ingestion synchrone (MAX_INGEST_PRODUCTS).
// On fixe le plafond à 3 AVANT de require() le module : la constante est lue
// au runtime (Number(process.env.MAX_INGEST_PRODUCTS || 5000)) dans le handler,
// donc l'override prend effet par appel.
process.env.MAX_INGEST_PRODUCTS = '3';

const { ingestCsvFromUrl } = require('../../ingestion/csv.js');

/** Prisma stub minimal : aucune écriture réelle, lectures vides. */
function createPrismaStub() {
  return {
    async $executeRawUnsafe() {
      return 1;
    },
    async $queryRawUnsafe() {
      return [];
    },
  };
}

/** Génère un CSV avec un header + `count` lignes de données. */
function buildCsv(count) {
  const lines = ['id,title,price'];
  for (let i = 0; i < count; i++) {
    lines.push(`SKU-${i},Produit ${i},9.99`);
  }
  return lines.join('\n');
}

test('ingestCsvFromUrl throws 413 INGEST_TOO_LARGE above MAX_INGEST_PRODUCTS', async () => {
  const prisma = createPrismaStub();
  const feed = { id: 'f1' };
  const csvText = buildCsv(5); // 5 > 3

  await assert.rejects(
    () => ingestCsvFromUrl({ prisma, feed, csvText }),
    (err) => {
      assert.equal(err.statusCode, 413);
      assert.equal(err.code, 'INGEST_TOO_LARGE');
      return true;
    }
  );
});

test('ingestCsvFromUrl does not throw the cap error below MAX_INGEST_PRODUCTS', async () => {
  const prisma = createPrismaStub();
  const feed = { id: 'f1' };
  const csvText = buildCsv(2); // 2 <= 3

  // Ne doit PAS throw pour le motif "trop volumineux". Le run se termine
  // normalement (stub renvoie [] pour les SELECT, donc tout est inséré).
  const result = await ingestCsvFromUrl({ prisma, feed, csvText });
  assert.equal(result.totalFetched, 2);
});

test('un CSV au-dessus du seuil synchrone ne touche pas le catalogue et passe par lots dans le worker', async () => {
  const sizes = [];
  const prisma = {
    async $queryRawUnsafe() { return []; },
    async $executeRawUnsafe(sql, ...params) {
      if (!/^\s*INSERT INTO "FeedItem"/.test(sql)) return 0;
      const records = params.length / 21;
      sizes.push(records);
      return records;
    },
  };
  const feed = { id: 'fixture-batch' };
  const csvText = buildCsv(5) + '\nSKU-0,Occurrence suivante,99.99';
  await assert.rejects(ingestCsvFromUrl({ prisma, feed, csvText }), { code: 'INGEST_TOO_LARGE' });
  assert.deepEqual(sizes, []);

  const original = process.env.INGEST_ROW_CHUNK;
  process.env.INGEST_ROW_CHUNK = '2';
  try {
    const result = await ingestCsvFromUrl({ prisma, feed, csvText, background: true });
    assert.equal(result.totalFetched, 6);
    assert.equal(result.totalInserted, 5);
    assert.equal(result.totalSkipped, 1);
    assert.equal(sizes.reduce((a, b) => a + b, 0), 5);
  } finally {
    if (original === undefined) delete process.env.INGEST_ROW_CHUNK;
    else process.env.INGEST_ROW_CHUNK = original;
  }
});
