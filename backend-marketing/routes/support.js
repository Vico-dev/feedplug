'use strict';
const rateLimit = require('express-rate-limit');

const TIMELINE = `WITH events AS (
 SELECT 'event:' || e.id AS key, e.kind, e.summary, e.route, e.httpstatus, e.requestid, e.userid, e.createdat,
        e.kind IN ('api_error', 'browser_error') AS incident
 FROM "SupportEvent" e WHERE e.accountid = $1
 UNION ALL
 SELECT 'import:' || r.id, 'import',
        'Import · ' || f.name || ' · ' || CASE r.status::text WHEN 'FAILED' THEN 'échoué' WHEN 'PARTIAL' THEN 'partiel' WHEN 'SUCCESS' THEN 'terminé' WHEN 'RUNNING' THEN 'en cours' ELSE 'planifié' END,
        NULL, NULL, NULL, NULL, COALESCE(r.finishedat, r.startedat, r.scheduledat),
        r.status::text IN ('FAILED', 'PARTIAL')
 FROM "IngestionRun" r JOIN "Feed" f ON f.id = r.feedid WHERE f.accountid = $1
 UNION ALL
 SELECT 'export:' || e.id, 'export', 'Export ' || e.platform || ' · ' || COALESCE(f.name, 'Flux supprimé') || ' · ' || e.succeeded || ' réussi(s), ' || e.failed || ' échec(s) · ' || e.status,
        NULL, NULL, NULL, NULL, e.createdat,
        e.failed > 0 OR LOWER(e.status) IN ('failed', 'error', 'partial')
 FROM "ExportLog" e LEFT JOIN "Feed" f ON f.id = e.feedid AND f.accountid = e.accountid WHERE e.accountid = $1
) `;

function registerSupportRoutes(app, { getPrisma, getPrismaReady, authenticateToken, requireStaffAccess, supportTracking, importSupport }) {
  const telemetryLimiter = rateLimit({ windowMs: 600000, max: 30, keyGenerator: req => req.accountId, standardHeaders: true, legacyHeaders: false });
  app.post('/api/v1/accounts/activity', authenticateToken, telemetryLimiter, async (req, res) => {
    const saved = await supportTracking.activity(req.accountId);
    res.status(saved ? 204 : 503).end();
  });
  app.post('/api/v1/accounts/client-incident', authenticateToken, telemetryLimiter, async (req, res) => {
    // Caller may report only a fixed event type, never another account or arbitrary content.
    const kind = req.body?.kind;
    if (!['error', 'unhandledrejection'].includes(kind)) return res.status(400).json({ message: 'Type d’incident invalide' });
    const section = ['catalogue', 'flux', 'sources', 'markets', 'canaux', 'dashboard', 'optimiser'].includes(req.body?.section) ? req.body.section : 'application';
    const saved = await supportTracking.record({ accountId: req.accountId, userId: req.user.id, kind: 'browser_error', summary: 'Erreur d’affichage signalée par le navigateur', route: section });
    res.status(saved ? 204 : 503).end();
  });
  app.get('/api/v1/admin/accounts/:accountId/activity', authenticateToken, requireStaffAccess, async (req, res) => {
    if (!getPrismaReady()) return res.status(503).json({ message: 'Suivi indisponible' });
    const db = getPrisma();
    const accountId = req.params.accountId;
    const page = Math.max(1, Math.min(1000, Number.parseInt(req.query.page, 10) || 1));
    const filter = ['all', 'incidents', 'login', 'ai', 'import', 'export'].includes(req.query.filter) ? req.query.filter : 'all';
    try {
      const account = await db.$queryRawUnsafe('SELECT id, name FROM "Account" WHERE id = $1', accountId);
      if (!account.length) return res.status(404).json({ message: 'Compte introuvable' });
      const [users, activity, rows] = await Promise.all([
        db.$queryRawUnsafe('SELECT id, email, lastloginat AS "lastLoginAt" FROM "User" WHERE accountid = $1 ORDER BY lastloginat DESC NULLS LAST', accountId),
        db.$queryRawUnsafe('SELECT lastactiveat AS "lastActiveAt" FROM "AccountActivity" WHERE accountid = $1', accountId),
        db.$queryRawUnsafe(TIMELINE + `SELECT e.*, COALESCE(s.status, 'open') AS resolution, s.updatedat AS "resolvedAt"
          FROM events e LEFT JOIN "SupportIncidentState" s ON s.accountid = $1 AND s.eventkey = e.key
          WHERE e.createdat >= NOW() - INTERVAL '90 days'
            AND ($2 = 'all' OR ($2 = 'incidents' AND e.incident) OR e.kind = $2)
          ORDER BY e.createdat DESC, e.key DESC LIMIT 51 OFFSET $3`, accountId, filter, (page - 1) * 50),
      ]);
      res.json({ account: account[0], users, lastActiveAt: activity[0]?.lastActiveAt || null, events: rows.slice(0, 50), hasMore: rows.length > 50, page });
    } catch {
      res.status(503).json({ message: 'Suivi indisponible. Vérifiez que la migration de suivi client a été appliquée.' });
    }
  });
  app.get('/api/v1/admin/accounts/:accountId/import-attempts', authenticateToken, requireStaffAccess, async (req, res) => {
    if (!getPrismaReady()) return res.status(503).json({ message: 'Suivi indisponible' });
    try {
      const attempts = await getPrisma().$queryRawUnsafe(`SELECT a.id,a.filename,a.status,a.errorcode,a.errorline,a.requestid,a.createdat,a.expiresat,
        (a.objectkey IS NOT NULL AND a.expiresat>NOW()) AS downloadable,
        (SELECT MIN(b.createdat) FROM "ImportAttempt" b WHERE b.accountid=a.accountid AND b.filekey=a.filekey
          AND b.status='analyzed' AND b.createdat>a.createdat) AS recoveredat
        FROM "ImportAttempt" a WHERE a.accountid=$1 AND a.createdat>=NOW()-INTERVAL '90 days'
        ORDER BY a.createdat DESC,a.id LIMIT 50`,req.params.accountId);
      res.json({ attempts });
    } catch { res.status(503).json({ message: 'Historique des fichiers indisponible.' }); }
  });
  app.get('/api/v1/admin/accounts/:accountId/import-attempts/:id/file', authenticateToken, requireStaffAccess, async (req, res) => {
    try {
      if (!getPrismaReady() || !importSupport) return res.status(503).end();
      const buffer = await importSupport.download(req.params.accountId, req.params.id);
      if (!buffer) return res.status(404).json({ message: 'Fichier expiré ou indisponible.' });
      res.setHeader('Content-Type','application/octet-stream');
      res.setHeader('Content-Disposition','attachment; filename="import-refuse.csv"');
      res.setHeader('Cache-Control','no-store');
      res.setHeader('X-Content-Type-Options','nosniff');
      res.send(buffer);
    } catch { res.status(503).json({ message: 'Fichier temporairement indisponible.' }); }
  });
  app.patch('/api/v1/admin/accounts/:accountId/incidents', authenticateToken, requireStaffAccess, async (req, res) => {
    if (!getPrismaReady()) return res.status(503).json({ message: 'Suivi indisponible' });
    const { eventKey, status } = req.body || {};
    if (typeof eventKey !== 'string' || eventKey.length > 200 || !['open', 'resolved'].includes(status)) return res.status(400).json({ message: 'Statut ou incident invalide' });
    try {
      const db = getPrisma();
      const rows = await db.$queryRawUnsafe(TIMELINE + 'SELECT key FROM events WHERE key = $2 AND incident = true', req.params.accountId, eventKey);
      if (!rows.length) return res.status(404).json({ message: 'Incident introuvable pour ce compte' });
      await db.$executeRawUnsafe(`INSERT INTO "SupportIncidentState" (accountid, eventkey, status, updatedby)
        VALUES ($1, $2, $3, $4) ON CONFLICT (accountid, eventkey)
        DO UPDATE SET status = EXCLUDED.status, updatedby = EXCLUDED.updatedby, updatedat = NOW()`, req.params.accountId, eventKey, status, req.user.id);
      res.json({ status });
    } catch { res.status(503).json({ message: 'Impossible de mettre à jour le suivi' }); }
  });
}
module.exports = { registerSupportRoutes, TIMELINE };
