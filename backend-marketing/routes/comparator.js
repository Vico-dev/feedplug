'use strict';

/**
 * routes/comparator.js — Routes INTERNES du comparateur CSS (Phase 0).
 *
 * Contexte : pour devenir CSS Google, Feedplug opère un comparateur de prix public
 * alimenté par des flux marchands AWIN, tous ingérés sous le compte interne
 * « comparator » (cf. migration 048, env COMPARATOR_ACCOUNT_ID). Ces routes
 * permettent (a) de déclarer une source AWIN + son Feed, (b) de déclencher
 * l'ingestion d'un de ces flux. Le hook post-ingestion (ingestion/csv.js, gardé par
 * COMPARATOR_ACCOUNT_ID) déclenche tout seul le matching + l'historique de prix.
 *
 * Surface volontairement INTERNE/automatisée : préfixe /api/v1/comparator/internal/*
 * (HORS /api/v1/ingestion qui porte requireAuth global), auth par secret partagé
 * (env COMPARATOR_INGEST_SECRET) en header `x-comparator-secret` ou `Authorization:
 * Bearer`, comparé en temps constant. AUCUNE session utilisateur ici.
 *
 * Conventions du repo : pattern registerXxxRoutes(app, deps), SQL brut via
 * `prisma.$queryRawUnsafe` (params typés `$1::text`), ids `crypto.randomUUID()`,
 * colonnes PostgreSQL en minuscules.
 *
 * Les gardes (secret, code pays) sont extraites en helpers PURS exportés pour être
 * testées sans réseau ni DB.
 */

const crypto = require('crypto');
const { fetchDatafeedList, planAwinSync, fetchFeedHeaders, buildMappingFromHeaders } = require('../domains/comparator/awin-datafeed');
const { getMerchantPerformance } = require('../domains/comparator/merchant-performance');

/**
 * Compare deux secrets en temps constant. PUR.
 * Retourne true seulement si les deux sont des chaînes non vides, de même longueur,
 * et égales octet à octet (timingSafeEqual exige des buffers de même longueur).
 */
function checkSecret(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  if (provided.length === 0 || expected.length === 0) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Normalise un code pays ISO-3166 alpha-2 (2 lettres) en majuscules. PUR.
 * Retourne null si l'entrée n'est pas exactement 2 lettres (ex. 'FRA', '', 'F1').
 */
function normalizeCountryCode(cc) {
  if (typeof cc !== 'string') return null;
  const trimmed = cc.trim();
  if (!/^[A-Za-z]{2}$/.test(trimmed)) return null;
  return trimmed.toUpperCase();
}

/** Extrait le secret fourni d'un header `x-comparator-secret` ou `authorization: Bearer`. */
function extractProvidedSecret(req) {
  const raw = req.headers['x-comparator-secret'] || req.headers['authorization'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return '';
  return value.replace(/^Bearer\s+/i, '').trim();
}

/** Mapping AWIN par défaut (colonnes du flux marchand AWIN -> champs Feedplug). */
function defaultAwinMapping(overrides) {
  const base = {
    title: 'product_name',
    url: 'aw_deep_link',
    imageUrl: 'merchant_image_url',
    price: 'search_price',
    currency: 'currency',
    gtin: 'product_GTIN',
    mpn: 'mpn',
    brand: 'brand_name',
    sku: 'merchant_product_id',
    inventory: 'in_stock',
    // Identité marchand (flux AWIN combiné = N marchands dans un fichier) -> customfields,
    // sert à compter les marchands par produit dans le comparateur.
    merchant_id: 'merchant_id',
    merchant_name: 'merchant_name',
    // Prix de référence AWIN -> customfields. Signal de baisse INSTANTANÉ, lu par
    // domains/comparator/deals.js (rrpDropPct) et le feed perso : il permet à /deals
    // de se remplir sans attendre 30 jours d'historique (résout le cold-start).
    // Sans ces deux clés, drop_score vaut toujours 0 et /deals reste vide à jamais.
    rrp_price: 'rrp_price',
    base_price: 'base_price',
  };
  if (overrides && typeof overrides === 'object') {
    return { ...base, ...overrides };
  }
  return base;
}

const APPROVAL_STATUSES = ['pending', 'approved', 'rejected', 'revoked'];

/** Valide un statut d'approbation de source AWIN. PUR. */
function isValidApprovalStatus(s) {
  return typeof s === 'string' && APPROVAL_STATUSES.includes(s);
}

function registerComparatorRoutes(app, { getPrisma, getPrismaReady, ingestCsvFromUrl, enqueueBackgroundJob, JOB_TYPES }) {
  const COMPARATOR_ACCOUNT_ID =
    (typeof process.env.COMPARATOR_ACCOUNT_ID === 'string' && process.env.COMPARATOR_ACCOUNT_ID.trim())
      ? process.env.COMPARATOR_ACCOUNT_ID.trim()
      : 'comparator';

  /** Garde commune : secret configuré + fourni + correct. Renvoie true si OK, sinon répond et renvoie false. */
  function ensureAuthorized(req, res) {
    const expected = typeof process.env.COMPARATOR_INGEST_SECRET === 'string'
      ? process.env.COMPARATOR_INGEST_SECRET.trim()
      : '';
    if (!expected) {
      res.status(503).json({ message: 'Comparateur non configuré (secret manquant)' });
      return false;
    }
    if (!checkSecret(extractProvidedSecret(req), expected)) {
      res.status(401).json({ message: 'Non autorisé' });
      return false;
    }
    return true;
  }

  /**
   * Crée une FeedSource AWIN (CSV) + son Feed sous le compte comparateur.
   * Insert défensif sur `scheduletime` (colonne optionnelle selon migrations).
   * Retourne { sourceId, feedId }. Réutilisé par la route manuelle ET la sync AWIN.
   */
  async function createAwinSource(prisma, { name, csvUrl, advertiserId, countryCode, scheduleTime, mappingJson }) {
    const sourceId = crypto.randomUUID();
    const feedId = crypto.randomUUID();
    const now = new Date().toISOString();
    const configJson = JSON.stringify({
      csvUrl: String(csvUrl),
      provider: 'awin',
      advertiserId: advertiserId != null ? String(advertiserId) : null,
    });
    const mapping = JSON.stringify(defaultAwinMapping(mappingJson));
    const scheduleTimeValue = (typeof scheduleTime === 'string' && scheduleTime.trim()) ? scheduleTime.trim() : null;

    try {
      await prisma.$executeRawUnsafe(`
        INSERT INTO "FeedSource" (id, name, connector, configjson, defaultfreq, status, countrycode, scheduletime, accountid, createdat, updatedat)
        VALUES ($1::text, $2::text, 'CSV'::text, $3::jsonb, 'DAILY'::text, 'ACTIVE'::text, $4::text, $5::text, $6::text, $7::timestamptz, $7::timestamptz)
      `, sourceId, name, configJson, countryCode, scheduleTimeValue, COMPARATOR_ACCOUNT_ID, now);
    } catch (e) {
      if (e?.code === 'P2010' || /scheduletime/i.test(e?.message || '')) {
        await prisma.$executeRawUnsafe(`
          INSERT INTO "FeedSource" (id, name, connector, configjson, defaultfreq, status, countrycode, accountid, createdat, updatedat)
          VALUES ($1::text, $2::text, 'CSV'::text, $3::jsonb, 'DAILY'::text, 'ACTIVE'::text, $4::text, $5::text, $6::timestamptz, $6::timestamptz)
        `, sourceId, name, configJson, countryCode, COMPARATOR_ACCOUNT_ID, now);
      } else {
        throw e;
      }
    }

    await prisma.$executeRawUnsafe(`
      INSERT INTO "Feed" (id, name, sourceid, frequency, status, mappingjson, dedupstrategy, accountid, createdat, updatedat)
      VALUES ($1::text, $2::text, $3::text, 'DAILY'::text, 'ACTIVE'::text, $4::jsonb, 'guid_or_url'::text, $5::text, $6::timestamptz, $6::timestamptz)
    `, feedId, `Flux AWIN - ${name}`, sourceId, mapping, COMPARATOR_ACCOUNT_ID, now);

    return { sourceId, feedId };
  }

  /**
   * Met à jour l'URL du flux (et le nom) d'une source AWIN existante, et RÉPARE le
   * mapping de ses Feeds : le mapping est figé à la création, donc les sources créées
   * avant l'ajout de rrp_price/base_price n'auraient jamais le signal de baisse et
   * laisseraient /deals vide. On FUSIONNE les clés manquantes (`||` jsonb) plutôt que
   * d'écraser, pour préserver d'éventuels overrides de mapping.
   */
  async function updateAwinSourceCsvUrl(prisma, { sourceId, csvUrl, name }) {
    await prisma.$executeRawUnsafe(`
      UPDATE "FeedSource"
      SET name = $1::text,
          configjson = jsonb_set(COALESCE(configjson, '{}'::jsonb), '{csvUrl}', to_jsonb($2::text), true),
          updatedat = NOW()
      WHERE id = $3::text AND accountid = $4::text
    `, name, String(csvUrl), sourceId, COMPARATOR_ACCOUNT_ID);

    const priceKeys = JSON.stringify({ rrp_price: 'rrp_price', base_price: 'base_price' });
    await prisma.$executeRawUnsafe(`
      UPDATE "Feed"
      SET mappingjson = $1::jsonb || COALESCE(mappingjson, '{}'::jsonb),
          updatedat = NOW()
      WHERE sourceid = $2::text AND accountid = $3::text
    `, priceKeys, sourceId, COMPARATOR_ACCOUNT_ID);
  }

  /** Sources AWIN déjà déclarées (pour l'idempotence de la sync). */
  async function listExistingAwinSources(prisma) {
    const rows = await prisma.$queryRawUnsafe(`
      SELECT id,
             configjson->>'advertiserId' AS advertiserid,
             countrycode                 AS countrycode,
             configjson->>'csvUrl'       AS csvurl
      FROM "FeedSource"
      WHERE accountid = $1::text AND configjson->>'provider' = 'awin'
    `, COMPARATOR_ACCOUNT_ID);
    return (rows || []).map((r) => ({
      id: r.id, advertiserId: r.advertiserid, countryCode: r.countrycode, csvUrl: r.csvurl,
    }));
  }

  // POST /api/v1/comparator/internal/sources
  // Crée une FeedSource AWIN (CSV) + son Feed sous le compte comparateur.
  app.post('/api/v1/comparator/internal/sources', async (req, res) => {
    const prisma = getPrisma();
    const prismaReady = getPrismaReady();
    try {
      if (!ensureAuthorized(req, res)) return;
      if (!prismaReady || !prisma) {
        return res.status(503).json({ message: 'Prisma non disponible' });
      }

      const body = req.body || {};
      const { name, csvUrl, advertiserId, scheduleTime, mappingJson } = body;
      if (!name || !csvUrl) {
        return res.status(400).json({ message: 'name et csvUrl sont requis' });
      }

      const countryCode = normalizeCountryCode(body.countryCode);
      if (!countryCode) {
        return res.status(400).json({ message: 'countryCode invalide (attendu ISO-3166 alpha-2, ex. FR)' });
      }

      const { sourceId, feedId } = await createAwinSource(prisma, {
        name, csvUrl, advertiserId, countryCode, scheduleTime, mappingJson,
      });

      return res.status(201).json({
        sourceId,
        feedId,
        accountId: COMPARATOR_ACCOUNT_ID,
        countryCode,
      });
    } catch (e) {
      console.error('Comparator create source error:', e);
      return res.status(500).json({ message: e.message || 'Erreur création source comparateur' });
    }
  });

  // POST /api/v1/comparator/internal/ingest
  // Déclenche l'ingestion CSV d'un flux comparateur (le hook post-ingestion fait le reste).
  app.post('/api/v1/comparator/internal/ingest', async (req, res) => {
    const prisma = getPrisma();
    const prismaReady = getPrismaReady();
    try {
      if (!ensureAuthorized(req, res)) return;
      if (!prismaReady || !prisma) {
        return res.status(503).json({ message: 'Prisma non disponible' });
      }

      const feedId = req.body && req.body.feedId;
      if (!feedId || typeof feedId !== 'string') {
        return res.status(400).json({ message: 'feedId requis' });
      }

      // mappingjson DOIT voyager avec le feed : ingestCsvFromUrl ne recharge
      // pas le feed et lit feed.mappingjson. L'omettre = ingestion en mapping
      // vide → repli 1re colonne pour title/originId → tout le flux écrasé
      // dans UN item puis purgé (incident KoRo/ANITA/Mondial des 17-18/07).
      const rows = await prisma.$queryRawUnsafe(`
        SELECT f.id AS feedid, f.accountid AS accountid, f.mappingjson AS mappingjson, fs.configjson AS configjson
        FROM "Feed" f
        JOIN "FeedSource" fs ON fs.id = f.sourceid
        WHERE f.id = $1::text
        LIMIT 1
      `, feedId);
      const row = rows && rows[0];
      if (!row) {
        return res.status(404).json({ message: 'Flux introuvable' });
      }

      // Garde d'isolation : seul le compte comparateur est ingérable par cette route.
      if (row.accountid !== COMPARATOR_ACCOUNT_ID) {
        return res.status(403).json({ message: 'Flux hors périmètre comparateur' });
      }

      let config = row.configjson;
      if (typeof config === 'string') {
        try { config = JSON.parse(config); } catch { config = {}; }
      }
      const csvUrl = config && typeof config === 'object' ? config.csvUrl : null;
      if (!csvUrl) {
        return res.status(400).json({ message: 'csvUrl absent de la configuration de la source' });
      }

      // Flux >10k (import par lots) : avec INGESTION_BACKGROUND=1 on enfile un
      // job INGESTION_RUN et on répond 202 { ingestionRunId } — même contrat que
      // POST /api/v1/ingestion/feeds/:id/runs. `body.sync: true` force l'ancien
      // chemin synchrone (petits flux, scripts qui attendent le résultat).
      const backgroundOn = String(process.env.INGESTION_BACKGROUND || '').trim() === '1';
      if (backgroundOn && !(req.body && req.body.sync === true) && typeof enqueueBackgroundJob === 'function' && JOB_TYPES) {
        const ingestionRunId = require('crypto').randomUUID();
        await prisma.$executeRawUnsafe(
          `INSERT INTO "IngestionRun" (id, feedid, status, scheduledat) VALUES ($1::text, $2::text, 'PENDING', NOW())`,
          ingestionRunId, row.feedid
        );
        await enqueueBackgroundJob(
          JOB_TYPES.INGESTION_RUN,
          { feedId: row.feedid, accountId: COMPARATOR_ACCOUNT_ID, ingestionRunId },
          { dedupKey: `ingest:${row.feedid}`, dedupWindowMs: 5000 }
        );
        return res.status(202).json({ feedId: row.feedid, ingestionRunId, status: 'PENDING' });
      }

      const result = await ingestCsvFromUrl({ prisma, feed: { id: row.feedid, mappingjson: row.mappingjson }, csvUrl });
      return res.status(200).json({ feedId: row.feedid, result });
    } catch (e) {
      console.error('Comparator ingest error:', e);
      return res.status(500).json({ message: e.message || 'Erreur ingestion comparateur' });
    }
  });

  // POST /api/v1/comparator/internal/sources/:id/approval — change le statut d'approbation AWIN.
  // Seules les sources 'approved' voient leurs offres affichées (gating au matching).
  app.post('/api/v1/comparator/internal/sources/:id/approval', async (req, res) => {
    const prisma = getPrisma();
    const prismaReady = getPrismaReady();
    try {
      if (!ensureAuthorized(req, res)) return;
      if (!prismaReady || !prisma) {
        return res.status(503).json({ message: 'Prisma non disponible' });
      }
      const status = req.body && req.body.status;
      if (!isValidApprovalStatus(status)) {
        return res.status(400).json({ message: `status invalide (attendu : ${APPROVAL_STATUSES.join(', ')})` });
      }
      const updated = await prisma.$executeRawUnsafe(`
        UPDATE "FeedSource" SET approvalstatus = $1::text, updatedat = NOW()
        WHERE id = $2::text AND accountid = $3::text
      `, status, req.params.id, COMPARATOR_ACCOUNT_ID);
      if (!updated) {
        return res.status(404).json({ message: 'Source introuvable (hors périmètre comparateur)' });
      }
      return res.status(200).json({ sourceId: req.params.id, approvalStatus: status });
    } catch (e) {
      console.error('Comparator approval error:', e);
      return res.status(500).json({ message: e.message || 'Erreur mise à jour approbation' });
    }
  });

  // POST /api/v1/comparator/internal/sources/sync-awin
  // Onboarding AUTOMATIQUE : découvre les flux AWIN joints (Create-a-Feed API) et
  // crée/met à jour les sources correspondantes. Idempotent (clé advertiserId+pays).
  // Les sources créées restent en `pending` — l'approbation reste une étape explicite.
  // Body optionnel : { dryRun, minProducts, countries: ['FR'], defaultCountry: 'FR' }.
  app.post('/api/v1/comparator/internal/sources/sync-awin', async (req, res) => {
    const prisma = getPrisma();
    const prismaReady = getPrismaReady();
    try {
      if (!ensureAuthorized(req, res)) return;
      if (!prismaReady || !prisma) {
        return res.status(503).json({ message: 'Prisma non disponible' });
      }
      const apiKey = (process.env.AWIN_DATAFEED_API_KEY || '').trim();
      // Le publisherId fait partie de l'URL de la liste (format « darwin »), il est donc
      // indispensable ici — pas seulement pour le cashback.
      const publisherId = (process.env.COMPARATOR_PUBLISHER_ID || '').trim();
      if (!apiKey || !publisherId) {
        return res.status(503).json({
          message: 'Onboarding AWIN non configuré (AWIN_DATAFEED_API_KEY / COMPARATOR_PUBLISHER_ID manquant)',
        });
      }

      const body = req.body || {};
      const opts = {
        minProducts: Number.isFinite(body.minProducts) ? body.minProducts : 1,
        countries: Array.isArray(body.countries) ? body.countries : undefined,
        defaultCountry: typeof body.defaultCountry === 'string' ? body.defaultCountry : undefined,
      };
      const dryRun = body.dryRun === true;

      const feeds = await fetchDatafeedList({ apiKey, publisherId });
      const existing = await listExistingAwinSources(prisma);
      const plan = planAwinSync(feeds, existing, opts);

      const created = [];
      const updated = [];
      if (!dryRun) {
        for (const item of plan.toCreate) {
          // Mapping construit depuis les EN-TÊTES RÉELS du flux : chaque flux
          // AWIN sert son propre sous-ensemble de colonnes, un défaut aveugle
          // casse l'ingestion (incident KoRo 17-18/07 : mapping sans colonne
          // correspondante → repli 1re colonne → catalogue écrasé puis purgé).
          // En cas d'échec réseau, on retombe sur le défaut : la source naît
          // `pending`, le mapping sera revu à l'approbation.
          let mappingJson;
          try {
            const headerMapping = buildMappingFromHeaders(await fetchFeedHeaders({ csvUrl: item.csvUrl }));
            // createAwinSource FUSIONNE avec le défaut : on neutralise ('' =
            // ignoré par mapRowToItem) les clés du défaut absentes du flux,
            // sinon le merge réintroduirait des colonnes fantômes.
            const neutralized = Object.fromEntries(Object.keys(defaultAwinMapping()).map((k) => [k, '']));
            mappingJson = { ...neutralized, ...headerMapping };
          } catch (headerErr) {
            console.warn(`[sync-awin] en-têtes illisibles pour ${item.name} (${headerErr.message}) — mapping par défaut`);
            mappingJson = undefined;
          }
          const { sourceId, feedId } = await createAwinSource(prisma, {
            name: item.name, csvUrl: item.csvUrl,
            advertiserId: item.feed.advertiserId, countryCode: item.countryCode,
            mappingJson,
          });
          created.push({ sourceId, feedId, advertiserId: item.feed.advertiserId, countryCode: item.countryCode, name: item.name });
        }
        for (const item of plan.toUpdate) {
          await updateAwinSourceCsvUrl(prisma, { sourceId: item.sourceId, csvUrl: item.csvUrl, name: item.name });
          updated.push({ sourceId: item.sourceId, advertiserId: item.feed.advertiserId, countryCode: item.countryCode });
        }
      }

      return res.status(200).json({
        dryRun,
        discovered: feeds.length,
        joined: feeds.filter((f) => f.joined).length,
        planned: { create: plan.toCreate.length, update: plan.toUpdate.length, skip: plan.skipped.length },
        created,
        updated,
        // Compte des raisons de skip (sans détailler chaque flux) pour le diagnostic.
        skippedReasons: plan.skipped.reduce((acc, s) => { acc[s.reason] = (acc[s.reason] || 0) + 1; return acc; }, {}),
      });
    } catch (e) {
      console.error('Comparator sync-awin error:', e);
      return res.status(502).json({ message: e.message || 'Erreur synchronisation AWIN' });
    }
  });

  // GET /api/v1/comparator/internal/reporting/merchants?from=&to=&days=
  // Performance affiliation par marchand (clics × conversions cashback). Pilotage.
  app.get('/api/v1/comparator/internal/reporting/merchants', async (req, res) => {
    const prisma = getPrisma();
    const prismaReady = getPrismaReady();
    try {
      if (!ensureAuthorized(req, res)) return;
      if (!prismaReady || !prisma) {
        return res.status(503).json({ message: 'Prisma non disponible' });
      }
      const days = req.query.days != null ? Math.min(365, Math.max(1, parseInt(req.query.days, 10) || 30)) : undefined;
      const report = await getMerchantPerformance(prisma, {
        from: req.query.from || undefined,
        to: req.query.to || undefined,
        days,
      });
      return res.status(200).json(report);
    } catch (e) {
      console.error('Comparator merchant reporting error:', e);
      return res.status(500).json({ message: e.message || 'Erreur reporting marchand' });
    }
  });

  // GET /api/v1/comparator/internal/config-status
  // Diagnostic de configuration (booléens uniquement, JAMAIS les valeurs de secrets).
  // Permet de vérifier d'un coup d'œil ce qui est branché en prod.
  app.get('/api/v1/comparator/internal/config-status', async (req, res) => {
    if (!ensureAuthorized(req, res)) return;
    const isSet = (k) => typeof process.env[k] === 'string' && process.env[k].trim().length > 0;
    return res.status(200).json({
      accountId: COMPARATOR_ACCOUNT_ID,
      ingestSecret: isSet('COMPARATOR_INGEST_SECRET'),
      schedulerSecret: isSet('SCHEDULER_SECRET'),
      awin: {
        apiToken: isSet('AWIN_API_TOKEN'),            // poll conversions (cashback)
        publisherId: isSet('COMPARATOR_PUBLISHER_ID'),
        datafeedApiKey: isSet('AWIN_DATAFEED_API_KEY'), // onboarding auto
      },
      cashback: {
        // true seulement si la chaîne de poll est complète.
        ready: isSet('AWIN_API_TOKEN') && isSet('COMPARATOR_PUBLISHER_ID'),
        share: Number(process.env.COMPARATOR_CASHBACK_SHARE) || 0.5,
      },
      onboarding: { ready: isSet('AWIN_DATAFEED_API_KEY') },
    });
  });
}

module.exports = {
  registerComparatorRoutes,
  // helpers purs (testables sans réseau ni DB)
  checkSecret,
  normalizeCountryCode,
  extractProvidedSecret,
  defaultAwinMapping,
  isValidApprovalStatus,
};
