'use strict';
const { randomUUID } = require('crypto');
const { logger } = require('../../lib/logger');

// Only server-owned labels / route templates are stored, never raw URLs or bodies.
function requestSummary(status) {
  if (status >= 500) return 'Erreur serveur';
  return ({ 400: 'Données refusées', 401: 'Session expirée ou invalide', 403: 'Action non autorisée', 404: 'Élément introuvable', 409: 'Conflit lors de l’action', 422: 'Données à corriger', 429: 'Limite atteinte' })[status] || 'Requête refusée';
}
function createSupportTracking({ getPrisma, getPrismaReady, log = logger }) {
  async function record({ accountId, userId, kind, summary, route = null, httpStatus = null, requestId = null }) {
    if (!accountId || !getPrismaReady()) return false;
    try {
      await getPrisma().$executeRawUnsafe(`INSERT INTO "SupportEvent" (id, accountid, userid, kind, summary, route, httpstatus, requestid)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, randomUUID(), accountId, userId || null, kind, summary, route, httpStatus, requestId);
      return true;
    } catch {
      log.warn({ accountId, kind }, 'Support event could not be recorded');
      return false; // Observability must not prevent customers from signing in.
    }
  }
  async function login(user, method) {
    const accountId = user.accountid || user.accountId;
    if (!accountId || !getPrismaReady()) return;
    try {
      await getPrisma().$executeRawUnsafe('UPDATE "User" SET lastloginat = NOW() WHERE id = $1 AND accountid = $2', user.id, accountId);
      await record({ accountId, userId: user.id, kind: 'login', summary: `Connexion ${method}` });
    } catch { log.warn({ accountId }, 'Last login could not be updated'); }
  }
  async function activity(accountId) {
    if (!accountId || !getPrismaReady()) return false;
    try {
      await getPrisma().$executeRawUnsafe(`INSERT INTO "AccountActivity" (accountid) VALUES ($1)
        ON CONFLICT (accountid) DO UPDATE SET lastactiveat = NOW()
        WHERE "AccountActivity".lastactiveat < NOW() - INTERVAL '5 minutes'`, accountId);
      return true;
    } catch { return false; }
  }
  function middleware(req, res, next) {
    const requestId = randomUUID();
    res.setHeader('X-Request-Id', requestId);
    res.once('finish', () => {
      const route = req.route?.path;
      if (!req.accountId || typeof route !== 'string' || route.includes('/admin/') || route.includes('/auth/') || route.includes('/accounts/activity') || route.includes('/accounts/client-incident')) return;
      const failed = res.statusCode >= 400;
      const ai = /\/enrichment\/(optimize-|generate-)|\/optimization\/|\/enrich$/.test(route) && req.method === 'POST';
      if (!failed && !ai) return;
      const summary = failed ? requestSummary(res.statusCode) : res.statusCode === 202 ? 'Traitement IA accepté' : 'Requête IA terminée';
      log[failed ? 'warn' : 'info']({ accountId: req.accountId, userId: req.user?.id, requestId, route, status: res.statusCode }, summary);
      void record({ accountId: req.accountId, userId: req.user?.id, kind: failed ? 'api_error' : 'ai', summary, route, httpStatus: res.statusCode, requestId });
    });
    next();
  }
  return { record, login, activity, middleware };
}
module.exports = { createSupportTracking, requestSummary };
