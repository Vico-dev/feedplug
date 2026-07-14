'use strict';

/**
 * domains/amazon-affiliate/asin-resolver.js
 *
 * Résolution GTIN/EAN -> ASIN, avec cache PERMANENT (table AmazonAsinMap).
 *
 * Pourquoi un cache permanent, et pourquoi il est vital :
 * la Creators API n'expose pas de lookup par code-barres (`itemIdType` = ASIN
 * uniquement). Pour atteindre un ASIN depuis un GTIN, il faut passer par
 * `searchItems` avec le GTIN en mot-clé : **1 requête par produit**. Or le quota
 * démarre à 8 640 requêtes/jour et n'augmente qu'avec le CA généré.
 * On ne peut donc payer cette résolution qu'UNE FOIS par produit — d'où le cache.
 * Et on mémorise aussi les ÉCHECS (`notfound`), sinon les produits absents d'Amazon
 * re-brûleraient du quota à chaque passage.
 *
 * Un ASIN n'est PAS une donnée de prix : la licence Associates autorise à le conserver.
 * (Les prix, eux, sont plafonnés à 24 h — voir offers.js.)
 */

const crypto = require('crypto');
const { searchItems, DEFAULT_MARKETPLACE } = require('./creators-api');

/**
 * Normalise un GTIN : chiffres uniquement, longueur plausible (EAN-8/UPC-12/EAN-13/GTIN-14).
 * PUR. Retourne '' si invalide — on ne veut pas gaspiller du quota sur une saisie sale.
 */
function normalizeGtin(raw) {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (![8, 12, 13, 14].includes(digits.length)) return '';
  return digits;
}

/**
 * Choisit l'ASIN à retenir parmi les résultats d'une recherche par GTIN. PUR.
 *
 * Honnêteté sur la limite : la recherche par mot-clé n'est PAS un lookup exact.
 * Amazon indexe les EAN, donc le bon produit sort quasi toujours en tête — mais rien
 * ne le garantit, et la réponse ne renvoie pas le GTIN pour qu'on puisse recouper.
 * On applique donc une règle prudente : on ne retient QUE le premier résultat, et
 * uniquement s'il porte un prix (un résultat sans prix n'est pas une offre utile).
 * Retourne null si rien d'exploitable — mieux vaut aucune offre qu'une fausse offre.
 */
function pickBestAsin(results) {
  const list = Array.isArray(results) ? results : [];
  const first = list.find((r) => r && r.asin && r.price != null);
  return first ? first.asin : null;
}

/** Lit le mapping en cache. Retourne { asin, notfound } ou null si jamais résolu. */
async function readCachedAsin(prisma, gtin, marketplace) {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT asin, notfound FROM "AmazonAsinMap"
     WHERE gtin = $1::text AND marketplace = $2::text LIMIT 1`,
    gtin, marketplace,
  );
  const r = rows && rows[0];
  return r ? { asin: r.asin || null, notfound: Boolean(r.notfound) } : null;
}

/** Écrit (ou met à jour) le mapping. Idempotent sur (gtin, marketplace). */
async function writeCachedAsin(prisma, { gtin, marketplace, asin }) {
  await prisma.$executeRawUnsafe(
    `INSERT INTO "AmazonAsinMap" (id, gtin, marketplace, asin, notfound, resolvedat, createdat, updatedat)
     VALUES ($1::text, $2::text, $3::text, $4::text, $5::boolean, now(), now(), now())
     ON CONFLICT (gtin, marketplace) DO UPDATE SET
       asin = EXCLUDED.asin,
       notfound = EXCLUDED.notfound,
       resolvedat = now(),
       updatedat = now()`,
    crypto.randomUUID(), gtin, marketplace, asin || null, !asin,
  );
}

/**
 * Résout un GTIN en ASIN. Consomme au plus UNE requête Amazon, et zéro si déjà en cache
 * (succès comme échec). Retourne l'ASIN ou null.
 */
async function resolveAsin(prisma, rawGtin, { env = process.env, fetchImpl, marketplace = DEFAULT_MARKETPLACE } = {}) {
  const gtin = normalizeGtin(rawGtin);
  if (!gtin) return null;

  const cached = await readCachedAsin(prisma, gtin, marketplace);
  if (cached) return cached.notfound ? null : cached.asin; // succès ET échec sont mémorisés

  const results = await searchItems(gtin, { env, fetchImpl, marketplace, itemCount: 3 });
  const asin = pickBestAsin(results);
  await writeCachedAsin(prisma, { gtin, marketplace, asin });
  return asin;
}

/**
 * Résout un lot de GTIN, en respectant un BUDGET de requêtes (protection du quota).
 * Les GTIN déjà en cache ne coûtent rien et ne consomment pas le budget.
 * Retourne { resolved: Map(gtin -> asin), spent, remaining, skipped }.
 * `skipped` = GTIN non tentés faute de budget : ils seront traités au prochain passage.
 */
async function resolveAsinBatch(prisma, gtins, { env = process.env, fetchImpl, marketplace = DEFAULT_MARKETPLACE, budget = 500 } = {}) {
  const resolved = new Map();
  let spent = 0;
  let skipped = 0;

  for (const raw of (gtins || [])) {
    const gtin = normalizeGtin(raw);
    if (!gtin || resolved.has(gtin)) continue;

    const cached = await readCachedAsin(prisma, gtin, marketplace);
    if (cached) {
      if (!cached.notfound && cached.asin) resolved.set(gtin, cached.asin);
      continue; // gratuit : aucun appel réseau
    }
    if (spent >= budget) { skipped++; continue; } // budget épuisé : on s'arrête là, sans forcer

    try {
      const results = await searchItems(gtin, { env, fetchImpl, marketplace, itemCount: 3 });
      spent++;
      const asin = pickBestAsin(results);
      await writeCachedAsin(prisma, { gtin, marketplace, asin });
      if (asin) resolved.set(gtin, asin);
    } catch (e) {
      if (e && e.code === 'AMAZON_THROTTLED') break; // 429 : on recule, on n'insiste pas
      throw e;
    }
  }

  return { resolved, spent, remaining: Math.max(0, budget - spent), skipped };
}

module.exports = {
  normalizeGtin,
  pickBestAsin,
  readCachedAsin,
  writeCachedAsin,
  resolveAsin,
  resolveAsinBatch,
};
