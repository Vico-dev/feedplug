/**
 * Route PUBLIQUE d'URL de flux — GET /public/feed/:token/:platform.:ext
 *
 * SANS authentification : c'est la modalité commerciale centrale (« collez
 * cette URL dans Google Merchant Center / votre régie, elle récupère votre
 * flux toute seule »). L'accès est porté par le jeton opaque Feed.publictoken
 * (migration 075) ; un jeton inconnu, malformé, une plateforme non supportée
 * ou une extension incohérente renvoient LE MÊME 404 générique — on ne
 * distingue jamais « token invalide » de « feed absent » (anti-énumération).
 *
 * Cache-Control public max-age=1800 : les régies pullent 1×/h à 1×/j, 30 min
 * de cache absorbent les pulls agressifs sans servir un catalogue périmé.
 *
 * Enregistrée dans server-minimal.js à côté des autres registerXxxRoutes,
 * APRÈS registerIngestionRoutes (les normalizers injectés y sont définis) et
 * hors de tout middleware requireAuth (montés sur /api/v1/* uniquement).
 */

const { buildFeedExport, ExportError, SUPPORTED_PLATFORMS, JSON_PLATFORMS } = require('../domains/exports/build-export');
const { isValidPublicTokenFormat, resolveFeedByPublicToken, isPublicTokenColumnMissing } = require('../domains/exports/public-token');

// ── Rate-limit léger par token ──────────────────────────────────────────────
// Choix délibéré : Map en mémoire plutôt que createSharedRateLimiter
// (lib/shared-abuse-store). Le limiteur partagé est enfermé dans la closure de
// createSharedAbuseProtection (seules des instances pré-câblées sont
// exposées) et coûte un aller-retour DB par hit ; pour une route cacheable
// 30 min pullée ~1×/h par régie, un compteur par instance suffit. Sur Cloud
// Run multi-instances la limite effective est ×N instances — acceptable pour
// de l'anti-abus léger (le vrai coût est déjà amorti par le Cache-Control).
const RATE_LIMIT_MAX = 60; // 60 req/h/token
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const RATE_LIMIT_MAX_ENTRIES = 5000; // borne mémoire (tokens forgés en masse)

function createTokenRateLimiter({ max = RATE_LIMIT_MAX, windowMs = RATE_LIMIT_WINDOW_MS, maxEntries = RATE_LIMIT_MAX_ENTRIES, now = () => Date.now() } = {}) {
  const hits = new Map(); // token → { count, resetAt }
  return function isRateLimited(token) {
    const ts = now();
    // Prune paresseux : évite que des tokens forgés fassent gonfler la Map.
    if (hits.size >= maxEntries) {
      for (const [key, entry] of hits) {
        if (entry.resetAt <= ts) hits.delete(key);
      }
      // Toujours pleine après purge → on refuse d'enregistrer de nouvelles
      // clés mais on ne bloque pas les tokens déjà suivis.
      if (hits.size >= maxEntries && !hits.has(token)) return false;
    }
    const entry = hits.get(token);
    if (!entry || entry.resetAt <= ts) {
      hits.set(token, { count: 1, resetAt: ts + windowMs });
      return false;
    }
    entry.count += 1;
    return entry.count > max;
  };
}

function registerPublicFeedsRoutes(app, { getPrisma, getPrismaReady, exportDeps, rateLimiter } = {}) {
  const isRateLimited = rateLimiter || createTokenRateLimiter();

  app.get('/public/feed/:token/:platform.:ext', async (req, res) => {
    const prisma = getPrisma();
    const prismaReady = getPrismaReady();
    // 404 générique unique : token malformé, token inconnu, plateforme non
    // supportée et extension incohérente sont indistinguables de l'extérieur.
    const notFound = () => res.status(404).json({ message: 'Flux introuvable' });
    try {
      const token = String(req.params.token || '');
      const platform = String(req.params.platform || '').toLowerCase();
      const ext = String(req.params.ext || '').toLowerCase();

      if (!isValidPublicTokenFormat(token)) return notFound();
      if (!SUPPORTED_PLATFORMS.includes(platform)) return notFound();
      const allowedExts = JSON_PLATFORMS.includes(platform) ? ['csv', 'json'] : ['csv'];
      if (!allowedExts.includes(ext)) return notFound();

      if (isRateLimited(token)) {
        return res.status(429).json({ message: 'Trop de requêtes sur ce flux. Réessayez plus tard.' });
      }

      if (!prismaReady || !prisma) {
        return res.status(503).json({ message: 'Service temporairement indisponible' });
      }

      const feed = await resolveFeedByPublicToken(prisma, token);
      if (!feed) return notFound();

      const { filename, contentType, body, ruleExecution } = await buildFeedExport({
        prisma,
        feed: { id: feed.id, accountId: feed.accountId },
        platform,
        format: ext === 'json' ? 'json' : 'csv',
        // Amazon (channel obligatoire) n'est pas proposé en URL publique,
        // mais on laisse passer un éventuel ?channel=... sans le documenter.
        channel: String(req.query.channel || '').toLowerCase(),
        storeCode: String(req.query.storeCode || '').trim(),
        destinationContext: null,
        deps: exportDeps,
      });

      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
      res.setHeader('X-FeedPlug-Active-Rules', String(ruleExecution?.activeRules || 0));
      res.setHeader('X-FeedPlug-Rule-Transformations', String(ruleExecution?.transformations || 0));
      res.setHeader('X-FeedPlug-Rule-Exclusions', String(ruleExecution?.excluded || 0));
      res.setHeader('X-FeedPlug-Output-Products', String(ruleExecution?.outputProducts || 0));
      // Les régies pullent 1×/h-1×/j : 30 min de cache absorbent les pulls
      // agressifs tout en gardant le flux frais.
      res.setHeader('Cache-Control', 'public, max-age=1800');
      return res.send(body);
    } catch (e) {
      if (e instanceof ExportError) {
        // Le token est déjà validé à ce stade : renvoyer le vrai motif (400)
        // aide le marchand à tester son URL sans risque d'énumération.
        return res.status(e.status).json({ message: e.message });
      }
      if (isPublicTokenColumnMissing(e)) {
        console.error('Public feed route : migration 075_feed_public_token.sql non appliquée');
        return notFound();
      }
      console.error('Public feed export error:', e?.message);
      return res.status(500).json({ message: 'Erreur lors de la génération du flux' });
    }
  });
}

module.exports = { registerPublicFeedsRoutes, createTokenRateLimiter };
