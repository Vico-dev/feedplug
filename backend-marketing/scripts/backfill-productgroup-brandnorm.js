'use strict';
// Backfille ProductGroup.brandnorm sur le stock existant, en JS (brandKey = normalize +
// canonicalize par alias), pour coller EXACTEMENT au blocking du matching (pas de divergence
// unaccent SQL, et prise en compte des alias marque).
// À lancer : après la migration 066, PUIS de nouveau après la 068 + seed des alias (idempotent).
// Usage : DATABASE_URL=... node scripts/backfill-productgroup-brandnorm.js
const { PrismaClient } = require('@prisma/client');
const { brandKey, loadBrandAliasMap } = require('../domains/comparator/matching');

const BATCH = 500;

(async () => {
  const url = process.env.DATABASE_URL || process.env.SMOKE_DB;
  const prisma = new PrismaClient(url ? { datasources: { db: { url } } } : undefined);
  let scanned = 0;
  let updated = 0;
  try {
    // Table d'alias absente (avant migr. 068) → map vide → brandKey = normalizeBrand seul.
    const aliasMap = await loadBrandAliasMap(prisma).catch(() => new Map());
    // Traite par pages d'id (stable, indépendant de brandnorm qu'on modifie).
    let cursor = '';
    for (;;) {
      const rows = await prisma.$queryRawUnsafe(
        `SELECT id, brand, brandnorm
         FROM "ProductGroup"
         WHERE id > $1::text AND brand IS NOT NULL
         ORDER BY id ASC
         LIMIT ${BATCH}`,
        cursor,
      );
      if (rows.length === 0) break;
      for (const r of rows) {
        scanned++;
        const next = brandKey(r.brand, aliasMap);
        if (next !== (r.brandnorm ?? null)) {
          await prisma.$executeRawUnsafe(
            `UPDATE "ProductGroup" SET brandnorm = $1::text WHERE id = $2::text`,
            next,
            r.id,
          );
          updated++;
        }
      }
      cursor = rows[rows.length - 1].id;
    }
    console.log('[backfill-brandnorm]', JSON.stringify({ scanned, updated }));
  } finally {
    await prisma.$disconnect();
  }
})().catch((e) => {
  console.error('[backfill-brandnorm] FAIL:', e.message);
  process.exit(1);
});
