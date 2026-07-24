'use strict';

/**
 * Routes de GESTION du jeton d'URL de flux publique (côté marchand, authentifié).
 * La route PUBLIQUE de lecture du flux (sans auth) vit dans routes/public-feeds.js.
 *
 * Monté sous /api/v1/* (donc DERRIÈRE requireAuth : req.accountId présent). Les
 * helpers (domains/exports/public-token.js) scopent déjà chaque écriture/lecture
 * par accountid → défense en profondeur même si l'ownership middleware manque.
 *
 * CÂBLAGE RESTANT (server-minimal.js, dans run(), zone des register*Routes
 * AUTHENTIFIÉS) :
 *     const { registerFeedPublicTokenRoutes } = require('./routes/feed-public-token');
 *     registerFeedPublicTokenRoutes(app, { getPrisma: () => prisma, getPrismaReady: () => prismaReady });
 */

const {
  rotateFeedPublicToken,
  revokeFeedPublicToken,
  getFeedPublicToken,
  buildPublicFeedUrls,
  isPublicTokenColumnMissing,
} = require('../domains/exports/public-token');

function registerFeedPublicTokenRoutes(app, { getPrisma, getPrismaReady } = {}) {
  function ready(res) {
    const prisma = getPrisma?.();
    if (!getPrismaReady?.() || !prisma) {
      res.status(503).json({ message: 'Base de données non disponible' });
      return null;
    }
    return prisma;
  }

  // 404 si la migration 075 n'est pas appliquée (les migrations ne sont pas
  // auto-appliquées au déploiement — message actionnable plutôt qu'un 500 opaque).
  function handleColumnMissing(res, error) {
    if (isPublicTokenColumnMissing(error)) {
      res.status(503).json({ message: "Fonctionnalité indisponible : migration 075 non appliquée." });
      return true;
    }
    return false;
  }

  // GET : jeton courant + URLs publiques (pour réafficher dans l'UI).
  app.get('/api/v1/ingestion/feeds/:id/public-token', async (req, res) => {
    const prisma = ready(res); if (!prisma) return;
    try {
      const result = await getFeedPublicToken(prisma, { feedId: req.params.id, accountId: req.accountId });
      if (!result) return res.status(404).json({ message: 'Flux introuvable' });
      const urls = result.token ? buildPublicFeedUrls(result.token) : {};
      return res.json({ token: result.token, urls, enabled: Boolean(result.token) });
    } catch (e) {
      if (handleColumnMissing(res, e)) return;
      console.error('public-token GET error:', e?.message || e);
      return res.status(500).json({ message: 'Erreur' });
    }
  });

  // POST : génère (ou régénère → révoque l'ancienne URL) le jeton public.
  app.post('/api/v1/ingestion/feeds/:id/public-token', async (req, res) => {
    const prisma = ready(res); if (!prisma) return;
    try {
      const result = await rotateFeedPublicToken(prisma, { feedId: req.params.id, accountId: req.accountId });
      if (!result) return res.status(404).json({ message: 'Flux introuvable' });
      return res.json({ token: result.token, urls: buildPublicFeedUrls(result.token), enabled: true });
    } catch (e) {
      if (handleColumnMissing(res, e)) return;
      console.error('public-token POST error:', e?.message || e);
      return res.status(500).json({ message: 'Erreur' });
    }
  });

  // DELETE : révoque le jeton (l'URL publique devient un 404 générique immédiat).
  app.delete('/api/v1/ingestion/feeds/:id/public-token', async (req, res) => {
    const prisma = ready(res); if (!prisma) return;
    try {
      const result = await revokeFeedPublicToken(prisma, { feedId: req.params.id, accountId: req.accountId });
      if (!result) return res.status(404).json({ message: 'Flux introuvable' });
      return res.json({ enabled: false });
    } catch (e) {
      if (handleColumnMissing(res, e)) return;
      console.error('public-token DELETE error:', e?.message || e);
      return res.status(500).json({ message: 'Erreur' });
    }
  });
}

module.exports = { registerFeedPublicTokenRoutes };
