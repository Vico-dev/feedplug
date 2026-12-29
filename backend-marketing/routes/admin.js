const { createStripeClient, stripeId, subscriptionPeriod } = require('../domains/billing/stripe-contract');
const { sendSubscriptionRetentionConfirmationEmail } = require('../email/email-service');

/**
 * Routes du domaine "admin" (4 routes /api/v1/admin/* réservées staff FeedPlug) :
 * liste des comptes, mise à jour d'un compte, et 2 endpoints historiques de
 * migration runtime désactivés (réponse 410).
 *
 * Extrait de server-minimal.js (même pattern que routes/ingestion.js et
 * routes/platforms.js) : corps de handlers copiés À L'IDENTIQUE. Seul ajout en
 * tête des handlers utilisant Prisma :
 * `const prisma = getPrisma(); const prismaReady = getPrismaReady();`. Les middlewares
 * (authenticateToken, requireStaffAccess) restent définis dans server-minimal.js et
 * sont injectés via `deps`. AUCUN changement de comportement.
 *
 * NB : /api/v1/admin/performance/purge reste dans server-minimal.js avec le domaine
 * performance (voir routes/performance.js).
 */
function registerAdminRoutes(app, {
  getPrisma,
  getPrismaReady,
  authenticateToken,
  requireStaffAccess,
  sendRetentionConfirmation = sendSubscriptionRetentionConfirmationEmail,
  stripeClient = createStripeClient(),
}) {
// Signaux de rétention exploitables dans la roadmap. Cette vue ne renvoie pas
// d'identifiants personnels : elle agrège uniquement les connecteurs demandés.
app.get('/api/v1/admin/retention/connector-requests', authenticateToken, requireStaffAccess, async (req, res) => {
  const prisma = getPrisma(); const prismaReady = getPrismaReady();
  try {
    if (!prismaReady || !prisma) {
      return res.status(503).json({ message: 'Base de données non disponible' });
    }

    const requests = await prisma.$queryRawUnsafe(`
      SELECT
        connectorname AS "connectorName",
        COUNT(*)::int AS "requestCount",
        COUNT(DISTINCT accountid)::int AS "accountCount",
        MAX(createdat) AS "latestRequestAt",
        COUNT(*) FILTER (WHERE status = 'paused')::int AS "pausedCount"
      FROM "SubscriptionRetentionRequest"
      WHERE reason = 'missing_connector'
        AND status IN ('scheduled', 'paused')
        AND connectorname IS NOT NULL
        AND BTRIM(connectorname) <> ''
      GROUP BY connectorname
      ORDER BY COUNT(*) DESC, MAX(createdat) DESC
      LIMIT 50
    `);

    res.json({
      requests: (requests || []).map((request) => ({
        connectorName: request.connectorName,
        requestCount: request.requestCount || 0,
        accountCount: request.accountCount || 0,
        pausedCount: request.pausedCount || 0,
        latestRequestAt: request.latestRequestAt && (request.latestRequestAt.toISOString ? request.latestRequestAt.toISOString() : request.latestRequestAt),
      })),
    });
  } catch (err) {
    if (/SubscriptionRetentionRequest|relation .* does not exist/i.test(err?.message || '')) {
      return res.status(503).json({ message: 'Le suivi de rétention doit être initialisé avant de pouvoir afficher les demandes.' });
    }
    console.error('Erreur GET /admin/retention/connector-requests:', err);
    res.status(500).json({ message: 'Erreur lors de la récupération des demandes de connecteurs' });
  }
});

// Détail minimal réservé au staff pour décider d'une pause commerciale. Il ne
// s'agit pas d'une file de support publique : la demande est liée au compte et
// au contact de facturation afin de pouvoir confirmer l'engagement.
app.get('/api/v1/admin/retention/pending-requests', authenticateToken, requireStaffAccess, async (req, res) => {
  const prisma = getPrisma(); const prismaReady = getPrismaReady();
  if (!prismaReady || !prisma) return res.status(503).json({ message: 'Base de données non disponible' });
  try {
    const requests = await prisma.$queryRawUnsafe(`
      SELECT r.id, r.connectorname AS "connectorName", r.comment, r.createdat AS "createdAt",
        a.name AS "accountName", COALESCE(b.billingemail, a.email) AS email
      FROM "SubscriptionRetentionRequest" r
      JOIN "Account" a ON a.id = r.accountid
      LEFT JOIN "Billing" b ON b.accountid = r.accountid
      WHERE r.action = 'pause' AND r.status = 'scheduled' AND r.reviewstatus = 'pending'
      ORDER BY r.createdat ASC
      LIMIT 100
    `);
    res.json({ requests: requests || [] });
  } catch (err) {
    console.error('Erreur GET /admin/retention/pending-requests:', err);
    res.status(500).json({ message: 'Impossible de récupérer les demandes en attente.' });
  }
});

app.post('/api/v1/admin/retention/requests/:id/approve', authenticateToken, requireStaffAccess, async (req, res) => {
  const prisma = getPrisma(); const prismaReady = getPrismaReady();
  if (!prismaReady || !prisma) return res.status(503).json({ message: 'Base de données non disponible' });
  if (!stripeClient) return res.status(503).json({ message: 'Stripe non configuré' });
  try {
    const rows = await prisma.$queryRawUnsafe(`
      SELECT r.id, r.accountid, r.stripesubscriptionid, r.connectorname,
        a.email AS accountemail, b.billingemail, b.stripe_customer_id
      FROM "SubscriptionRetentionRequest" r
      JOIN "Account" a ON a.id = r.accountid
      JOIN "Billing" b ON b.accountid = r.accountid
      WHERE r.id = $1 AND r.action = 'pause' AND r.status = 'scheduled' AND r.reviewstatus = 'pending'
      LIMIT 1
    `, req.params.id);
    const request = rows?.[0];
    if (!request) return res.status(404).json({ message: 'Demande introuvable ou déjà traitée.' });
    const subscription = await stripeClient.subscriptions.retrieve(request.stripesubscriptionid);
    if (stripeId(subscription.customer) !== request.stripe_customer_id) return res.status(400).json({ message: 'Abonnement Stripe incohérent.' });
    const updated = await stripeClient.subscriptions.update(subscription.id, {
      cancel_at_period_end: true,
      cancellation_details: { feedback: 'missing_features', comment: `Pause commerciale FeedPlug · Connecteur : ${request.connectorname}`.slice(0, 500) },
    });
    const periodEnd = updated.cancel_at || subscriptionPeriod(updated).end;
    const effectiveAt = periodEnd ? new Date(periodEnd * 1000) : null;
    const deadline = effectiveAt ? new Date(effectiveAt) : new Date();
    deadline.setMonth(deadline.getMonth() + 3);
    await prisma.$executeRawUnsafe(`
      UPDATE "SubscriptionRetentionRequest"
      SET reviewstatus = 'approved', reviewedat = NOW(), reviewedbyuserid = $1, reviewdeadline = $2, updatedat = NOW()
      WHERE id = $3
    `, req.user.id || null, deadline, request.id);
    const recipient = String(request.billingemail || request.accountemail || '').trim();
    if (recipient) {
      sendRetentionConfirmation({ email: recipient, action: 'pause', effectiveAt: effectiveAt?.toISOString(), connectorName: request.connectorname })
        .catch((emailError) => console.warn('Retention approval email not sent:', emailError?.message || emailError));
    }
    res.json({ success: true, effectiveAt: effectiveAt?.toISOString() || null, reviewDeadline: deadline.toISOString() });
  } catch (err) {
    console.error('Erreur POST /admin/retention/requests/:id/approve:', err?.message || err);
    res.status(500).json({ message: 'Impossible d’approuver la pause commerciale.' });
  }
});

app.post('/api/v1/admin/retention/requests/:id/decline', authenticateToken, requireStaffAccess, async (req, res) => {
  const prisma = getPrisma(); const prismaReady = getPrismaReady();
  if (!prismaReady || !prisma) return res.status(503).json({ message: 'Base de données non disponible' });
  try {
    const result = await prisma.$executeRawUnsafe(`
      UPDATE "SubscriptionRetentionRequest"
      SET reviewstatus = 'declined', status = 'resolved', reviewedat = NOW(), reviewedbyuserid = $1, updatedat = NOW()
      WHERE id = $2 AND action = 'pause' AND status = 'scheduled' AND reviewstatus = 'pending'
    `, req.user.id || null, req.params.id);
    if (!result) return res.status(404).json({ message: 'Demande introuvable ou déjà traitée.' });
    res.json({ success: true });
  } catch (err) {
    console.error('Erreur POST /admin/retention/requests/:id/decline:', err);
    res.status(500).json({ message: 'Impossible de refuser la demande.' });
  }
});

app.get('/api/v1/admin/accounts', authenticateToken, requireStaffAccess, async (req, res) => {
      const prisma = getPrisma(); const prismaReady = getPrismaReady();
  try {
    if (!prismaReady || !prisma) {
      return res.status(503).json({ message: 'Base de données non disponible' });
    }
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 50, 100);
    const skip = (page - 1) * limit;
    const search = (req.query.search || '').toString().trim();

    let whereClause = '';
    const params = [];
    let paramIdx = 1;
    if (search) {
      whereClause = `WHERE a.name ILIKE $${paramIdx}::text OR a.email ILIKE $${paramIdx}::text`;
      params.push(`%${search}%`);
      paramIdx++;
    }

    let accountsResult;
    let hasAddonIAColumn = false;
    try {
      const withAddonia = await prisma.$queryRawUnsafe(`
        SELECT 
          a.id, a.name, a.plan, a.email, a.trialendsat, a.addonia, a.createdat, a.updatedat,
          (SELECT COUNT(*)::int FROM "User" u WHERE u.accountid = a.id) as users_count,
          (SELECT COUNT(*)::int FROM "FeedSource" s WHERE s.accountid = a.id) as sources_count,
          (SELECT COUNT(*)::int FROM "Feed" f WHERE f.accountid = a.id) as feeds_count
        FROM "Account" a
        ${whereClause}
        ORDER BY a.createdat DESC
        LIMIT $${paramIdx}::int OFFSET $${paramIdx + 1}::int
      `, ...params, limit, skip);
      accountsResult = withAddonia;
      hasAddonIAColumn = true;
    } catch (err) {
      if (err?.message && /addonia|column.*does not exist/i.test(err.message)) {
        accountsResult = await prisma.$queryRawUnsafe(`
          SELECT 
            a.id, a.name, a.plan, a.email, a.trialendsat, a.createdat, a.updatedat,
            (SELECT COUNT(*)::int FROM "User" u WHERE u.accountid = a.id) as users_count,
            (SELECT COUNT(*)::int FROM "FeedSource" s WHERE s.accountid = a.id) as sources_count,
            (SELECT COUNT(*)::int FROM "Feed" f WHERE f.accountid = a.id) as feeds_count
          FROM "Account" a
          ${whereClause}
          ORDER BY a.createdat DESC
          LIMIT $${paramIdx}::int OFFSET $${paramIdx + 1}::int
        `, ...params, limit, skip);
      } else {
        throw err;
      }
    }

    const [totalResult] = await Promise.all([
      prisma.$queryRawUnsafe(`
        SELECT COUNT(*)::int as count FROM "Account" a ${whereClause}
      `, ...params)
    ]);

    const total = totalResult[0]?.count || 0;
    const toIso = (d) => (d && (d.toISOString ? d.toISOString() : d)) || null;
    const accounts = (accountsResult || []).map(acc => ({
      id: acc.id,
      name: acc.name,
      plan: acc.plan || 'STARTER',
      email: acc.email,
      trialEndsAt: toIso(acc.trialendsat),
      addonIA: hasAddonIAColumn ? !!acc.addonia : false,
      createdAt: toIso(acc.createdat),
      updatedAt: toIso(acc.updatedat),
      usersCount: acc.users_count ?? 0,
      sourcesCount: acc.sources_count ?? 0,
      feedsCount: acc.feeds_count ?? 0,
    }));

    res.json({
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      accounts,
    });
  } catch (err) {
    console.error('Erreur GET /admin/accounts:', err);
    res.status(500).json({ message: 'Erreur lors de la récupération des comptes' });
  }
});

// Modifier le plan et/ou la date de fin d'essai d'un compte — RÉSERVÉ STAFF
const ALLOWED_PLANS = ['STARTER', 'PROFESSIONAL', 'ENTERPRISE'];
app.patch('/api/v1/admin/accounts/:accountId', authenticateToken, requireStaffAccess, async (req, res) => {
      const prisma = getPrisma(); const prismaReady = getPrismaReady();
  try {
    if (!prismaReady || !prisma) {
      return res.status(503).json({ message: 'Base de données non disponible' });
    }
    const { accountId } = req.params;
    const { plan, trialEndsAt, addonIA } = req.body || {};

    const setClauses = [];
    const params = [accountId];
    let paramIdx = 2;
    if (plan !== undefined) {
      if (!ALLOWED_PLANS.includes(plan)) {
        return res.status(400).json({ message: 'Plan invalide. Valeurs autorisées: STARTER, PROFESSIONAL, ENTERPRISE' });
      }
      setClauses.push(`plan = $${paramIdx}::text`);
      params.push(plan);
      paramIdx++;
    }
    if (trialEndsAt !== undefined) {
      setClauses.push(`trialendsat = $${paramIdx}::timestamptz`);
      params.push(trialEndsAt === null || trialEndsAt === '' ? null : new Date(trialEndsAt));
      paramIdx++;
    }
    let addonIASkipped = false;
    if (addonIA !== undefined) {
      setClauses.push(`addonia = $${paramIdx}::boolean`);
      params.push(!!addonIA);
      paramIdx++;
    }
    if (setClauses.length === 0) {
      return res.status(400).json({ message: 'Indiquez au moins plan, trialEndsAt ou addonIA' });
    }
    setClauses.push('updatedat = NOW()');

    const check = await prisma.$queryRawUnsafe(
      `SELECT id FROM "Account" WHERE id = $1::text LIMIT 1`,
      accountId
    );
    if (!check || check.length === 0) {
      return res.status(404).json({ message: 'Compte non trouvé' });
    }

    try {
      await prisma.$executeRawUnsafe(
        `UPDATE "Account" SET ${setClauses.join(', ')} WHERE id = $1::text`,
        ...params
      );
    } catch (updateErr) {
      if (addonIA !== undefined && updateErr?.message && /addonia|column.*does not exist|42703/i.test(updateErr.message)) {
        addonIASkipped = true;
        const retryClauses = [];
        const retryParams = [accountId];
        let ri = 2;
        if (plan !== undefined) {
          retryClauses.push(`plan = $${ri}::text`);
          retryParams.push(plan);
          ri++;
        }
        if (trialEndsAt !== undefined) {
          retryClauses.push(`trialendsat = $${ri}::timestamptz`);
          retryParams.push(trialEndsAt === null || trialEndsAt === '' ? null : new Date(trialEndsAt));
          ri++;
        }
        if (retryClauses.length === 0) {
          return res.status(400).json({ message: 'Indiquez au moins plan ou trialEndsAt pour enregistrer sans Pack IA' });
        }
        retryClauses.push('updatedat = NOW()');
        retryParams.push(accountId);
        await prisma.$executeRawUnsafe(
          `UPDATE "Account" SET ${retryClauses.join(', ')} WHERE id = $${ri}::text`,
          ...retryParams
        );
      } else {
        throw updateErr;
      }
    }

    let updated;
    try {
      [updated] = await prisma.$queryRawUnsafe(
        `SELECT id, plan, trialendsat, addonia, updatedat FROM "Account" WHERE id = $1::text LIMIT 1`,
        accountId
      );
    } catch (selErr) {
      if (selErr?.message && /addonia|42703/i.test(selErr.message)) {
        [updated] = await prisma.$queryRawUnsafe(
          `SELECT id, plan, trialendsat, updatedat FROM "Account" WHERE id = $1::text LIMIT 1`,
          accountId
        );
        updated.addonia = false;
      } else {
        throw selErr;
      }
    }
    const toIso = (d) => (d && (d.toISOString ? d.toISOString() : d)) || null;
    return res.json({
      message: addonIASkipped ? 'Compte mis à jour. Pack IA non enregistré : exécutez la migration 024 (colonne addonia) en base.' : 'Compte mis à jour',
      account: {
        id: updated.id,
        plan: updated.plan || 'STARTER',
        trialEndsAt: toIso(updated.trialendsat),
        addonIA: !!updated.addonia,
        updatedAt: toIso(updated.updatedat),
      },
    });
  } catch (err) {
    console.error('Erreur PATCH /admin/accounts/:accountId:', err);
    const msg = err?.message || 'Erreur lors de la mise à jour du compte';
    return res.status(500).json({ message: msg });
  }
});

// Endpoint historique désactivé : les migrations runtime ne sont plus autorisées
app.post('/api/v1/admin/apply-addon-ia-migration', authenticateToken, requireStaffAccess, async (req, res) => {
  return res.status(410).json({
    message: 'Les migrations runtime ont été supprimées. Appliquez 024_account_addon_ia.sql hors process.',
  });
});

// Endpoint historique désactivé : les migrations runtime ne sont plus autorisées
app.post('/api/v1/admin/apply-enrichment-migration', authenticateToken, requireStaffAccess, async (req, res) => {
  return res.status(410).json({
    message: 'Les migrations runtime ont été supprimées. Appliquez 008_enrichment_history.sql hors process.',
  });
});
}

module.exports = { registerAdminRoutes };
