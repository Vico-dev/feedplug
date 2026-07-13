'use strict';

/**
 * domains/comparator/merchant-performance.js
 *
 * Reporting de performance affiliation PAR MARCHAND : croise les clics sortants
 * (`ClickEvent`, migrations 051/057) avec les conversions AWIN rapprochées
 * (`CashbackTransaction`, migration 064). C'est l'outil de pilotage du levier :
 * où investir l'effort d'onboarding, quels flux couper.
 *
 * Le rapprochement se fait par `merchantname` (présent des deux côtés). Les
 * métriques dérivées (EPC, taux de conversion) sont calculées en JS PUR pour être
 * testables ; l'agrégation lourde reste en SQL. `merchantname` NULL est regroupé
 * sous "(inconnu)" côté présentation, pas en SQL, pour rester fidèle aux données.
 */

/** Fenêtre temporelle [from, to) normalisée en ISO. PUR. `days` défaut = 30. */
function resolveWindow({ from, to, days } = {}, now = Date.now()) {
  const end = to ? new Date(to) : new Date(now);
  const span = Number.isFinite(days) && days > 0 ? days : 30;
  const start = from ? new Date(from) : new Date(end.getTime() - span * 24 * 3600 * 1000);
  return { start: start.toISOString(), end: end.toISOString() };
}

function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

/**
 * Enrichit une ligne agrégée brute avec les métriques dérivées. PUR.
 * - epc            = commission / clics (Earnings Per Click)
 * - conversionRate = conversions / clics (0..1)
 * - validationRate = conversions validées / conversions
 */
function withDerivedMetrics(row) {
  const clicks = Number(row.clicks) || 0;
  const conversions = Number(row.conversions) || 0;
  const validated = Number(row.validated) || 0;
  const commission = Number(row.commission) || 0;
  return {
    merchantName: row.merchantname || '(inconnu)',
    clicks,
    uniqueVisitors: Number(row.uniquevisitors) || 0,
    signedInClicks: Number(row.signedinclicks) || 0,
    conversions,
    validated,
    sales: round2(row.sales),
    commission: round2(commission),
    cashback: round2(row.cashback),
    epc: clicks > 0 ? round2(commission / clicks) : 0,
    conversionRate: clicks > 0 ? round2(conversions / clicks) : 0,
    validationRate: conversions > 0 ? round2(validated / conversions) : 0,
  };
}

/** Agrège un total tous marchands confondus à partir des lignes enrichies. PUR. */
function summarize(rows) {
  const acc = rows.reduce((a, r) => {
    a.clicks += r.clicks; a.uniqueVisitors += r.uniqueVisitors; a.conversions += r.conversions;
    a.validated += r.validated; a.sales += r.sales; a.commission += r.commission; a.cashback += r.cashback;
    return a;
  }, { clicks: 0, uniqueVisitors: 0, conversions: 0, validated: 0, sales: 0, commission: 0, cashback: 0 });
  return {
    merchants: rows.length,
    ...acc,
    sales: round2(acc.sales), commission: round2(acc.commission), cashback: round2(acc.cashback),
    epc: acc.clicks > 0 ? round2(acc.commission / acc.clicks) : 0,
    conversionRate: acc.clicks > 0 ? round2(acc.conversions / acc.clicks) : 0,
  };
}

/**
 * Agrégation SQL : clics et conversions par marchand sur la fenêtre [start, end).
 * FULL OUTER JOIN pour inclure les marchands qui ont des clics sans conversion
 * (le cas au démarrage) ET les conversions dont le clic est hors fenêtre.
 */
async function getMerchantPerformance(prisma, window = {}) {
  const { start, end } = resolveWindow(window);
  const raw = await prisma.$queryRawUnsafe(`
    WITH clicks AS (
      SELECT merchantname,
             COUNT(*)::int AS clicks,
             COUNT(DISTINCT iphash)::int AS uniquevisitors,
             COUNT(*) FILTER (WHERE userid IS NOT NULL)::int AS signedinclicks
      FROM "ClickEvent"
      WHERE createdat >= $1::timestamptz AND createdat < $2::timestamptz
      GROUP BY merchantname
    ),
    conv AS (
      SELECT merchantname,
             COUNT(*)::int AS conversions,
             COUNT(*) FILTER (WHERE status = 'validated')::int AS validated,
             COALESCE(SUM(saleamount), 0)::double precision AS sales,
             COALESCE(SUM(commissionamount), 0)::double precision AS commission,
             COALESCE(SUM(cashbackamount), 0)::double precision AS cashback
      FROM "CashbackTransaction"
      WHERE occurredat >= $1::timestamptz AND occurredat < $2::timestamptz
      GROUP BY merchantname
    )
    SELECT COALESCE(cl.merchantname, cv.merchantname) AS merchantname,
           COALESCE(cl.clicks, 0)         AS clicks,
           COALESCE(cl.uniquevisitors, 0) AS uniquevisitors,
           COALESCE(cl.signedinclicks, 0) AS signedinclicks,
           COALESCE(cv.conversions, 0)    AS conversions,
           COALESCE(cv.validated, 0)      AS validated,
           COALESCE(cv.sales, 0)          AS sales,
           COALESCE(cv.commission, 0)     AS commission,
           COALESCE(cv.cashback, 0)       AS cashback
    FROM clicks cl
    FULL OUTER JOIN conv cv ON cv.merchantname = cl.merchantname
    ORDER BY clicks DESC, commission DESC
  `, start, end);

  const merchants = (raw || []).map(withDerivedMetrics);
  return { window: { start, end }, total: summarize(merchants), merchants };
}

module.exports = {
  resolveWindow,
  round2,
  withDerivedMetrics,
  summarize,
  getMerchantPerformance,
};
