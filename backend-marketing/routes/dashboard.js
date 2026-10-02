const { getDashboardAverageScore } = require('../domains/scoring/dashboard-average');

function registerDashboardRoutes(app, {
  getPrisma,
  getPrismaReady,
  calculateDescriptionScore,
  calculateTitleScore,
  requireAuth,
}) {
app.get('/api/v1/dashboard/overview', requireAuth, async (req, res) => {
      const prisma = getPrisma(); const prismaReady = getPrismaReady();
  try {
    if (!prismaReady || !prisma) {
      return res.status(503).json({ message: 'Service non disponible' });
    }

    const acct = req.accountId;

    // Independent aggregates and scoring can progress together (four bounded queries).
    const [sourcesResult, feedsResult, productsResult, avgScore] = await Promise.all([
      prisma.$queryRawUnsafe(`
        SELECT COUNT(*)::int as total,
               COUNT(CASE WHEN status = 'ACTIVE' THEN 1 END)::int as active
        FROM "FeedSource" WHERE accountid = $1::text
      `, acct),
      prisma.$queryRawUnsafe(`
        SELECT COUNT(*)::int as total,
               COUNT(CASE WHEN status = 'ACTIVE' THEN 1 END)::int as active
        FROM "Feed" WHERE accountid = $1::text
      `, acct),
      prisma.$queryRawUnsafe(`
        SELECT COUNT(*)::int as total
        FROM "FeedItem" i JOIN "Feed" f ON i.feedid = f.id
        WHERE f.accountid = $1::text AND i.sourceactive = true
      `, acct),
      getDashboardAverageScore(prisma, acct, { calculateTitleScore, calculateDescriptionScore }),
    ]);

    // Enrichissements IA
    const enrichResult = await prisma.$queryRawUnsafe(`
      SELECT 
        COUNT(CASE WHEN i.customfields->>'optimized_title' IS NOT NULL THEN 1 END)::int as "optimizedTitles",
        COUNT(CASE WHEN i.customfields->>'optimized_description' IS NOT NULL THEN 1 END)::int as "optimizedDescriptions"
      FROM "FeedItem" i JOIN "Feed" f ON i.feedid = f.id
      WHERE f.accountid = $1::text AND i.sourceactive = true
    `, acct);

    // Dernier import (colonnes en minuscules en base : lastrunat, finishedat, feedid)
    const lastImportResult = await prisma.$queryRawUnsafe(`
      SELECT
        (SELECT MAX(s.lastrunat) FROM "FeedSource" s WHERE s.accountid = $1::text) as src_max,
        (SELECT MAX(ir.finishedat) FROM "IngestionRun" ir JOIN "Feed" f ON ir.feedid = f.id WHERE f.accountid = $1::text) as run_max
    `, acct);
    const row = lastImportResult?.[0];
    let lastImportAt = null;
    if (row?.src_max || row?.run_max) {
      const t1 = row?.src_max ? new Date(row.src_max).getTime() : 0;
      const t2 = row?.run_max ? new Date(row.run_max).getTime() : 0;
      lastImportAt = new Date(Math.max(t1, t2)).toISOString();
    }

    // Évolution du score + dernières runs (nécessite colonne avg_score_after si migration 011 appliquée)
    let scoreEvolution = [];
    let recentRuns = [];
    try {
      const scoreEvolutionRows = await prisma.$queryRawUnsafe(`
        SELECT ir.finishedat as date, ir.avg_score_after as avgscore
        FROM "IngestionRun" ir JOIN "Feed" f ON ir.feedid = f.id
        WHERE f.accountid = $1::text AND ir.status = 'SUCCESS' AND ir.finishedat IS NOT NULL AND ir.avg_score_after IS NOT NULL
        AND ir.finishedat >= NOW() - INTERVAL '30 days'
        ORDER BY ir.finishedat ASC
      `, acct);
      scoreEvolution = (scoreEvolutionRows || []).map(r => ({
        date: r.date,
        avgScore: r.avgscore != null ? Number(r.avgscore) : null
      }));

      recentRuns = await prisma.$queryRawUnsafe(`
        SELECT ir.status, ir.totalfetched, ir.totalinserted, ir.totalupdated, ir.errormessage, ir.finishedat, ir.avg_score_after as avgscoreafter, f.name as feedname
        FROM "IngestionRun" ir JOIN "Feed" f ON ir.feedid = f.id
        WHERE f.accountid = $1::text
        ORDER BY ir.finishedat DESC NULLS LAST LIMIT 5
      `, acct) || [];
    } catch (colErr) {
      // Colonne avg_score_after absente (migration 011 non appliquée) : récupérer runs sans score
      recentRuns = await prisma.$queryRawUnsafe(`
        SELECT ir.status, ir.totalfetched, ir.totalinserted, ir.totalupdated, ir.errormessage, ir.finishedat, f.name as feedname
        FROM "IngestionRun" ir JOIN "Feed" f ON ir.feedid = f.id
        WHERE f.accountid = $1::text
        ORDER BY ir.finishedat DESC NULLS LAST LIMIT 5
      `, acct) || [];
    }

    // Taux de succès des 10 dernières synchros
    const runsStats = await prisma.$queryRawUnsafe(`
      SELECT ir.status
      FROM "IngestionRun" ir JOIN "Feed" f ON ir.feedid = f.id
      WHERE f.accountid = $1::text AND ir.finishedat IS NOT NULL
      ORDER BY ir.finishedat DESC LIMIT 10
    `, acct);
    const successCount = (runsStats || []).filter(r => r.status === 'SUCCESS').length;
    const runsSuccessRate = runsStats?.length ? Math.round((successCount / runsStats.length) * 100) : null;

    return res.json({
      sources: sourcesResult?.[0] || { total: 0, active: 0 },
      feeds: feedsResult?.[0] || { total: 0, active: 0 },
      totalProducts: productsResult?.[0]?.total || 0,
      avgScore,
      lastImportAt: lastImportAt || null,
      scoreEvolution,
      runsSuccessRate,
      enrichment: enrichResult?.[0] || { optimizedTitles: 0, optimizedDescriptions: 0 },
      recentRuns: recentRuns || []
    });
  } catch (error) {
    console.warn('Dashboard overview error:', error?.message || error);
    return res.status(500).json({
      message: 'Erreur lors du chargement du dashboard. Réessayez ou actualisez la page.'
    });
  }
});
}

module.exports = { registerDashboardRoutes };
