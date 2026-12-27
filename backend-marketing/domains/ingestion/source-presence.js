'use strict';

const { getStaleRunTimeoutMinutes } = require('../../lib/ingestion-queue');

// Une synchronisation CSV représente un instantané complet du catalogue. Les
// produits absents doivent sortir des prochaines diffusions, sans être supprimés
// afin qu'ils puissent être restaurés s'ils réapparaissent dans le flux.

const DEFAULT_MIN_SEEN_RATIO = 0.5;
const ORIGIN_ID_CHUNK = 5000;

function decideSourceReconciliation({ activeItems, seenItems, minSeenRatio = DEFAULT_MIN_SEEN_RATIO } = {}) {
  const active = Math.max(0, Number(activeItems) || 0);
  const seen = Math.max(0, Number(seenItems) || 0);
  const threshold = Number.isFinite(Number(minSeenRatio)) ? Number(minSeenRatio) : DEFAULT_MIN_SEEN_RATIO;

  if (seen === 0) {
    return {
      archive: false,
      status: 'SKIPPED_EMPTY',
      reason: 'Flux vide ou sans identifiant produit exploitable : aucun produit existant n’a été archivé.',
    };
  }
  if (active === 0) {
    return {
      archive: true,
      status: 'APPLIED',
      reason: 'Premier catalogue complet : aucune absence antérieure à traiter.',
    };
  }

  const ratio = seen / active;
  if (ratio < threshold) {
    return {
      archive: false,
      status: 'SKIPPED_SUSPICIOUS',
      reason: `Flux potentiellement incomplet : ${seen}/${active} produits vus (${Math.round(ratio * 100)} %), sous le seuil de ${Math.round(threshold * 100)} %. Aucun produit existant n’a été archivé.`,
    };
  }

  return {
    archive: true,
    status: 'APPLIED',
    reason: `Flux complet accepté : ${seen}/${active} produits vus (${Math.round(ratio * 100)} %).`,
  };
}

async function countActiveFeedItems(prisma, feedId) {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*)::int AS n
     FROM "FeedItem"
     WHERE feedid = $1::text AND sourceactive = true`,
    feedId,
  );
  return Number(rows?.[0]?.n) || 0;
}

async function markSeenItemsActive(prisma, feedId, seenOriginIds, seenAt) {
  const ids = Array.from(new Set((seenOriginIds || []).map(String).filter(Boolean)));
  for (let offset = 0; offset < ids.length; offset += ORIGIN_ID_CHUNK) {
    const chunk = ids.slice(offset, offset + ORIGIN_ID_CHUNK);
    await prisma.$executeRawUnsafe(
      `UPDATE "FeedItem"
       SET lastseenat = $1::timestamptz,
           sourceactive = true,
           sourceabsentat = NULL
       WHERE feedid = $2::text AND originid = ANY($3::text[])`,
      new Date(seenAt).toISOString(),
      feedId,
      chunk,
    );
  }
}

async function countInactiveSeenItems(prisma, feedId, seenOriginIds) {
  const ids = Array.from(new Set((seenOriginIds || []).map(String).filter(Boolean)));
  let count = 0;
  for (let offset = 0; offset < ids.length; offset += ORIGIN_ID_CHUNK) {
    const chunk = ids.slice(offset, offset + ORIGIN_ID_CHUNK);
    const rows = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS n
       FROM "FeedItem"
       WHERE feedid = $1::text
         AND sourceactive = false
         AND originid = ANY($2::text[])`,
      feedId,
      chunk,
    );
    count += Number(rows?.[0]?.n) || 0;
  }
  return count;
}

async function reconcileSourcePresence(prisma, {
  feedId,
  runId,
  runStartedAt,
  seenOriginIds,
  minSeenRatio = DEFAULT_MIN_SEEN_RATIO,
} = {}) {
  if (!prisma || !feedId || !runStartedAt) throw new Error('Réconciliation de présence incomplète');

  const ids = Array.from(new Set((seenOriginIds || []).map(String).filter(Boolean)));
  const activeItems = await countActiveFeedItems(prisma, feedId);
  const reactivated = await countInactiveSeenItems(prisma, feedId, ids);

  // Réactiver un produit explicitement revu est toujours sûr, même si le flux
  // est trop petit pour autoriser l'archivage des produits absents.
  await markSeenItemsActive(prisma, feedId, ids, new Date());

  if (runId) {
    const concurrentRows = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS n
       FROM "IngestionRun"
       WHERE feedid = $1::text
         AND id <> $2::text
         AND status = 'RUNNING'
         AND COALESCE(startedat, scheduledat) >= NOW() - ($3::int * INTERVAL '1 minute')`,
      feedId,
      runId,
      getStaleRunTimeoutMinutes(),
    );
    const concurrentRuns = Number(concurrentRows?.[0]?.n) || 0;
    if (concurrentRuns > 0) {
      return {
        status: 'SKIPPED_CONCURRENT',
        message: 'Une autre synchronisation de ce flux est en cours. Les produits vus ont été réactivés, mais aucun produit absent n’a été archivé.',
        activeItems,
        seenItems: ids.length,
        archived: 0,
        reactivated,
      };
    }
  }

  const verdict = decideSourceReconciliation({
    activeItems,
    seenItems: ids.length,
    minSeenRatio,
  });

  let archived = 0;
  if (verdict.archive) {
    archived = Number(await prisma.$executeRawUnsafe(
      `UPDATE "FeedItem"
       SET sourceactive = false,
           sourceabsentat = $1::timestamptz
       WHERE feedid = $2::text
         AND sourceactive = true
         AND (lastseenat IS NULL OR lastseenat < $3::timestamptz)`,
      new Date().toISOString(),
      feedId,
      new Date(runStartedAt).toISOString(),
    )) || 0;
  }

  return {
    status: verdict.status,
    message: verdict.reason,
    activeItems,
    seenItems: ids.length,
    archived,
    reactivated,
  };
}

module.exports = {
  DEFAULT_MIN_SEEN_RATIO,
  decideSourceReconciliation,
  countActiveFeedItems,
  reconcileSourcePresence,
};
