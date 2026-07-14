'use strict';

/**
 * domains/amazon-affiliate/offers.js
 *
 * Offres Amazon courantes, servies comme SECONDE OFFRE sur les fiches du comparateur.
 *
 * ⚠️ CONTRAINTE DE LICENCE, NON NÉGOCIABLE :
 * la licence Amazon Associates INTERDIT de conserver des données de prix au-delà de
 * **24 heures**. Toute la logique ci-dessous découle de là :
 *   - on ne SERT jamais une offre plus vieille que 24 h (`isOfferFresh`) ;
 *   - on PURGE les offres périmées (`purgeStaleOffers`) ;
 *   - et surtout : **on ne construit AUCUN historique de prix Amazon.**
 *     C'est pourquoi Amazon ne peut pas alimenter les alertes de baisse de prix,
 *     contrairement aux marchands ingérés par flux. Ne pas essayer de contourner :
 *     c'est le motif de bannissement le plus courant du programme Associates.
 */

const crypto = require('crypto');
const { getItems, chunkAsins, DEFAULT_MARKETPLACE } = require('./creators-api');

/** Durée de vie maximale d'un prix Amazon (contrainte de licence). */
const MAX_PRICE_AGE_MS = 24 * 60 * 60 * 1000;

/** true si l'offre est encore servable (< 24 h). PUR. Une offre sans date est périmée. */
function isOfferFresh(fetchedAt, now = Date.now()) {
  if (!fetchedAt) return false;
  const t = fetchedAt instanceof Date ? fetchedAt.getTime() : new Date(fetchedAt).getTime();
  if (!Number.isFinite(t)) return false;
  return (now - t) < MAX_PRICE_AGE_MS;
}

/**
 * Convertit une offre Amazon en offre du comparateur, au même format que les autres
 * marchands (pour que le front n'ait aucun cas particulier à gérer). PUR.
 * Retourne null si l'offre n'a pas de prix : une offre sans prix n'est pas comparable.
 */
function toComparatorOffer(row) {
  if (!row || row.price == null) return null;
  return {
    offerId: `amazon:${row.asin}`, // préfixé : ce n'est pas un FeedItem, pas de clic tracké AWIN
    merchant: 'Amazon',
    price: Number(row.price),
    currency: row.currency || 'EUR',
    inStock: row.instock !== false,
    visitUrl: row.detailurl || null, // lien affilié (partnerTag déjà inclus par Amazon)
    bestValue: false, // recalculé en aval avec l'ensemble des offres
    source: 'amazon',
  };
}

/** Lit les offres FRAÎCHES (< 24 h) pour une liste d'ASIN. Les périmées sont ignorées. */
async function getFreshOffers(prisma, asins, { marketplace = DEFAULT_MARKETPLACE, now = Date.now() } = {}) {
  const ids = (asins || []).filter(Boolean);
  if (ids.length === 0) return [];
  const cutoff = new Date(now - MAX_PRICE_AGE_MS).toISOString();
  const rows = await prisma.$queryRawUnsafe(
    `SELECT asin, price, currency, instock, detailurl, imageurl, title, fetchedat
     FROM "AmazonOffer"
     WHERE marketplace = $1::text
       AND asin = ANY($2::text[])
       AND fetchedat >= $3::timestamptz`,
    marketplace, ids, cutoff,
  );
  return rows || [];
}

/** Upsert d'une offre (idempotent sur (asin, marketplace)). `fetchedat` = maintenant. */
async function upsertOffer(prisma, offer, { marketplace = DEFAULT_MARKETPLACE } = {}) {
  await prisma.$executeRawUnsafe(
    `INSERT INTO "AmazonOffer"
       (id, asin, marketplace, price, currency, instock, detailurl, imageurl, title, fetchedat, createdat, updatedat)
     VALUES ($1::text,$2::text,$3::text,$4::double precision,$5::text,$6::boolean,$7::text,$8::text,$9::text, now(), now(), now())
     ON CONFLICT (asin, marketplace) DO UPDATE SET
       price = EXCLUDED.price, currency = EXCLUDED.currency, instock = EXCLUDED.instock,
       detailurl = EXCLUDED.detailurl, imageurl = EXCLUDED.imageurl, title = EXCLUDED.title,
       fetchedat = now(), updatedat = now()`,
    crypto.randomUUID(), offer.asin, marketplace,
    offer.price, offer.currency, offer.inStock,
    offer.detailUrl, offer.imageUrl, offer.title,
  );
}

/**
 * Rafraîchit les prix d'une liste d'ASIN (par lots de 10 — limite de l'API).
 * C'est l'opération quotidienne : N/10 requêtes suffisent, donc ~550 requêtes pour
 * 5 500 produits — très en dessous du quota de départ (8 640/jour).
 * Recule proprement sur 429 au lieu d'insister.
 * Retourne { refreshed, calls, throttled }.
 */
async function refreshOffers(prisma, asins, { env = process.env, fetchImpl, marketplace = DEFAULT_MARKETPLACE, maxCalls = 800 } = {}) {
  let refreshed = 0;
  let calls = 0;
  let throttled = false;

  for (const batch of chunkAsins(asins)) {
    if (calls >= maxCalls) break;
    try {
      const items = await getItems(batch, { env, fetchImpl, marketplace });
      calls++;
      for (const item of items) {
        await upsertOffer(prisma, item, { marketplace });
        refreshed++;
      }
    } catch (e) {
      if (e && e.code === 'AMAZON_THROTTLED') { throttled = true; break; }
      throw e;
    }
  }

  return { refreshed, calls, throttled };
}

/**
 * Fusionne l'offre Amazon aux offres marchands et retrie par prix croissant. PUR.
 * Le retri est indispensable : `markBestValue` (routes/comparateur.js) suppose une
 * liste déjà triée par prix, sinon il désignerait la mauvaise « meilleure offre ».
 * Une offre Amazon sans prix est ignorée.
 */
function mergeAmazonOffer(offers, amazonOffer) {
  const list = Array.isArray(offers) ? [...offers] : [];
  if (amazonOffer && amazonOffer.price != null) list.push(amazonOffer);
  return list.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
}

/**
 * Offre Amazon FRAÎCHE (< 24 h) correspondant à un GTIN, via le mapping ASIN.
 * Ne déclenche AUCUN appel Amazon : lecture de cache uniquement. C'est volontaire —
 * interroger l'API à chaque affichage de fiche brûlerait le quota (8 640 req/jour)
 * et ralentirait la page. Le remplissage du cache est le travail du job budgété.
 * Retourne une offre au format comparateur, ou null.
 */
async function getAmazonOfferForGtin(prisma, rawGtin, { marketplace = DEFAULT_MARKETPLACE, now = Date.now() } = {}) {
  const gtin = String(rawGtin || '').replace(/[^0-9]/g, '');
  if (!gtin) return null;
  const cutoff = new Date(now - MAX_PRICE_AGE_MS).toISOString();
  const rows = await prisma.$queryRawUnsafe(
    `SELECT o.asin, o.price, o.currency, o.instock, o.detailurl
     FROM "AmazonAsinMap" m
     JOIN "AmazonOffer" o ON o.asin = m.asin AND o.marketplace = m.marketplace
     WHERE m.gtin = $1::text AND m.marketplace = $2::text
       AND m.notfound = false
       AND o.fetchedat >= $3::timestamptz
     LIMIT 1`,
    gtin, marketplace, cutoff,
  );
  return toComparatorOffer(rows && rows[0]);
}

/**
 * Supprime les offres de plus de 24 h. CONFORMITÉ, pas optimisation :
 * conserver un prix Amazon au-delà de 24 h viole la licence Associates.
 * À câbler sur un job quotidien.
 */
async function purgeStaleOffers(prisma, { now = Date.now() } = {}) {
  const cutoff = new Date(now - MAX_PRICE_AGE_MS).toISOString();
  return prisma.$executeRawUnsafe(
    `DELETE FROM "AmazonOffer" WHERE fetchedat < $1::timestamptz`, cutoff,
  );
}

module.exports = {
  MAX_PRICE_AGE_MS,
  isOfferFresh,
  toComparatorOffer,
  mergeAmazonOffer,
  getFreshOffers,
  getAmazonOfferForGtin,
  upsertOffer,
  refreshOffers,
  purgeStaleOffers,
};
