'use strict';

const { checkSchedulerAuth } = require('../lib/scheduler-auth');
const { sendRetentionRoadmapUpdateEmail } = require('../email/email-service');

function registerRetentionSchedulerRoutes(app, { getPrisma, getPrismaReady, sendRoadmapUpdate = sendRetentionRoadmapUpdateEmail }) {
  app.post('/api/v1/billing/retention/scheduled-reviews', async (req, res) => {
    const auth = checkSchedulerAuth(req);
    if (!auth.ok) return res.status(auth.status).json({ message: auth.message });
    const prisma = getPrisma();
    if (!getPrismaReady() || !prisma) return res.status(503).json({ message: 'Base de données non disponible' });
    try {
      const rows = await prisma.$queryRawUnsafe(`
        SELECT r.id, r.connectorname AS "connectorName", r.reviewedat AS "reviewedAt", r.reviewdeadline AS "reviewDeadline",
          r.lastreminderdays AS "lastReminderDays", COALESCE(b.billingemail, a.email) AS email
        FROM "SubscriptionRetentionRequest" r
        JOIN "Account" a ON a.id = r.accountid
        LEFT JOIN "Billing" b ON b.accountid = r.accountid
        WHERE r.action = 'pause' AND r.reviewstatus = 'approved' AND r.status IN ('scheduled', 'paused')
          AND r.reviewdeadline IS NOT NULL
        ORDER BY r.reviewdeadline ASC LIMIT 100
      `);
      let reminders = 0; let closed = 0;
      const now = Date.now();
      for (const request of rows || []) {
        const deadline = new Date(request.reviewDeadline).getTime();
        const reviewed = new Date(request.reviewedAt).getTime();
        const elapsedDays = Number.isFinite(reviewed) ? Math.floor((now - reviewed) / 86400000) : 0;
        const isDue = Number.isFinite(deadline) && deadline <= now;
        const stage = isDue ? 'final' : elapsedDays >= 60 ? 'j60' : elapsedDays >= 30 ? 'j30' : null;
        const marker = isDue ? 90 : elapsedDays >= 60 ? 60 : 30;
        if (!stage || Number(request.lastReminderDays || 0) >= marker) continue;
        if (request.email) {
          await sendRoadmapUpdate({ email: request.email, connectorName: request.connectorName, stage, reviewDeadline: request.reviewDeadline });
        }
        if (isDue) {
          await prisma.$executeRawUnsafe(`UPDATE "SubscriptionRetentionRequest" SET status = 'resolved', lastreminderdays = 90, updatedat = NOW() WHERE id = $1`, request.id);
          closed += 1;
        } else {
          await prisma.$executeRawUnsafe(`UPDATE "SubscriptionRetentionRequest" SET lastreminderdays = $1, updatedat = NOW() WHERE id = $2`, marker, request.id);
          reminders += 1;
        }
      }
      res.json({ success: true, reminders, closed });
    } catch (error) {
      console.error('Retention scheduled review error:', error?.message || error);
      res.status(500).json({ message: 'Impossible de traiter les suivis de rétention.' });
    }
  });
}

module.exports = { registerRetentionSchedulerRoutes };
