const test = require('node:test');
const assert = require('node:assert/strict');

// Logs d'ingestion coupés : émis depuis des contextes async (streaming), ils
// déclenchent un bug d'entrelacement du canal de report du test-runner Node
// (« Unable to deserialize cloned data ») quand les fichiers tournent en parallèle.
console.log = () => {};

// Sprint 2 (B-PROPER) puis fix OOM (18/07/2026) — vérifie que ingestCsvFromUrl
// précharge les lignes existantes par LOOKUP BATCHÉ BORNÉ À LA TRANCHE
// (originid = ANY, colonnes utiles seulement — plus de SELECT * du feed entier,
// et toujours aucun SELECT par produit = N+1 supprimé) et produit les bons
// counts insert/update sur un petit jeu.
process.env.MAX_INGEST_PRODUCTS = '1000';
const { ingestCsvFromUrl } = require('../../ingestion/csv.js');

function buildCsv(rows) {
  const lines = ['id,title,price'];
  for (const r of rows) lines.push(`${r.id},${r.title},${r.price}`);
  return lines.join('\n');
}

// Stub Prisma instrumenté : compte les requêtes par "type" pour prouver l'absence
// de SELECT par produit et le bornage du préchargement à la tranche.
function createInstrumentedPrisma(existing) {
  const stats = { perProductSelect: 0, bulkPreload: 0, fullFeedPreload: 0, preloadIdCounts: [], inserts: 0, updates: 0, otherSelect: 0, lastSeenBulk: 0, sourcePresenceArchive: 0 };
  const existingRows = existing.map((e, i) => ({
    id: `existing-${i}`,
    feedid: 'f1',
    originid: e.id,
    contenthash: '__force_update__', // hash différent => déclenche un UPDATE
    customfields: {},
  }));
  return {
    stats,
    async $queryRawUnsafe(sql, ...args) {
      const s = String(sql);
      // Préchargement batché borné à la tranche : originid = ANY($2::text[]).
      if (/FROM "FeedItem" WHERE feedid = \$1::text AND originid = ANY\(\$2::text\[\]\)/.test(s)) {
        stats.bulkPreload++;
        const requested = new Set((args[1] || []).map(String));
        stats.preloadIdCounts.push(requested.size);
        return existingRows.filter((row) => requested.has(String(row.originid)));
      }
      // Ancien préchargement du feed ENTIER (SELECT * sans clause originid) :
      // ne doit PLUS exister (c'était le pic mémoire O(catalogue)).
      if (/SELECT \* FROM "FeedItem" WHERE feedid = \$1::text\s*$/.test(s.trim())) {
        stats.fullFeedPreload++;
        return existingRows;
      }
      // SELECT par produit (ne doit PAS arriver quand le préchargement marche).
      if (/originid = \$2::text LIMIT 1/.test(s)) {
        stats.perProductSelect++;
        return [];
      }
      if (/COUNT\(\*\)::int AS n[\s\S]*sourceactive = true/.test(s)) {
        return [{ n: existingRows.length }];
      }
      if (/COUNT\(\*\)::int AS n[\s\S]*sourceactive = false/.test(s)) {
        return [{ n: 0 }];
      }
      stats.otherSelect++;
      return [];
    },
    async $executeRawUnsafe(sql) {
      const s = String(sql);
      if (/^\s*INSERT INTO "FeedItem"/.test(s)) stats.inserts++;
      // Marquage « vu dans le flux » : UNE seule requête groupée pour tout le lot
      // (jamais une par produit). Compté à part pour ne pas le confondre avec les
      // mises à jour de produits.
      else if (/^\s*UPDATE "FeedItem"\s+SET lastseenat/.test(s)) stats.lastSeenBulk++;
      else if (/SET sourceactive = false/.test(s)) stats.sourcePresenceArchive++;
      else if (/^\s*UPDATE "FeedItem"/.test(s)) stats.updates++;
      return 1;
    },
  };
}

test('ingestCsvFromUrl: préchargement batché borné à la tranche, 0 SELECT par produit, counts corrects', async () => {
  // 1 produit existant (A => update car hash différent) + 1 nouveau (B => insert).
  const prisma = createInstrumentedPrisma([{ id: 'A' }]);
  const feed = { id: 'f1', mappingJson: {} };
  const csvText = buildCsv([
    { id: 'A', title: 'Produit A', price: '10.00' },
    { id: 'B', title: 'Produit B', price: '20.00' },
  ]);

  const result = await ingestCsvFromUrl({ prisma, feed, csvText });

  assert.equal(prisma.stats.bulkPreload, 1, 'un seul préchargement batché (2 lignes = 1 tranche)');
  assert.equal(prisma.stats.fullFeedPreload, 0, 'plus JAMAIS de SELECT * du feed entier (fix OOM)');
  assert.equal(prisma.stats.perProductSelect, 0, 'aucun SELECT par produit (N+1 supprimé)');
  assert.deepEqual(prisma.stats.preloadIdCounts, [2], 'le préchargement ne demande que les originids de la tranche');
  assert.equal(prisma.stats.inserts, 1, '1 insert (B nouveau)');
  assert.equal(prisma.stats.updates, 1, '1 update (A existant, hash changé)');
  // Le marquage « vu dans le flux » (base de la purge des produits délistés) doit se
  // faire en UNE requête groupée, jamais une par produit.
  assert.equal(prisma.stats.lastSeenBulk, 1, 'lastseenat bumpé en 1 seule requête groupée');
  assert.equal(result.totalInserted, 1);
  assert.equal(result.totalUpdated, 1);
});

test('ingestCsvFromUrl: le flux est traité par tranches (INGEST_ROW_CHUNK), préchargements bornés', async () => {
  process.env.INGEST_ROW_CHUNK = '100';
  try {
    const prisma = createInstrumentedPrisma([]);
    const feed = { id: 'f1', mappingJson: {} };
    const rows = [];
    for (let i = 0; i < 350; i++) rows.push({ id: `S-${i}`, title: `Produit ${i}`, price: '9.99' });

    const result = await ingestCsvFromUrl({ prisma, feed, csvText: buildCsv(rows) });

    assert.equal(result.totalFetched, 350);
    assert.equal(result.totalInserted, 350);
    // ceil(350/100) = 4 tranches => 4 préchargements, chacun <= 100 originids.
    assert.equal(prisma.stats.bulkPreload, 4, '1 préchargement par tranche');
    assert.ok(prisma.stats.preloadIdCounts.every((n) => n <= 100),
      `chaque préchargement est borné à la tranche (vu: ${prisma.stats.preloadIdCounts.join(',')})`);
    assert.equal(prisma.stats.fullFeedPreload, 0, 'jamais de SELECT * du feed entier');
    assert.equal(prisma.stats.perProductSelect, 0, 'jamais de SELECT par produit');
  } finally {
    delete process.env.INGEST_ROW_CHUNK;
  }
});

test('validates persisted rows beyond the preview and preserves zero without turning negatives positive', async () => {
  const prisma = createInstrumentedPrisma([]);
  const writes = [];
  const execute = prisma.$executeRawUnsafe.bind(prisma);
  prisma.$executeRawUnsafe = async (sql, ...args) => {
    if (/^\s*INSERT INTO "FeedItem"/.test(sql)) {
      const columns = sql.match(/INSERT INTO "FeedItem"\s*\(([^)]+)\)/)[1].split(',').map(v => v.trim().replaceAll('"', ''));
      for (let i = 0; i < args.length; i += columns.length) writes.push(Object.fromEntries(columns.map((col, n) => [col, args[i+n]])));
    }
    return execute(sql, ...args);
  };
  const rows = Array.from({ length: 25 }, (_, i) => ({ id: `Q${i}`, title: `Produit ${i}`, price: i === 24 ? '-3' : i === 23 ? '0' : '9.99' }));
  await ingestCsvFromUrl({ prisma, feed: { id: 'f1', mappingJson: {} }, csvText: buildCsv(rows) });
  const negative = writes.find(row => row.originid === 'Q24');
  assert.equal(negative.price, null);
  assert.ok(JSON.parse(negative.customfields)._importIssues.some(issue => issue.field === 'price'));
  assert.equal(writes.find(row => row.originid === 'Q23').price, 0);
});
