#!/usr/bin/env node
'use strict';

/**
 * scripts/check-ingest-memory.js — vérifie le pic mémoire de l'ingestion par
 * tranches sur un flux SYNTHÉTIQUE de 100k lignes (gabarit AWIN : ~20 colonnes,
 * descriptions longues), puis du matching par tranches sur les 100k offres.
 *
 * Contexte : incident prod 18/07/2026 — les jobs INGESTION_RUN segfaultaient
 * (signal 11) à 2 Gi sur des flux ~12k. L'import chargeait TOUT en mémoire
 * (CSV parsé entier + SELECT * des existants + index de matching du compte).
 *
 * Usage (simuler un conteneur serré via le plafond de heap V8) :
 *   node --max-old-space-size=768 scripts/check-ingest-memory.js
 *   ROWS=100000 node --max-old-space-size=768 scripts/check-ingest-memory.js
 *
 * Sort en code 1 si le pic de heap dépasse MAX_HEAP_MB (défaut 700).
 */

const ROWS = Number(process.env.ROWS || 100000);
const MAX_HEAP_MB = Number(process.env.MAX_HEAP_MB || 700);

process.env.MAX_INGEST_PRODUCTS_BACKGROUND = String(Math.max(200000, ROWS + 1));
process.env.COMPARATOR_RECONCILE_LIMIT = String(Math.max(200000, ROWS + 1));

const { ingestCsvFromUrl } = require('../ingestion/csv.js');
const { reconcileFeed } = require('../domains/comparator/matching.js');

const mb = (n) => Math.round(n / 1024 / 1024);
let peakHeap = 0;
let peakRss = 0;
function sample() {
  const m = process.memoryUsage();
  if (m.heapUsed > peakHeap) peakHeap = m.heapUsed;
  if (m.rss > peakRss) peakRss = m.rss;
}
const sampler = setInterval(sample, 100);
sampler.unref();

/** CSV synthétique gabarit AWIN : colonnes larges, descriptions ~400 chars. */
function buildSyntheticCsv(rows) {
  const header = 'aw_product_id,product_name,brand_name,aw_deep_link,merchant_image_url,description,search_price,currency,ean,mpn,category_name,merchant_category,delivery_cost,in_stock,stock_quantity,colour,product_short_description,specifications,condition,last_updated';
  const parts = [header];
  const lorem = 'Description produit détaillée avec caractéristiques techniques matériaux dimensions couleurs entretien conseils utilisation garantie fabricant livraison retours '.repeat(3);
  for (let i = 0; i < rows; i++) {
    const brand = 'Marque' + (i % 400);
    const ean = i % 3 === 0 ? String(4000000000000 + i) : '';
    parts.push([
      'P' + i,
      `Produit synthétique ${brand} modèle ${i} taille ${i % 50} coloris ${i % 12}`,
      brand,
      `https://example.com/p/${i}?aff=1`,
      `https://img.example.com/${i}.jpg`,
      '"' + lorem + i + '"',
      (9.99 + (i % 500)).toFixed(2),
      'EUR',
      ean,
      i % 5 === 0 ? 'MPN-' + (i % 20000) : '',
      'Mode > Vetements > Categorie ' + (i % 40),
      'cat-' + (i % 40),
      '4.99',
      'yes',
      String(i % 100),
      'coloris ' + (i % 12),
      `Produit court ${i}`,
      `spec-a:${i % 7};spec-b:${i % 13}`,
      'new',
      '2026-07-18 03:00:00',
    ].join(','));
  }
  return parts.join('\n');
}

/** Stub Prisma no-op : lectures vides, écritures comptées (pas de DB). */
function createStubPrisma() {
  const stats = { queries: 0, writes: 0 };
  return {
    stats,
    async $queryRawUnsafe() { stats.queries++; return []; },
    async $executeRawUnsafe() { stats.writes++; return 1; },
  };
}

/** Stub matching : sert les 100k offres par pages keyset, lookups vides. */
function createMatchingStubPrisma(rows) {
  const stats = { queries: 0, writes: 0 };
  return {
    stats,
    async $queryRawUnsafe(sql, ...args) {
      stats.queries++;
      const s = String(sql);
      if (/FROM "FeedItem"\s+WHERE feedid = \$1::text AND id > \$2::text/.test(s)) {
        const lastId = args[1];
        const take = Number(args[2]);
        // ids zero-paddés => l'ordre lexicographique suit l'ordre numérique.
        const start = lastId === '' ? 0 : Number(lastId.slice(2)) + 1;
        const page = [];
        for (let i = start; i < Math.min(rows, start + take); i++) {
          const brand = 'Marque' + (i % 400);
          page.push({
            id: 'it' + String(i).padStart(7, '0'),
            originid: 'P' + i,
            title: `Produit synthétique ${brand} modèle ${i} taille ${i % 50} coloris ${i % 12}`,
            brand,
            gtin: i % 3 === 0 ? String(4000000000000 + i) : null,
            mpn: i % 5 === 0 ? 'MPN-' + (i % 20000) : null,
            imageurl: `https://img.example.com/${i}.jpg`,
            price: 9.99 + (i % 500),
            currency: 'EUR',
          });
        }
        return page;
      }
      if (/INSERT INTO "ProductGroup"/.test(s) && /RETURNING/.test(s)) return [];
      return [];
    },
    async $executeRawUnsafe() { stats.writes++; return 1; },
  };
}

async function main() {
  console.log(`— Flux synthétique: ${ROWS} lignes, plafond heap testé: ${MAX_HEAP_MB} Mo —`);
  const csvText = buildSyntheticCsv(ROWS);
  console.log(`CSV brut: ${mb(Buffer.byteLength(csvText))} Mo`);
  sample();
  const baseline = process.memoryUsage().heapUsed;

  // Neutralise les logs verbeux de l'ingestion pendant le run.
  const origLog = console.log;
  console.log = () => {};
  const t0 = Date.now();
  const result = await ingestCsvFromUrl({
    prisma: createStubPrisma(),
    feed: { id: 'feed-bench', mappingJson: {} },
    csvText,
    background: true,
  });
  console.log = origLog;
  sample();
  console.log(`Ingestion: ${result.totalFetched} lignes en ${((Date.now() - t0) / 1000).toFixed(1)}s ` +
    `(inserted=${result.totalInserted})`);
  console.log(`  heap pic: ${mb(peakHeap)} Mo (baseline ${mb(baseline)} Mo), rss pic: ${mb(peakRss)} Mo`);

  // Matching par tranches sur le même volume.
  const t1 = Date.now();
  console.log = () => {};
  const res = await reconcileFeed(createMatchingStubPrisma(ROWS), 'feed-bench', 'acct-bench');
  console.log = origLog;
  sample();
  console.log(`Matching: ${res.total} offres (${res.matched} matchées) en ${((Date.now() - t1) / 1000).toFixed(1)}s`);
  console.log(`  heap pic cumulé: ${mb(peakHeap)} Mo, rss pic: ${mb(peakRss)} Mo`);

  if (mb(peakHeap) > MAX_HEAP_MB) {
    console.error(`❌ Pic de heap ${mb(peakHeap)} Mo > plafond ${MAX_HEAP_MB} Mo`);
    process.exit(1);
  }
  console.log(`✅ Pic de heap ${mb(peakHeap)} Mo <= ${MAX_HEAP_MB} Mo`);
}

main().catch((e) => { console.error(e); process.exit(1); });
