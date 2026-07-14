'use strict';

/**
 * domains/comparator/delisted.js — Purge des produits DÉLISTÉS du comparateur.
 *
 * Un marchand retire un produit de son flux → sans purge, l'offre reste en base à vie,
 * figée à son dernier prix connu, et continue d'être affichée. Ce sont des « produits
 * zombies » : plus en vente, prix mort. Pour un comparateur de prix, afficher un prix
 * mort est le défaut le plus grave (et un risque de conformité AWIN / Google CSS).
 *
 * Marqueur de présence : `lastseenat` (migration 072), bumpé pour CHAQUE produit vu
 * dans le flux — y compris les inchangés, que l'ingestion SKIPPE (donc dont `updatedat`
 * ne bouge pas). Utiliser `updatedat` ici supprimerait tous les produits au prix stable.
 *
 * ⚠️ GARDE-FOU CENTRAL : un flux marchand peut être temporairement tronqué (bug, export
 * partiel, panne). Purger aveuglément viderait le catalogue. On ne purge donc QUE si le
 * flux a rapporté une proportion crédible du catalogue existant.
 */

/** Ratio minimum d'items revus pour autoriser la purge (50 % par défaut). */
const DEFAULT_MIN_SEEN_RATIO = 0.5;

/**
 * Décide si la purge est sûre. PUR — c'est le cœur de la sécurité, donc testé.
 *
 * @param itemsBefore nombre d'offres du flux AVANT le run
 * @param itemsSeen   nombre d'offres effectivement vues dans le flux pendant le run
 * @returns { purge: boolean, reason: string }
 *
 * Règles :
 *  - flux vide (0 vu)            -> NE PAS purger (panne probable, pas un délistage total)
 *  - catalogue initialement vide -> rien à purger
 *  - chute > (1 - minRatio)      -> NE PAS purger (flux suspect : on préfère des offres
 *                                   périmées à un catalogue anéanti — l'humain tranchera)
 */
function shouldPurgeDelisted({ itemsBefore, itemsSeen, minSeenRatio = DEFAULT_MIN_SEEN_RATIO } = {}) {
  const before = Number(itemsBefore) || 0;
  const seen = Number(itemsSeen) || 0;

  if (seen === 0) return { purge: false, reason: 'flux vide (0 offre vue) — panne probable, purge annulée' };
  if (before === 0) return { purge: false, reason: 'aucune offre préexistante — rien à purger' };

  const ratio = seen / before;
  if (ratio < minSeenRatio) {
    return {
      purge: false,
      reason: `flux suspect : ${seen}/${before} offres vues (${Math.round(ratio * 100)} %) < seuil ${Math.round(minSeenRatio * 100)} % — purge annulée`,
    };
  }
  return { purge: true, reason: `flux crédible : ${seen}/${before} offres vues (${Math.round(ratio * 100)} %)` };
}

/** Nombre d'offres actuellement rattachées à un flux. */
async function countFeedItems(prisma, feedId) {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT count(*)::int AS n FROM "FeedItem" WHERE feedid = $1::text`, feedId,
  );
  return (rows && rows[0] && Number(rows[0].n)) || 0;
}

/**
 * Supprime les offres du flux non revues lors de ce run (= délistées par le marchand).
 * `runStartedAt` doit être l'instant PRÉCÉDANT le traitement des items : tout item vu
 * pendant le run a un `lastseenat` >= cette date.
 *
 * Ne purge que si `shouldPurgeDelisted` l'autorise. Retourne { purged, checked, reason }.
 */
async function purgeDelistedItems(prisma, feedId, runStartedAt, { itemsSeen, minSeenRatio = DEFAULT_MIN_SEEN_RATIO } = {}) {
  const itemsBefore = await countFeedItems(prisma, feedId);
  const verdict = shouldPurgeDelisted({ itemsBefore, itemsSeen, minSeenRatio });
  if (!verdict.purge) return { purged: 0, checked: itemsBefore, reason: verdict.reason };

  const purged = await prisma.$executeRawUnsafe(
    `DELETE FROM "FeedItem"
     WHERE feedid = $1::text
       AND (lastseenat IS NULL OR lastseenat < $2::timestamptz)`,
    feedId, new Date(runStartedAt).toISOString(),
  );
  return { purged: Number(purged) || 0, checked: itemsBefore, reason: verdict.reason };
}

module.exports = {
  DEFAULT_MIN_SEEN_RATIO,
  shouldPurgeDelisted,
  countFeedItems,
  purgeDelistedItems,
};
