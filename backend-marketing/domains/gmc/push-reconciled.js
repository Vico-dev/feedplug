'use strict';

const { performance } = require('node:perf_hooks');
const { AbortSignal } = globalThis;
const { requireDistributionAccess } = require('../billing/distribution-access');
const { prepareItemsForOutput } = require('../../rules/output-pipeline');
const { setMerchantText } = require('./generated-content');
const { createPublicationStore, publicationKeys, productPath, PUBLICATION_TIMEOUT_MS } = require('./publications');

/**
 * domains/gmc/push.js — Domaine Google Merchant Center (GMC) push.
 *
 * MIGRATION Content API for Shopping v2.1 → Merchant API v1 (08/07/2026).
 * Content API v2.1 ferme le 18/08/2026 ; v1beta a été coupé le 28/02/2026, la
 * version live est donc `v1` sur `merchantapi.googleapis.com`.
 *
 * Changements structurants imposés par Merchant API :
 *  - `products.custombatch` (insert par lot) N'EXISTE PLUS. On envoie des
 *    `productInputs.insert` individuels, parallélisés (pool borné). insert = upsert.
 *  - Toute écriture produit exige un `dataSource`. Chaque périmètre FeedPlug
 *    utilise sa source API dédiée et un registre des offres qu'il gère.
 *  - Les attributs produit (title, price, link, …) descendent dans un sous-objet
 *    `productAttributes`. `price` = `{ amountMicros, currencyCode }` (plus `value`).
 *    `availability`/`condition` = enums MAJUSCULES. `gtin` → `gtins[]`.
 *    `targetCountry` → `feedLabel`.
 *  - `accounts/authinfo` → `accounts.list` (GET /accounts/v1/accounts).
 *
 * Deux familles d'exports :
 *  1. Helpers PURS (testables sans réseau) : normalisation, mapping enums,
 *     conversion prix, construction du ProductInput, parsing accounts.list.
 *     `normalizeAvailabilityForGMC` / `normalizeConditionForGMC` restent en
 *     valeurs v2.1 minuscules car ré-utilisés par les chemins Amazon/Meta ;
 *     la conversion vers les enums Merchant API se fait au bord (to*ForMerchant).
 *  2. Factory `createGmcPush(deps)` (DI) : enrichGmcMerchantNames, executeGmcPush.
 */

// --- Endpoints Merchant API (constantes : faciles à ajuster si Google bouge) ---
const MERCHANT_API_BASE = 'https://merchantapi.googleapis.com';
const PRODUCTS_API_VERSION = 'v1';
const ACCOUNTS_API_VERSION = 'v1';
const DATASOURCES_API_VERSION = 'v1';
// Parallélisme des insert individuels (custombatch supprimé côté Merchant API).
const INSERT_CONCURRENCY = 15;
const DEFINITIVE_INSERT_REJECTIONS = new Set([400, 401, 403, 404, 422]);

// Une catégorie générique « Vêtements » envoyée par défaut classe faux tous les
// catalogues non mode. Google accepte l'absence de catégorie et peut alors
// appliquer sa propre classification. FeedPlug ne renseigne donc cet attribut
// que lorsqu'une valeur source ou une catégorisation FeedPlug existe.
const DEFAULT_GMC_CATEGORY = '';

/** Normalise la disponibilité vers les valeurs v2.1 (minuscules) — réutilisé Amazon/Meta. */
function normalizeAvailabilityForGMC(raw, inventory) {
  const s = (raw && String(raw).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()) || '';
  if (['in_stock', 'out_of_stock', 'preorder', 'backorder'].includes(s)) return s;
  if (s.includes('preorder') || s.includes('pre-order')) return 'preorder';
  if (s.includes('backorder') || s.includes('back-order')) return 'backorder';
  if (s.includes('in stock') || s.includes('instock') || s === 'in stock' || s === 'en stock' || s === 'disponible') return 'in_stock';
  if (s.includes('rupture') || s.includes('indisponible') || s.includes('epuise')) return 'out_of_stock';
  if (inventory != null && parseInt(inventory, 10) > 0) return 'in_stock';
  return 'out_of_stock';
}

/** Normalise la condition vers les valeurs v2.1 : new, refurbished, used. */
function normalizeConditionForGMC(raw) {
  const s = (raw && String(raw).toLowerCase().trim()) || '';
  if (['new', 'refurbished', 'used'].includes(s)) return s;
  if (/neuf|new|nouveau|nuevo/i.test(s)) return 'new';
  if (/reconditionn|refurbished|recondition/i.test(s)) return 'refurbished';
  if (/usag|used|occasion|second/i.test(s)) return 'used';
  return 'new';
}

/**
 * Convertit une disponibilité v2.1 (in_stock, out_of_stock, preorder, backorder)
 * vers l'enum Merchant API (IN_STOCK, OUT_OF_STOCK, PREORDER, BACKORDER).
 */
function toMerchantAvailability(v21Value) {
  return String(v21Value || 'out_of_stock').toUpperCase();
}

/** Convertit une condition v2.1 (new/refurbished/used) vers l'enum Merchant API. */
function toMerchantCondition(v21Value) {
  return String(v21Value || 'new').toUpperCase();
}

/**
 * Prix Merchant API : `amountMicros` (entier en micro-unités, sous forme de string)
 * + `currencyCode`. 19.99 EUR → amountMicros "19990000". Renvoie null si pas de prix.
 */
function priceToAmountMicros(price) {
  if (price == null || price === '') return null;
  const n = Number(price);
  if (!Number.isFinite(n)) return null;
  return String(Math.round(n * 1e6));
}

/**
 * Parse la réponse `accounts.list` (Merchant API) en options Merchant Center
 * dédoublonnées. Chaque compte : `name` = "accounts/{id}", `accountName` = libellé.
 * Conserve la forme de sortie historique { merchantId, merchantName, aggregatorId, label }
 * pour ne pas casser les appelants (routes/platforms.js).
 */
function parseGmcMerchantOptions(accountsData) {
  const rawEntries = Array.isArray(accountsData?.accounts) ? accountsData.accounts : [];
  const seen = new Set();
  const options = [];

  for (const entry of rawEntries) {
    // name = "accounts/123456" → merchantId = "123456".
    const name = String(entry?.name || '').trim();
    const idFromName = name.includes('/') ? name.split('/').pop() : name;
    const merchantId = String(idFromName || entry?.merchantId || '').trim();
    if (!merchantId || seen.has(merchantId)) continue;
    seen.add(merchantId);

    const merchantName = String(
      entry?.accountName ||
      entry?.displayName ||
      entry?.name ||
      ''
    ).trim();

    options.push({
      merchantId,
      merchantName: merchantName && merchantName !== name ? merchantName : '',
      aggregatorId: '',
      label: (merchantName && merchantName !== name) ? `${merchantName} (${merchantId})` : `Merchant Center ${merchantId}`,
    });
  }

  return options;
}

/**
 * offerId GMC : COURT (≤50) ET UNIQUE. Si originid propre (≤50) on le garde ;
 * sinon fallback sur l'id FeedItem (UUID unique/stable). Inchangé vs v2.1.
 */
function resolveGmcOfferId(item) {
  const rawOriginId = (item.originid ?? item.originId ?? '').toString().trim().replace(/\s+/g, ' ');
  return ((rawOriginId && rawOriginId.length <= 50) ? rawOriginId : item.id.toString()).substring(0, 50);
}

/**
 * Construit le corps `ProductInput` (Merchant API) pour un FeedItem.
 * Remplace buildGmcProductEntry (qui produisait la forme custombatch v2.1).
 *
 * @param {object} item   - FeedItem (champs SQL bruts : originid, customfields, …).
 * @param {object} ctx
 * @param {string} ctx.contentLanguage
 * @param {string} ctx.feedLabel                    - ex-targetCountry (ex. 'FR').
 * @param {string|null} [ctx.destinationId]
 * @param {string|null} [ctx.currencyCode]          - devise de la destination (fallback prix).
 * @param {Function} ctx.getOptimizedContentForPlatform
 * @returns {object} ProductInput
 */
function buildProductInput(item, ctx) {
  const {
    contentLanguage,
    feedLabel,
    destinationId = null,
    currencyCode = null,
    translationApplied = false,
    getOptimizedContentForPlatform,
  } = ctx;

  const cf = item.customfields && typeof item.customfields === 'object' ? item.customfields : {};
  // Destination traduite → seul le contenu PAR DESTINATION (rédigé pour ce
  // marché) peut écraser item.title/desc (déjà traduits). L'override par
  // plateforme, en langue source, court-circuiterait la traduction.
  const { title: optTitle, description: optDesc, highlights = [], generated } = getOptimizedContentForPlatform(item, 'gmc', {
    destinationId: destinationId || null,
    allowPlatformFallback: !translationApplied,
    includeProvenance: true,
  });
  const title = (optTitle || item.title || '').substring(0, 150);
  const description = (optDesc || '').replace(/<[^>]*>/g, '').substring(0, 5000);
  const availability = toMerchantAvailability(normalizeAvailabilityForGMC(cf.availability || cf.inventory, item.inventory));
  const condition = toMerchantCondition(normalizeConditionForGMC(item.condition || cf.condition));
  const googleProductCategory = (cf.google_product_category && String(cf.google_product_category).trim()) || DEFAULT_GMC_CATEGORY;

  const attributes = {
    link: item.url || cf.link || '',
    imageLink: (item.imageurl ?? item.imageUrl) || cf.image_link || '',
    availability,
    condition,
    brand: item.brand || cf.brand || '',
  };
  setMerchantText(attributes, 'title', title, generated?.title);
  setMerchantText(attributes, 'description', description, generated?.description);

  if (googleProductCategory) attributes.googleProductCategory = googleProductCategory;

  // Merchant API accepte jusqu'à 10 product highlights. Les sauvegarder dans
  // customfields.optimized.gmc ne suffisait pas : ils doivent aussi être copiés
  // dans le payload final pour être réellement diffusés dans Merchant Center.
  const productHighlights = Array.isArray(highlights)
    ? highlights
      .map((entry) => String(entry || '').replace(/<[^>]*>/g, '').trim().substring(0, 150))
      .filter(Boolean)
      .slice(0, 10)
    : [];
  if (productHighlights.length > 0) attributes.productHighlights = productHighlights;

  const amountMicros = priceToAmountMicros(item.price);
  const currency = String(item.currency || cf.currency || currencyCode || 'EUR').toUpperCase();
  if (amountMicros != null) attributes.price = { amountMicros, currencyCode: currency };
  const saleAmount = String(cf.sale_price ?? '').replace(',', '.').match(/^\s*(\d+(?:\.\d+)?)(?:\s+([A-Za-z]{3}))?\s*$/);
  if (saleAmount && amountMicros !== null && (!saleAmount[2] || saleAmount[2].toUpperCase() === currency) &&
    Number(priceToAmountMicros(saleAmount[1])) < Number(amountMicros)) {
    attributes.salePrice = { amountMicros: priceToAmountMicros(saleAmount[1]), currencyCode: currency };
  }
  const extraImages = Array.isArray(cf.additional_image_link) ? cf.additional_image_link : String(cf.additional_image_link || '').split(',');
  const additionalImageLinks = extraImages.map(url => String(url).trim()).filter(Boolean).slice(0, 10);
  if (additionalImageLinks.length) attributes.additionalImageLinks = additionalImageLinks;
  for (const [input, output] of Object.entries({
    item_group_id: 'itemGroupId', color: 'color', size: 'size', product_type: 'productTypes',
    custom_label_0: 'customLabel0', custom_label_1: 'customLabel1', custom_label_2: 'customLabel2',
    custom_label_3: 'customLabel3', custom_label_4: 'customLabel4',
  })) {
    const value = String(cf[input] ?? '').trim();
    if (value) attributes[output] = output === 'productTypes' ? [value] : value;
  }
  const gender = { male: 'male', homme: 'male', female: 'female', femme: 'female', unisex: 'unisex', unisexe: 'unisex' };
  const age = { newborn: 'newborn', infant: 'infant', bébé: 'infant', bébés: 'infant', toddler: 'toddler', kids: 'kids', enfant: 'kids', adult: 'adult', adulte: 'adult' };
  const genderValue = gender[String(cf.gender ?? '').trim().toLowerCase()];
  const ageValue = age[String(cf.age_group ?? '').trim().toLowerCase()];
  if (genderValue) attributes.gender = genderValue.toUpperCase();
  if (ageValue) attributes.ageGroup = ageValue.toUpperCase();
  const gtin = item.gtin || cf.gtin || '';
  if (gtin) attributes.gtins = [String(gtin)];
  const mpn = item.mpn || cf.mpn || item.sku || '';
  if (mpn) attributes.mpn = String(mpn);

  return {
    offerId: resolveGmcOfferId(item),
    contentLanguage,
    feedLabel,
    productAttributes: attributes,
  };
}

/** Pool d'exécution à concurrence bornée (remplace le custombatch supprimé). */
async function runWithConcurrency(items, worker, concurrency) {
  let cursor = 0;
  const size = Math.max(1, Math.min(concurrency, items.length));
  const runners = Array.from({ length: size }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      await worker(items[i], i);
    }
  });
  await Promise.all(runners);
}

/**
 * Factory DI : assemble les fonctions GMC qui dépendent d'état/closures du serveur.
 * Contrat de sortie inchangé vs l'implémentation v2.1 (mêmes clés de retour).
 */
function createGmcPush(deps) {
  const {
    getPrisma,
    fetch,
    crypto,
    getActivePlatformConnectionForPush,
    refreshGMCToken,
    filterItemsForDestinationActivation,
    getOptimizedContentForPlatform,
    translateItemsForDestination,
    findUserById,
    sendExportCompleteEmail,
    buildDestinationPushLabel,
    createPushError,
    resolveDefaultDestination = async () => null,
    publicationStore = createPublicationStore,
  } = deps;

  /**
   * Enrichit chaque option Merchant Center avec son nom lisible via accounts.get
   * (Merchant API). accounts.list renvoie déjà `accountName` la plupart du temps ;
   * ceci ne comble que les noms manquants. Best-effort.
   */
  async function enrichGmcMerchantNames(options, accessToken) {
    if (!Array.isArray(options) || options.length === 0 || !accessToken) return options;
    await Promise.all(
      options.map(async (opt) => {
        if (!opt || opt.merchantName || !opt.merchantId) return;
        try {
          const res = await fetch(
            `${MERCHANT_API_BASE}/accounts/${ACCOUNTS_API_VERSION}/accounts/${encodeURIComponent(opt.merchantId)}`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
          if (!res.ok) return;
          const data = await res.json();
          const name = String(data?.accountName || data?.displayName || '').trim();
          if (name) {
            opt.merchantName = name;
            opt.label = `${name} (${opt.merchantId})`;
          }
        } catch {
          // best-effort : on garde le fallback "Merchant Center {ID}"
        }
      })
    );
    return options;
  }

  async function resolveApiDataSource(merchantId, publishFetch, { contentLanguage, feedLabel, displayName }) {
    const base = `${MERCHANT_API_BASE}/datasources/${DATASOURCES_API_VERSION}/accounts/${encodeURIComponent(merchantId)}/dataSources`;
    const matchingSources = [];
    const tokens = new Set();
    let pageToken;
    do {
      const params = new URLSearchParams({ pageSize: '100' });
      if (pageToken) params.set('pageToken', pageToken);
      const response = await publishFetch(`${base}?${params}`);
      const page = await response.json();
      matchingSources.push(...(page.dataSources || []).filter(source =>
        source.displayName === displayName && source.input === 'API' &&
        source.primaryProductDataSource?.feedLabel === feedLabel &&
        source.primaryProductDataSource?.contentLanguage === contentLanguage));
      pageToken = page.nextPageToken;
      if (pageToken && tokens.has(pageToken)) throw createPushError('Pagination des sources Google incohérente.', 502);
      if (pageToken) tokens.add(pageToken);
    } while (pageToken);
    if (matchingSources.length > 1) throw createPushError('Plusieurs sources Google portent le même nom FeedPlug.', 409);
    if (matchingSources.length === 1) return matchingSources[0].name;
    const response = await publishFetch(base, {
      method: 'POST',
      body: JSON.stringify({
        displayName,
        primaryProductDataSource: {
          contentLanguage,
          feedLabel,
          ...(/^[A-Z]{2}$/.test(feedLabel) ? { countries: [feedLabel] } : {}),
        },
      }),
    });
    return (await response.json()).name;
  }

  async function executeGmcPush({ accountId, userId, feedId, destinationContext = null }) {
    const prisma = getPrisma();
    await requireDistributionAccess(prisma, accountId);
    async function assertFeedAccess() {
      const [feed] = await prisma.$queryRawUnsafe('SELECT id FROM "Feed" WHERE id = $1 AND accountid = $2', feedId, accountId);
      if (feed?.id !== feedId) throw createPushError('Flux Google introuvable pour ce compte.', 404);
    }
    await assertFeedAccess();
    const conn = await getActivePlatformConnectionForPush(accountId, 'gmc');
    if (!conn) {
      throw createPushError('Google Merchant Center non connecté. Connectez votre compte d\'abord.', 400);
    }
    if (!conn.merchantid) {
      throw createPushError('Aucun Merchant Center ID trouvé. Reconnectez votre compte.', 400);
    }
    destinationContext ??= await resolveDefaultDestination(accountId);

    let accessToken = conn.accesstoken;
    if (conn.tokenexpiry && new Date(conn.tokenexpiry) < new Date()) {
      try {
        accessToken = await refreshGMCToken(conn);
      } catch (refreshErr) {
        throw createPushError('Token expiré et impossible de rafraîchir. Reconnectez Google Merchant Center.', 401, { reconnect: true });
      }
    }

    const merchantId = conn.merchantid;
    const targetCountry = String(destinationContext?.countryCode || destinationContext?.marketCode || 'FR').trim().toUpperCase();
    const feedLabel = targetCountry;
    const contentLanguage = String(destinationContext?.languageCode || 'fr').toLowerCase();
    const destinationId = destinationContext?.id || null;
    const scope = { accountId, feedId, destinationId, merchantId, contentLanguage, feedLabel };
    Object.assign(scope, publicationKeys(scope));
    const publications = publicationStore(prisma, scope);
    const owner = await publications.lock(scope.lease);
    if (!owner) {
      throw createPushError('Une synchronisation Google est déjà en cours pour ce marché.', 409, { code: 'GMC_PUSH_BUSY' });
    }

    let succeeded = 0;
    let failed = 0;
    let removed = 0;
    let legacyUpdated = 0;
    let reconciliationPending = 0;
    const errors = [];
    let authError = false;
    const deadline = performance.now() + PUBLICATION_TIMEOUT_MS;
    const publicationSignal = AbortSignal.timeout(PUBLICATION_TIMEOUT_MS);
    const productsBase = `${MERCHANT_API_BASE}/products/${PRODUCTS_API_VERSION}/accounts/${encodeURIComponent(merchantId)}`;
    const sourcePrefix = `accounts/${merchantId}/dataSources/`;
    const validSource = (source) => typeof source === 'string' && source.startsWith(sourcePrefix)
      && /^\d+$/.test(source.slice(sourcePrefix.length));

    async function publishFetch(url, options = {}, allowMissing = false) {
      if (authError || performance.now() >= deadline) throw new Error('Publication Google interrompue.');
      const response = await fetch(url, {
        ...options,
        headers: { Authorization: `Bearer ${accessToken}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
        redirect: 'error',
        signal: AbortSignal.any([publicationSignal, AbortSignal.timeout(15000)]),
      });
      if (response.status === 401) authError = true;
      if (response.ok || (allowMissing && response.status === 404)) return response;
      const detail = await response.text().catch(() => '');
      throw Object.assign(new Error(detail.slice(0, 200) || `Google Merchant Center (HTTP ${response.status})`), {
        providerStatus: response.status,
      });
    }

    async function getRemoteProduct(offerId) {
      const response = await publishFetch(`${productsBase}/products/${productPath(contentLanguage, feedLabel, offerId)}`, {}, true);
      return response.status === 404 ? null : response.json();
    }

    // Un ancien envoi ne prouve pas qui possède une offre individuelle. On peut
    // mettre à jour cette offre à sa source actuelle, sans l'inscrire au retrait.
    let hasExportHistory;
    const legacySources = new Map();
    async function updateLegacyOffer(remoteSource, input) {
      if (!validSource(remoteSource) || await publications.hasPublication(input.offerId)) return false;
      hasExportHistory ??= prisma.$queryRawUnsafe(`
        SELECT EXISTS (SELECT 1 FROM "ExportLog"
          WHERE accountid = $1 AND feedid = $2 AND platform = 'gmc' AND succeeded > 0) AS published
      `, accountId, feedId).then(([row]) => row?.published === true);
      if (!await hasExportHistory) return false;
      if (!legacySources.has(remoteSource)) {
        legacySources.set(remoteSource, (async () => {
          if (await publications.isManagedSource(remoteSource)) return false;
          const response = await publishFetch(`${MERCHANT_API_BASE}/datasources/${DATASOURCES_API_VERSION}/${remoteSource}`, {}, true);
          if (response.status === 404) return false;
          const source = await response.json();
          return source.name === remoteSource && source.input === 'API' && !!source.primaryProductDataSource;
        })());
      }
      if (!await legacySources.get(remoteSource)) return false;
      const resource = productPath(contentLanguage, feedLabel, input.offerId);
      const name = `accounts/${merchantId}/productInputs/${resource}`;
      await publishFetch(`${productsBase}/productInputs/${resource}?dataSource=${encodeURIComponent(remoteSource)}`, {
        method: 'PATCH', body: JSON.stringify({ name, productAttributes: input.productAttributes, customAttributes: input.customAttributes }),
      });
      legacyUpdated++;
      return true;
    }

    function addFailure(productId, error) {
      failed++;
      if (errors.length < 10) errors.push({ productId, error: String(error?.message || error).slice(0, 200) });
    }

    let items;
    let ruleExecution;
    try {
      const legacyGoogleFilter = destinationContext
        ? ''
        : `AND (customfields->'_channelOverrides'->>'google' IS NULL OR customfields->'_channelOverrides'->>'google' != 'false')`;
      items = await prisma.$queryRawUnsafe(
        `
          SELECT id, feedid AS "feedId", originid AS "originId", url, title,
                 descriptionhtml AS "descriptionHtml", descriptiontext AS "descriptionText", imageurl AS "imageUrl",
                 brand, sku, price, currency, inventory, customfields, gtin, mpn, condition
          FROM "FeedItem"
          WHERE feedid = $1::text
            AND EXISTS (SELECT 1 FROM "Feed" WHERE id = $1::text AND accountid = $2::text)
            AND sourceactive = true
            ${legacyGoogleFilter}
        `,
        feedId, accountId
      );
      const itemsBeforeDestFilter = items.length;
      items = await filterItemsForDestinationActivation(items, destinationContext);

      // Le push direct consomme le même pipeline bloquant que l'export CSV.
      // Si une règle ne peut pas être préparée, aucun appel Merchant API ne part.
      try {
        const prepared = await prepareItemsForOutput({
          prisma,
          accountId,
          feedId,
          channelId: 'gmc',
          destinationId: destinationContext?.id || null,
          items,
        });
        items = prepared.items;
        ruleExecution = prepared.summary;
      } catch (rulesError) {
        console.error('Push GMC interrompu avant diffusion :', rulesError.cause?.message || rulesError.message);
        throw createPushError(rulesError.message, 503, { code: rulesError.code || 'RULE_OUTPUT_PIPELINE_FAILED' });
      }
      console.log(`[gmc-push] account=${accountId} feed=${feedId} merchantId=${conn.merchantid} itemsAfterSqlFilter=${itemsBeforeDestFilter} itemsAfterRules=${items.length} activeRules=${ruleExecution.activeRules} transformations=${ruleExecution.transformations} excluded=${ruleExecution.excluded} destinationContext=${destinationContext ? destinationContext.slug || destinationContext.id : 'default'}`);

      // Traduction par marché — best-effort.
      // `translationApplied` conditionne la résolution du contenu optimisé plus
      // bas : quand la destination est traduite, l'override PAR PLATEFORME
      // (rédigé en langue source) ne doit pas écraser la traduction.
      let translationApplied = false;
      try {
        const { items: translated, stats } = await translateItemsForDestination(prisma, items, destinationContext, { prisma, accountId });
        items = translated;
        translationApplied = Boolean(stats && !stats.skipped && ((stats.translated || 0) + (stats.cached || 0) > 0));
        if (stats.quotaExceeded) {
          console.warn('[market-translation] gmc push : plafond IA texte atteint → contenu source (pas de traduction)');
        } else if (!stats.skipped) {
          console.log(`[market-translation] gmc push → ${destinationContext?.localeCode || stats.targetLanguage} : translated=${stats.translated} cached=${stats.cached} failed=${stats.failed}`);
        }
      } catch (translationErr) {
        console.warn('⚠️ Traduction marché ignorée (gmc push):', translationErr?.message);
      }

      const inputs = new Map();
      for (const item of items) {
        const input = buildProductInput(item, {
          contentLanguage, feedLabel, destinationId,
          currencyCode: destinationContext?.currencyCode || null,
          translationApplied, getOptimizedContentForPlatform,
        });
        if (inputs.has(input.offerId)) {
          throw createPushError('Plusieurs produits utilisent le même identifiant d’offre Google. Corrigez les références avant la diffusion.', 409);
        }
        inputs.set(input.offerId, { itemId: item.id, input });
      }

      let dataSource = await publications.source();
      if (!dataSource && inputs.size > 0) {
        dataSource = await resolveApiDataSource(merchantId, publishFetch, scope);
        if (!validSource(dataSource)) {
          throw createPushError('Identifiant de source Merchant Center invalide.', 502);
        }
        await publications.saveSource(dataSource);
      }

      if (dataSource) {
        if (!validSource(dataSource)) throw createPushError('Identifiant de source Merchant Center invalide.', 502);
        const tracked = new Map((await publications.offers()).map(offer => [offer.offerid, offer]));
        const dataSourceQuery = `dataSource=${encodeURIComponent(dataSource)}`;
        await runWithConcurrency([...inputs.values()], async ({ itemId, input }) => {
          if (authError) return;
          let reservedForThisInsert = false;
          try {
            const previous = tracked.get(input.offerId);
            // Merchant API can move a product whose ID already belongs to
            // another source. Never move or adopt an untracked live product.
            const remote = await getRemoteProduct(input.offerId);
            if (remote && (!previous || remote.dataSource !== dataSource)) {
              if (!previous && remote.dataSource !== dataSource && await updateLegacyOffer(remote.dataSource, input)) {
                succeeded++;
                return;
              }
              throw new Error('Identifiant déjà utilisé par une autre source Google. Vérifiez son attribution avant de publier.');
            }
            if (!previous) {
              reservedForThisInsert = await publications.reserve(input.offerId);
              if (!reservedForThisInsert) {
                throw new Error('Identifiant déjà réservé par un autre flux ou une autre destination FeedPlug.');
              }
            }
            await publishFetch(`${productsBase}/productInputs:insert?${dataSourceQuery}`, {
              method: 'POST', body: JSON.stringify(input),
            });
            await publications.confirm(input.offerId);
            succeeded++;
          } catch (error) {
            if (reservedForThisInsert && DEFINITIVE_INSERT_REJECTIONS.has(error.providerStatus)) {
              await publications.forget(input.offerId).catch(releaseError =>
                console.warn('Libération de l’attribution Google différée:', releaseError?.message));
            }
            addFailure(itemId, error);
          }
        }, INSERT_CONCURRENCY);

        // Keep the previous catalogue if a partial or inconclusive publish
        // might hide a source error. A complete empty catalogue is reconciled.
        if (!failed && !authError) {
          const stale = [...tracked.values()].filter(offer => !inputs.has(offer.offerid));
          if (stale.length) await assertFeedAccess();
          await runWithConcurrency(stale, async (offer) => {
            if (authError) return;
            try {
              const remote = await getRemoteProduct(offer.offerid);
              if (remote && remote.dataSource !== dataSource) {
                await publications.forget(offer.offerid);
                return;
              }
              if (!offer.confirmed && !remote) {
                reconciliationPending++;
                return;
              }
              const resource = productPath(contentLanguage, feedLabel, offer.offerid);
              const response = await publishFetch(`${productsBase}/productInputs/${resource}?${dataSourceQuery}`, { method: 'DELETE' }, true);
              await publications.forget(offer.offerid);
              if (response.status !== 404) removed++;
            } catch (error) {
              addFailure(offer.offerid, error);
            }
          }, INSERT_CONCURRENCY);
        }
      }
    } catch (error) {
      if (!authError) throw error;
    } finally {
      await publications.release(scope.lease, owner).catch(error => console.warn('Libération du verrou Google différée:', error?.message));
    }

    if (authError) {
      await prisma.$executeRawUnsafe(`UPDATE "PlatformConnection" SET status = 'expired', updatedat = NOW() WHERE id = $1::text`, conn.id);
      throw createPushError('Token GMC expiré. Reconnectez votre compte.', 401, { reconnect: true });
    }

    const isMcaError = failed > 0 && succeeded === 0 && errors.some(e =>
      typeof e.error === 'string' && e.error.includes('products manager access')
    );

    const logId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `
        INSERT INTO "ExportLog" (id, accountid, feedid, platform, status, totalproducts, succeeded, failed, errormessage, createdat)
        VALUES ($1::text, $2::text, $3::text, 'gmc', $4::text, $5::int, $6::int, $7::int, $8::text, NOW())
      `,
      logId,
      accountId,
      feedId,
      failed > 0 || reconciliationPending > 0 ? 'partial' : 'success',
      items.length,
      succeeded,
      failed,
      errors.length > 0 ? JSON.stringify(errors.slice(0, 10)) : null
    );

    try {
      const user = await findUserById(userId);
      if (user?.email) {
        sendExportCompleteEmail(user.email, `Feed ${feedId.substring(0, 8)}`, { succeeded, failed, total: items.length })
          .catch(e => console.warn('Email export non envoyé:', e.message));
      }
    } catch {}

    const destinationLabel = buildDestinationPushLabel(destinationContext);
    return {
      message: isMcaError
        ? `Compte MCA détecté : le compte Merchant Center sélectionné est un agrégateur. Reconnectez en choisissant un sous-compte enfant.`
        : `Push ${destinationLabel || 'Google Merchant Center'} terminé : ${succeeded} produits envoyés, ${removed} retirés, ${failed} erreurs, ${reconciliationPending} à revérifier. ${ruleExecution.activeRules} règle(s) active(s), ${ruleExecution.transformations} transformation(s), ${ruleExecution.excluded} exclusion(s).`,
      total: items.length,
      succeeded,
      failed,
      removed,
      legacyUpdated,
      reconciliationPending,
      mcaError: isMcaError || undefined,
      errors: errors.slice(0, 10),
      logId,
      destinationId: destinationContext?.id || null,
      destinationSlug: destinationContext?.slug || null,
      targetCountry,
      contentLanguage,
      ruleExecution,
    };
  }

  return { enrichGmcMerchantNames, executeGmcPush };
}

module.exports = {
  MERCHANT_API_BASE,
  PRODUCTS_API_VERSION,
  ACCOUNTS_API_VERSION,
  DATASOURCES_API_VERSION,
  DEFAULT_GMC_CATEGORY,
  normalizeAvailabilityForGMC,
  normalizeConditionForGMC,
  toMerchantAvailability,
  toMerchantCondition,
  priceToAmountMicros,
  parseGmcMerchantOptions,
  resolveGmcOfferId,
  buildProductInput,
  createGmcPush,
};
