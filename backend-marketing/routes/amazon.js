'use strict';

/**
 * routes/amazon.js — Job interne Amazon (Cloud Scheduler, auth x-scheduler-secret).
 *
 * C'est LUI qui remplit le cache lu par la fiche produit. La fiche, elle, n'appelle
 * jamais Amazon (le quota — 8 640 requêtes/jour au départ — ne survivrait pas à un
 * appel par affichage).
 *
 * Trois étapes, dans cet ordre :
 *   1. RÉSOUDRE  GTIN -> ASIN pour les produits pas encore mappés (1 requête chacun,
 *      donc BUDGÉTÉ : le reste est reporté au passage suivant, jamais forcé).
 *   2. RAFRAÎCHIR les prix des ASIN connus (10 par requête → ~550 requêtes pour 5 500
 *      produits : très en dessous du quota).
 *   3. PURGER    les offres de plus de 24 h — CONFORMITÉ : la licence Associates
 *      interdit de conserver un prix Amazon au-delà de 24 h.
 *
 * Le job est volontairement tolérant : un 429 fait RECULER (on n'insiste pas, c'est
 * le meilleur moyen de se faire bannir), et il reprendra au prochain passage.
 */

const crypto = require('crypto');
const { isAmazonConfigured, DEFAULT_MARKETPLACE } = require('../domains/amazon-affiliate/creators-api');
const { resolveAsinBatch } = require('../domains/amazon-affiliate/asin-resolver');
const { refreshOffers, purgeStaleOffers } = require('../domains/amazon-affiliate/offers');

function timingSafeEq(a, b) {
  const A = Buffer.from(String(a || ''));
  const B = Buffer.from(String(b || ''));
  if (A.length !== B.length) return false;
  return crypto.timingSafeEqual(A, B);
}

function registerAmazonRoutes(app, { getPrisma, getPrismaReady }) {
  const COMPARATOR_ACCOUNT_ID =
    (typeof process.env.COMPARATOR_ACCOUNT_ID === 'string' && process.env.COMPARATOR_ACCOUNT_ID.trim())
      ? process.env.COMPARATOR_ACCOUNT_ID.trim()
      : 'comparator';

  // POST /api/v1/comparator/internal/amazon/sync
  app.post('/api/v1/comparator/internal/amazon/sync', async (req, res) => {
    const expected = (process.env.SCHEDULER_SECRET || '').trim();
    if (!expected || !timingSafeEq(req.headers['x-scheduler-secret'], expected)) {
      return res.status(401).json({ message: 'Non autorisé' });
    }
    const prisma = getPrisma();
    if (!getPrismaReady() || !prisma) return res.status(503).json({ message: 'Service indisponible' });

    if (!isAmazonConfigured()) {
      return res.status(503).json({
        message: 'Amazon non configuré (AMAZON_CREATORS_CLIENT_ID / _SECRET / AMAZON_PARTNER_TAG manquants)',
      });
    }

    const marketplace = (process.env.AMAZON_MARKETPLACE || DEFAULT_MARKETPLACE).trim();
    const resolveBudget = Math.max(0, Number(process.env.AMAZON_RESOLVE_BUDGET) || 500);
    const refreshMaxCalls = Math.max(0, Number(process.env.AMAZON_REFRESH_MAX_CALLS) || 800);
    const dryRun = req.body && req.body.dryRun === true;

    try {
      // 1. GTIN du catalogue comparateur pas encore mappés (les échecs mémorisés sont
      //    exclus par le LEFT JOIN : on ne re-brûle pas de quota dessus).
      const pending = await prisma.$queryRawUnsafe(`
        SELECT DISTINCT pg.gtin
        FROM "ProductGroup" pg
        LEFT JOIN "AmazonAsinMap" m ON m.gtin = pg.gtin AND m.marketplace = $2::text
        WHERE pg.accountid = $1::text
          AND pg.gtin IS NOT NULL AND pg.gtin <> ''
          AND m.id IS NULL
        LIMIT $3::int
      `, COMPARATOR_ACCOUNT_ID, marketplace, resolveBudget * 2);
      const pendingGtins = (pending || []).map((r) => r.gtin);

      if (dryRun) {
        return res.json({
          dryRun: true, marketplace,
          gtinsAResoudre: pendingGtins.length,
          budgetResolution: resolveBudget,
        });
      }

      // 2. Résolution GTIN -> ASIN, dans la limite du budget.
      const resolution = await resolveAsinBatch(prisma, pendingGtins, { marketplace, budget: resolveBudget });

      // 3. Rafraîchissement des prix de TOUS les ASIN connus (10 par appel).
      const mapped = await prisma.$queryRawUnsafe(
        `SELECT asin FROM "AmazonAsinMap"
         WHERE marketplace = $1::text AND notfound = false AND asin IS NOT NULL`,
        marketplace,
      );
      const asins = (mapped || []).map((r) => r.asin);
      const refresh = await refreshOffers(prisma, asins, { marketplace, maxCalls: refreshMaxCalls });

      // 4. Purge de conformité (> 24 h).
      const purged = await purgeStaleOffers(prisma);

      return res.json({
        marketplace,
        resolution: {
          tentes: pendingGtins.length,
          resolus: resolution.resolved.size,
          requetes: resolution.spent,
          reportes: resolution.skipped, // seront traités au prochain passage
        },
        prix: { asinsConnus: asins.length, rafraichis: refresh.refreshed, requetes: refresh.calls, throttle: refresh.throttled },
        purgeConformite: purged,
      });
    } catch (e) {
      console.error('[amazon] sync error:', e.message);
      return res.status(502).json({ message: 'Erreur sync Amazon', detail: e.message });
    }
  });
}

module.exports = { registerAmazonRoutes, timingSafeEq };
