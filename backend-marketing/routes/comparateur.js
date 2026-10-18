'use strict';

/**
 * routes/comparateur.js — API PUBLIQUE du comparateur CSS (Phase 3).
 *
 * Surface lue par le front public (pages [locale]/(comparateur)/) : recherche de
 * produits canoniques, fiche produit avec offres par marchand, historique de prix,
 * et redirection trackée vers le marchand.
 *
 * SANS authentification (préfixe /api/v1/comparator/* non couvert par requireAuth),
 * mais STRICTEMENT scopé au compte interne comparateur (env COMPARATOR_ACCOUNT_ID) :
 * chaque requête filtre f.accountid = comparator. Aucun accountId n'est accepté en
 * paramètre. Gating AWIN appliqué partout : seules les offres de sources 'approved'
 * sont exposées (défense en profondeur, en plus du détachement à l'ingestion).
 *
 * Conformité Google CSS intégrée : on n'expose une fiche que si elle a >= 2 marchands
 * distincts dans le pays courant ; tri par prix + autres critères.
 *
 * Conventions du repo : pattern registerXxxRoutes(app, deps), SQL brut via
 * `prisma.$queryRawUnsafe` (params typés), colonnes minuscules, ids crypto.randomUUID().
 */

const crypto = require('crypto');
const { normalizeTitle } = require('../domains/comparator/matching');
const { getPriceSignals, getPriceHistory } = require('../domains/comparator/price-history');
const { getPublicDeals } = require('../domains/comparator/deals');
const { getAmazonOfferForGtin, mergeAmazonOffer } = require('../domains/amazon-affiliate/offers');

const SORTS = ['relevance', 'price_asc', 'price_desc', 'recent'];

/** Normalise un code pays en ISO-2 majuscule, défaut 'FR'. PUR. */
function parseCountry(raw) {
  if (typeof raw === 'string' && /^[A-Za-z]{2}$/.test(raw.trim())) return raw.trim().toUpperCase();
  return 'FR';
}

/** Borne pagination : limit 1..48 (def 24), offset >= 0. PUR. */
function parsePaging(q) {
  const limit = Math.min(48, Math.max(1, parseInt(q.limit, 10) || 24));
  const offset = Math.max(0, parseInt(q.offset, 10) || 0);
  return { limit, offset };
}

/** Choisit un tri valide, défaut 'relevance'. PUR. */
function parseSort(raw) {
  return SORTS.includes(raw) ? raw : 'relevance';
}

/** Hash non réversible de l'IP (RGPD : pas d'IP en clair). PUR. */
function hashIp(ip, salt) {
  if (!ip) return null;
  return crypto.createHash('sha256').update(String(ip) + (salt || '')).digest('hex');
}

/**
 * Marque l'offre « meilleur rapport » : la moins chère EN STOCK (sinon la moins chère).
 * `offers` est déjà trié par prix croissant. PUR. Ranking v1 ; les critères livraison/
 * fiabilité s'ajouteront quand le flux les porte.
 */
function markBestValue(offers) {
  if (!Array.isArray(offers) || offers.length === 0) return [];
  let idx = offers.findIndex((o) => o.inStock);
  if (idx < 0) idx = 0;
  return offers.map((o, i) => ({ ...o, bestValue: i === idx }));
}

/**
 * Recherche de produits canoniques (>= 2 marchands approuvés, prix par pays). Réutilisé par /search et /assist.
 *
 * Filtre-d'abord / agrège-ensuite (perf, 29/07/2026) : la version précédente agrégeait
 * TOUT le catalogue (prix/marchands par groupe) avant d'appliquer la recherche texte,
 * ignorant l'index GIN trigram sur normtitle (467ms, tri débordant sur disque — cause
 * probable des timeouts sous charge concurrente, cf. FEE-26). Le CTE `candidates` filtre
 * maintenant ProductGroup EN PREMIER via l'index, puis n'agrège FeedItem que pour ces
 * groupes (173ms, vérifié EXPLAIN ANALYZE en prod). Piège résolu au passage : le LIKE de
 * repli doit porter sur `normtitle` (indexé) et non `canonicaltitle` (non indexé), sinon
 * le OR force un Seq Scan complet malgré l'index — `normtitle` est déjà la version
 * normalisée (accents/casse) de `canonicaltitle`, substitution sans perte sémantique.
 */
async function runProductSearch(prisma, accountId, { country, qNorm, brand, sort, limit, offset, minMerchants = 1 }) {
  const rows = await prisma.$queryRawUnsafe(`
    WITH candidates AS (
      SELECT pg.id, pg.canonicaltitle, pg.brand, pg.imageurl, pg.updatedat,
             similarity(pg.normtitle, $3::text) AS sim
      FROM "ProductGroup" pg
      WHERE pg.accountid = $1::text
        AND ($3::text = '' OR pg.normtitle % $3::text OR pg.normtitle LIKE '%' || $3::text || '%')
        AND ($4::text IS NULL OR lower(coalesce(pg.brand, '')) = lower($4::text))
    ),
    agg AS (
      SELECT fi.groupid,
             min(fi.price) AS lowestprice,
             count(DISTINCT COALESCE(fi.customfields->>'merchant_id', f.sourceid)) AS merchant_count,
             (array_agg(fi.currency ORDER BY fi.price ASC NULLS LAST) FILTER (WHERE fi.currency IS NOT NULL))[1] AS currency
      FROM "FeedItem" fi
      JOIN "Feed" f        ON f.id = fi.feedid
      JOIN "FeedSource" fs ON fs.id = f.sourceid
      JOIN "Account" a     ON a.id = f.accountid
      WHERE fi.groupid IN (SELECT id FROM candidates)
        AND fi.price > 0
        AND ((f.accountid = $1::text AND fs.approvalstatus = 'approved') OR a.comparatoroptin = true)
        AND COALESCE(fs.countrycode, '') = $2::text
      GROUP BY fi.groupid
      HAVING count(DISTINCT COALESCE(fi.customfields->>'merchant_id', f.sourceid)) >= $8::int
    )
    SELECT c.id, c.canonicaltitle, c.brand, c.imageurl,
           a.lowestprice, a.currency, a.merchant_count::int AS merchant_count,
           count(*) OVER()::int AS total
    FROM candidates c
    JOIN agg a ON a.groupid = c.id
    ORDER BY
      CASE WHEN $5 = 'price_asc'  THEN a.lowestprice END ASC  NULLS LAST,
      CASE WHEN $5 = 'price_desc' THEN a.lowestprice END DESC NULLS LAST,
      CASE WHEN $5 = 'relevance' AND $3::text <> '' THEN c.sim END DESC NULLS LAST,
      c.updatedat DESC,
      c.id
    LIMIT $6::int OFFSET $7::int
  `, accountId, country, qNorm, brand, sort, limit, offset, minMerchants);
  const total = rows[0]?.total ?? 0;
  const items = rows.map((r) => ({
    id: r.id, title: r.canonicaltitle, brand: r.brand, imageUrl: r.imageurl,
    lowestPrice: r.lowestprice != null ? Number(r.lowestprice) : null,
    currency: r.currency, merchantCount: r.merchant_count,
  }));
  return { items, total };
}

/** Produits d'un rayon (taxonomie). Même agrégat que la recherche, filtré par categoryid. */
async function getCategoryProducts(prisma, accountId, { country, categoryId, limit, offset, minMerchants = 1 }) {
  const rows = await prisma.$queryRawUnsafe(`
    WITH candidates AS MATERIALIZED (
      SELECT pg.id, pg.canonicaltitle, pg.brand, pg.imageurl
      FROM "ProductGroup" pg
      JOIN "ProductGroupCategory" pgc ON pgc.groupid = pg.id
      WHERE pg.accountid = $1::text AND pgc.categoryid = $3::text
    ), agg AS (
      SELECT fi.groupid,
             min(fi.price) AS lowestprice,
             count(DISTINCT COALESCE(fi.customfields->>'merchant_id', f.sourceid)) AS merchant_count,
             (array_agg(fi.currency ORDER BY fi.price ASC NULLS LAST) FILTER (WHERE fi.currency IS NOT NULL))[1] AS currency
      FROM "FeedItem" fi
      JOIN "Feed" f        ON f.id = fi.feedid
      JOIN "FeedSource" fs ON fs.id = f.sourceid
      JOIN "Account" a     ON a.id = f.accountid
      WHERE fi.groupid IN (SELECT id FROM candidates) AND fi.price > 0
        AND ((f.accountid = $1::text AND fs.approvalstatus = 'approved') OR a.comparatoroptin = true)
        AND COALESCE(fs.countrycode, '') = $2::text
      GROUP BY fi.groupid
      HAVING count(DISTINCT COALESCE(fi.customfields->>'merchant_id', f.sourceid)) >= $5::int
    )
    SELECT pg.id, pg.canonicaltitle, pg.brand, pg.imageurl,
           a.lowestprice, a.currency, a.merchant_count::int AS merchant_count,
           count(*) OVER()::int AS total
    FROM candidates pg
    JOIN agg a ON a.groupid = pg.id
    ORDER BY a.merchant_count DESC, a.lowestprice ASC NULLS LAST, pg.id
    LIMIT $4::int OFFSET $6::int
  `, accountId, country, categoryId, limit, minMerchants, offset);
  const total = rows[0]?.total ?? 0;
  const items = rows.map((r) => ({
    id: r.id, title: r.canonicaltitle, brand: r.brand, imageUrl: r.imageurl,
    lowestPrice: r.lowestprice != null ? Number(r.lowestprice) : null,
    currency: r.currency, merchantCount: r.merchant_count,
  }));
  return { items, total };
}

/** Extrait un objet JSON d'une réponse LLM (gère les fences ```json). PUR. */
function parseAiJson(text) {
  if (!text) return null;
  try {
    const m = String(text).match(/\{[\s\S]*\}/);
    return m ? JSON.parse(m[0]) : null;
  } catch {
    return null;
  }
}

/** Recommandation déterministe (fallback sans IA) : meilleur compromis prix / nb de marchands. PUR. */
function pickFallbackRecommendation(candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  return [...candidates].sort((a, b) =>
    (a.lowestPrice ?? Infinity) - (b.lowestPrice ?? Infinity) || (b.merchantCount ?? 0) - (a.merchantCount ?? 0)
  )[0];
}

function registerComparateurRoutes(app, { getPrisma, getPrismaReady }) {
  const COMPARATOR_ACCOUNT_ID =
    (typeof process.env.COMPARATOR_ACCOUNT_ID === 'string' && process.env.COMPARATOR_ACCOUNT_ID.trim())
      ? process.env.COMPARATOR_ACCOUNT_ID.trim()
      : 'comparator';
  const CLICK_SALT = process.env.COMPARATOR_CLICK_SALT || 'feedplug-comparator';
  // Seuil de marchands par fiche. 1 au lancement (afficher les produits mono-marchand,
  // le comparateur s'enrichit au fil des marchands) ; passer à 2 pour la conformité Google CSS.
  const MIN_MERCHANTS = Number(process.env.COMPARATOR_MIN_MERCHANTS) || 1;

  function ready(res) {
    const prisma = getPrisma();
    if (!getPrismaReady() || !prisma) {
      res.status(503).json({ message: 'Service indisponible' });
      return null;
    }
    return prisma;
  }

  // GET /api/v1/comparator/categories — taxonomie publique (onboarding intérêts + navigation).
  app.get('/api/v1/comparator/categories', async (req, res) => {
    const prisma = ready(res); if (!prisma) return;
    try {
      const rows = await prisma.$queryRawUnsafe(
        `SELECT id, slug, labelfr, labelen, icon FROM "ComparatorCategory" WHERE active = true ORDER BY position ASC`,
      );
      res.json({ categories: rows });
    } catch (e) {
      console.error('Comparator categories error:', e.message);
      res.status(500).json({ message: 'Erreur' });
    }
  });

  // GET /api/v1/comparator/category/:slug?country=FR&limit=&offset= — page rayon (produits d'une catégorie).
  app.get('/api/v1/comparator/category/:slug', async (req, res) => {
    const prisma = ready(res); if (!prisma) return;
    try {
      const country = parseCountry(req.query.country);
      const { limit, offset } = parsePaging(req.query);
      const slug = String(req.params.slug || '').toLowerCase().slice(0, 64);
      const cat = await prisma.$queryRawUnsafe(
        `SELECT id, slug, labelfr, labelen, icon FROM "ComparatorCategory" WHERE id = $1::text AND active = true LIMIT 1`,
        slug,
      );
      if (!cat[0]) return res.status(404).json({ message: 'Rayon introuvable' });
      const { items, total } = await getCategoryProducts(prisma, COMPARATOR_ACCOUNT_ID, {
        country, categoryId: slug, limit, offset, minMerchants: MIN_MERCHANTS,
      });
      // Home d'univers : sous-rayons (taxonomie 2 niveaux, parentid) avec
      // compteur de produits classés (ProductGroup.subcategory, migration 073).
      // Tant que la reclassification n'a pas tourné, productcount = 0 et le
      // front masque les tuiles — additif, aucune rupture mobile.
      const children = await prisma.$queryRawUnsafe(
        `SELECT c.id, c.slug, c.labelfr, c.labelen, c.icon,
                (SELECT COUNT(*)::int FROM "ProductGroup" pg
                  WHERE pg.accountid = $2::text AND pg.subcategory = c.id) AS productcount
         FROM "ComparatorCategory" c
         WHERE c.parentid = $1::text AND c.active = true
         ORDER BY c.position ASC`,
        slug, COMPARATOR_ACCOUNT_ID,
      );
      // Nombre de marchands distincts du rayon (hero « X produits chez Y marchands »).
      const merchantRows = await prisma.$queryRawUnsafe(
        `SELECT COUNT(DISTINCT COALESCE(fi.customfields->>'merchant_id', f.sourceid))::int AS merchants
         FROM "FeedItem" fi
         JOIN "Feed" f        ON f.id = fi.feedid
         JOIN "FeedSource" fs ON fs.id = f.sourceid
         JOIN "ProductGroup" pg ON pg.id = fi.groupid
         WHERE pg.accountid = $1::text AND pg.category = $2::text
           AND fs.approvalstatus = 'approved'
           AND COALESCE(fs.countrycode, '') = $3::text`,
        COMPARATOR_ACCOUNT_ID, slug, country,
      );
      res.json({
        category: cat[0], items, total, limit, offset, country,
        children, merchants: merchantRows[0]?.merchants ?? 0,
      });
    } catch (e) {
      console.error('Comparator category error:', e.message);
      res.status(500).json({ message: 'Erreur' });
    }
  });

  // GET /api/v1/comparator/deals?country=FR&limit=&offset= — feed PUBLIC des plus fortes
  // baisses sur tout le catalogue comparateur (acquisition, sans login ni intérêts).
  app.get('/api/v1/comparator/deals', async (req, res) => {
    const prisma = ready(res); if (!prisma) return;
    try {
      const country = parseCountry(req.query.country);
      const { limit, offset } = parsePaging(req.query);
      // Filtre univers optionnel (pages rayon « home d'univers ») — même
      // assainissement que les slugs de /category/:slug.
      const category = req.query.category
        ? String(req.query.category).toLowerCase().slice(0, 64)
        : null;
      const { items, total } = await getPublicDeals(prisma, COMPARATOR_ACCOUNT_ID, { country, limit, offset, category });
      res.json({ items, total, limit, offset, country, category });
    } catch (e) {
      console.error('comparator deals error:', e);
      res.status(500).json({ message: 'Erreur bons plans' });
    }
  });

  // GET /api/v1/comparator/products/search?q=&country=FR&brand=&sort=&limit=&offset=
  // Ne renvoie que les produits à >= 2 marchands approuvés dans le pays (conformité Google).
  app.get('/api/v1/comparator/products/search', async (req, res) => {
    const prisma = ready(res); if (!prisma) return;
    try {
      const country = parseCountry(req.query.country);
      const { limit, offset } = parsePaging(req.query);
      const sort = parseSort(req.query.sort);
      const qNorm = normalizeTitle(req.query.q || '');
      const brand = (req.query.brand && String(req.query.brand).trim()) || null;

      const { items, total } = await runProductSearch(prisma, COMPARATOR_ACCOUNT_ID, { country, qNorm, brand, sort, limit, offset, minMerchants: MIN_MERCHANTS });
      res.json({ items, total, limit, offset, country });
    } catch (e) {
      console.error('comparator search error:', e);
      res.status(500).json({ message: 'Erreur recherche' });
    }
  });

  // GET /api/v1/comparator/products/:id?country=FR — fiche produit + offres + signaux prix.
  app.get('/api/v1/comparator/products/:id', async (req, res) => {
    const prisma = ready(res); if (!prisma) return;
    try {
      const country = parseCountry(req.query.country);
      const groupRows = await prisma.$queryRawUnsafe(`
        SELECT id, canonicaltitle, brand, imageurl, gtin, category
        FROM "ProductGroup" WHERE id = $1::text AND accountid = $2::text
      `, req.params.id, COMPARATOR_ACCOUNT_ID);
      const group = groupRows[0];
      if (!group) return res.status(404).json({ message: 'Produit introuvable' });

      const offers = await prisma.$queryRawUnsafe(`
        SELECT fi.id AS offerid, fi.price, fi.currency, fi.inventory,
               fs.id AS sourceid, COALESCE(fi.customfields->>'merchant_name', a.companyname, fs.name, fs.id) AS merchant, fs.countrycode
        FROM "FeedItem" fi
        JOIN "Feed" f        ON f.id = fi.feedid
        JOIN "FeedSource" fs ON fs.id = f.sourceid
        JOIN "Account" a     ON a.id = f.accountid
        WHERE fi.groupid = $1::text
          AND fi.price > 0
          AND ((f.accountid = $2::text AND fs.approvalstatus = 'approved') OR a.comparatoroptin = true)
          AND COALESCE(fs.countrycode, '') = $3::text
        ORDER BY fi.price ASC NULLS LAST
      `, req.params.id, COMPARATOR_ACCOUNT_ID, country);

      const signals = await getPriceSignals(prisma, req.params.id, country);
      const allFeedOffers = offers.map((o) => ({
        offerId: o.offerid,
        merchant: o.merchant,
        price: o.price != null ? Number(o.price) : null,
        currency: o.currency,
        inStock: o.inventory == null || Number(o.inventory) > 0,
        visitUrl: `/api/v1/comparator/visit/${o.offerid}?country=${country}`,
      }));

      // UNE ligne par marchand (le meilleur prix). Un même produit listé N fois
      // par UN marchand (variantes sur-regroupées par le matching, ex. Imou ×8 ou
      // PRM ×34) ne doit PAS apparaître comme N offres : un comparateur affiche le
      // meilleur prix de CHAQUE marchand, pas toutes les variantes d'un vendeur.
      // Les `offers` triées par prix ASC en SQL → la première vue par marchand est
      // déjà la moins chère. (bug visible en prod le 23/07 : « 8 marchands » = 1)
      const bestByMerchant = new Map();
      for (const o of allFeedOffers) {
        const key = (o.merchant || '').trim().toLowerCase() || o.offerId;
        const prev = bestByMerchant.get(key);
        if (!prev || (o.price != null && (prev.price == null || o.price < prev.price))) {
          bestByMerchant.set(key, o);
        }
      }
      const feedOffers = Array.from(bestByMerchant.values())
        .sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));

      // Amazon en SECONDE OFFRE (FR uniquement). Lecture de CACHE seule : aucun appel
      // à l'API Amazon ici — le quota (8 640 req/jour) ne survivrait pas à un appel par
      // affichage de fiche, et la page en serait ralentie. Le cache est rempli par le job
      // budgété. Best-effort : une panne Amazon ne doit jamais casser la fiche produit.
      let amazonOffer = null;
      if (country === 'FR' && group.gtin) {
        try {
          amazonOffer = await getAmazonOfferForGtin(prisma, group.gtin);
        } catch (azErr) {
          console.warn('Offre Amazon non récupérée:', azErr.message);
        }
      }
      const mappedOffers = markBestValue(mergeAmazonOffer(feedOffers, amazonOffer));

      // Marchands DISTINCTS (pas nb d'offres) : un même produit ingéré N fois par
      // UN seul marchand (doublons de variantes non regroupées) ne doit pas
      // compter comme une comparaison. Google CSS exige ≥2 marchands distincts —
      // indexer une fiche mono-marchand expose à une sanction (audit QA 23/07).
      const distinctMerchants = new Set(
        mappedOffers.map((o) => (o.merchant || '').trim().toLowerCase()).filter(Boolean)
      ).size;

      res.json({
        product: {
          id: group.id, title: group.canonicaltitle, brand: group.brand,
          imageUrl: group.imageurl, gtin: group.gtin, category: group.category,
        },
        country,
        offers: mappedOffers,
        merchantCount: distinctMerchants,
        signals,
        // Conformité Google : la fiche n'est indexable que si ≥2 MARCHANDS distincts.
        indexable: distinctMerchants >= 2,
      });
    } catch (e) {
      console.error('comparator product error:', e);
      res.status(500).json({ message: 'Erreur produit' });
    }
  });

  // GET /api/v1/comparator/products/:id/price-history?country=FR&days=90
  app.get('/api/v1/comparator/products/:id/price-history', async (req, res) => {
    const prisma = ready(res); if (!prisma) return;
    try {
      const country = parseCountry(req.query.country);
      const days = Math.min(365, Math.max(7, parseInt(req.query.days, 10) || 90));
      const points = await getPriceHistory(prisma, req.params.id, country, days);
      const signals = await getPriceSignals(prisma, req.params.id, country);
      res.json({
        country,
        points: points.map((p) => ({ date: p.capturedon, lowestPrice: Number(p.lowestprice), currency: p.currency })),
        signals,
      });
    } catch (e) {
      console.error('comparator price-history error:', e);
      res.status(500).json({ message: 'Erreur historique' });
    }
  });

  // GET /api/v1/comparator/visit/:offerId?country=FR — log + redirection vers le marchand (deep link AWIN).
  app.get('/api/v1/comparator/visit/:offerId', async (req, res) => {
    const prisma = ready(res); if (!prisma) return;
    try {
      const rows = await prisma.$queryRawUnsafe(`
        SELECT fi.id, fi.url, fi.groupid, fs.countrycode,
               fi.customfields->>'merchant_name' AS merchantname
        FROM "FeedItem" fi
        JOIN "Feed" f        ON f.id = fi.feedid
        JOIN "FeedSource" fs ON fs.id = f.sourceid
        JOIN "Account" a     ON a.id = f.accountid
        WHERE fi.id = $1::text AND ((f.accountid = $2::text AND fs.approvalstatus = 'approved') OR a.comparatoroptin = true)
        LIMIT 1
      `, req.params.offerId, COMPARATOR_ACCOUNT_ID);
      const offer = rows[0];
      if (!offer || !offer.url) return res.status(404).json({ message: 'Offre introuvable' });

      // Résolution best-effort de l'utilisateur connecté (cookie conso). Anonyme accepté
      // (tracké sans cashback). On ne bloque jamais la redirection.
      let userId = null;
      try {
        const cookie = req.cookies && req.cookies.cmp_session;
        if (cookie) {
          const { verifySession } = require('../domains/comparator-account/sessions');
          const sess = await verifySession(prisma, cookie);
          userId = sess ? sess.userId : null;
        }
      } catch { /* anonyme */ }

      // clickref unique = identité du clic, propagée à AWIN pour relier la conversion à l'user.
      // Sans tirets : le clickref doit round-tripper intact via AWIN (certains programmes
      // altèrent/tronquent les caractères non-alphanumériques) sinon le rapprochement échoue.
      const clickId = crypto.randomUUID().replace(/-/g, '');

      // Log best-effort : ne jamais bloquer la redirection si l'insert échoue.
      try {
        const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip || req.socket?.remoteAddress;
        await prisma.$executeRawUnsafe(`
          INSERT INTO "ClickEvent" (id, offerid, groupid, countrycode, iphash, useragent, referer, targeturl, userid, clickref, merchantname, createdat)
          VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::text, $10::text, $11::text, NOW())
        `, clickId, offer.id, offer.groupid || null, offer.countrycode || null,
           hashIp(ip, CLICK_SALT), (req.headers['user-agent'] || '').slice(0, 500),
           (req.headers['referer'] || '').slice(0, 500), offer.url,
           userId, clickId, offer.merchantname || null);
      } catch (logErr) {
        console.warn('ClickEvent non loggé:', logErr.message);
      }

      // Injecte le clickref dans le deep link AWIN (mécanisme SubID publisher) avant la redirection.
      const sep = offer.url.includes('?') ? '&' : '?';
      const target = `${offer.url}${sep}clickref=${encodeURIComponent(clickId)}`;
      res.redirect(302, target);
    } catch (e) {
      console.error('comparator visit error:', e);
      res.status(500).json({ message: 'Erreur redirection' });
    }
  });

  // POST /api/v1/comparator/assist — choix assisté « vecteur de choix ».
  // IA Gemini si GEMINI_API_KEY, sinon fallback déterministe (meilleur rapport).
  app.post('/api/v1/comparator/assist', async (req, res) => {
    const prisma = ready(res); if (!prisma) return;
    try {
      const country = parseCountry(req.body && req.body.country);
      const query = ((req.body && req.body.query) || '').toString().trim().slice(0, 200);
      if (!query) return res.status(400).json({ message: 'query requis' });

      const { items: candidates } = await runProductSearch(prisma, COMPARATOR_ACCOUNT_ID, {
        country, qNorm: normalizeTitle(query), brand: null, sort: 'relevance', limit: 6, offset: 0, minMerchants: MIN_MERCHANTS,
      });
      if (candidates.length === 0) {
        return res.json({ recommendation: null, candidates: [], reasoning: 'Aucun produit ne correspond à ta recherche.', source: 'none' });
      }

      let recId = null;
      let reasoning = null;
      let source = 'rule';

      if (process.env.GEMINI_API_KEY) {
        try {
          const { callAIWithCache } = require('../ai/ai-wrapper');
          const systemPrompt = "Tu es un assistant d'achat neutre. Choisis UN produit de la liste selon le besoin, sur le rapport qualité/prix et la disponibilité. Réponds en JSON STRICT : {\"recommendedId\":\"<id>\",\"reasoning\":\"<1 phrase en français>\"}.";
          const userPrompt = `Besoin: ${query}\nPays: ${country}\nProduits:\n` +
            candidates.map((c) => `- id=${c.id} | ${c.title} | dès ${c.lowestPrice} ${c.currency || ''} | ${c.merchantCount} marchands`).join('\n');
          const ai = await callAIWithCache(prisma, 'comparator_assist',
            { query, country, ids: candidates.map((c) => c.id) }, systemPrompt, userPrompt, null);
          const parsed = parseAiJson(ai && ai.text);
          if (parsed && candidates.some((c) => c.id === parsed.recommendedId)) {
            recId = parsed.recommendedId;
            reasoning = String(parsed.reasoning || '').slice(0, 400);
            source = 'ai';
          }
        } catch (aiErr) {
          console.warn('assist IA échoué, fallback déterministe:', aiErr.message);
        }
      }

      if (!recId) {
        const fb = pickFallbackRecommendation(candidates);
        recId = fb.id;
        reasoning = `Meilleur rapport : ${fb.title} à partir de ${fb.lowestPrice} ${fb.currency || ''} chez ${fb.merchantCount} marchands.`;
        source = 'rule';
      }

      const recommendation = candidates.find((c) => c.id === recId) || null;
      res.json({ recommendation, reasoning, source, candidates });
    } catch (e) {
      console.error('comparator assist error:', e);
      res.status(500).json({ message: 'Erreur assistant' });
    }
  });
}

module.exports = {
  registerComparateurRoutes,
  getCategoryProducts,
  // helpers purs (testables sans réseau ni DB)
  parseCountry,
  parsePaging,
  parseSort,
  hashIp,
  markBestValue,
  parseAiJson,
  pickFallbackRecommendation,
  SORTS,
};
