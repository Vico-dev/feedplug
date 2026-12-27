const { requireDistributionAccess } = require('../billing/distribution-access');
/**
 * Génération d'export de flux — logique partagée entre :
 *  - la route authentifiée GET /api/v1/ingestion/feeds/:id/export (routes/ingestion.js)
 *  - la route publique GET /public/feed/:token/:platform.:ext (routes/public-feeds.js)
 *
 * Extraction de la route export historique (routes/ingestion.js) : corps porté
 * À L'IDENTIQUE, seule la plomberie change (req/res → paramètres/valeur de
 * retour, erreurs HTTP → ExportError avec status). Les normalizers restent
 * définis dans server-minimal.js (scope de run()) et sont injectés via `deps`
 * — ils ne sont PAS exportés par server-minimal (module.exports y est la
 * fonction d'attachement Express).
 *
 * NB chemins require : les require paresseux copiés depuis server-minimal vers
 * routes/ingestion.js ('./rules/engine', './optimization/market-translation',
 * './lib/local-inventory') ne se résolvaient plus depuis routes/ (MODULE_NOT_FOUND
 * avalé par les try/catch → règles et traduction silencieusement ignorées à
 * l'export, LIA en 500). Ils sont corrigés ici ('../../...') : les règles
 * Optimiser et la traduction par marché s'appliquent à nouveau aux exports,
 * comme prévu à l'origine.
 */

const SUPPORTED_PLATFORMS = [
  'gmc', 'lia', 'meta', 'amazon', 'cdiscount', 'rakuten', 'chatgpt', 'bing',
  'pinterest', 'tiktok', 'snapchat', 'yandex', 'baidu', 'perplexity', 'gemini',
];

// Plateformes dont l'export peut être servi en JSON (en plus du CSV).
const JSON_PLATFORMS = ['chatgpt'];
const { prepareItemsForOutput } = require('../../rules/output-pipeline');

/** Erreur métier d'export, portant le status HTTP à renvoyer (4xx). */
class ExportError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ExportError';
    this.status = status;
  }
}

function parseMoneyAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const match = String(value ?? '').replace(/[\u00a0\u202f]/g, ' ').match(/-?\d+(?:[.,]\d+)?/);
  if (!match) return null;
  const amount = Number(match[0].replace(',', '.'));
  return Number.isFinite(amount) ? amount : null;
}

function normalizeGmcGender(value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (['unisex', 'unisexe'].includes(normalized)) return 'unisex';
  if (['male', 'homme', 'masculin'].includes(normalized)) return 'male';
  if (['female', 'femme', 'féminin', 'feminin'].includes(normalized)) return 'female';
  return '';
}

function normalizeGmcAgeGroup(value) {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const aliases = {
    adulte: 'adult', adult: 'adult',
    'nouveau ne': 'newborn', newborn: 'newborn',
    bebe: 'infant', bebes: 'infant', nourrisson: 'infant', nourrissons: 'infant', infant: 'infant',
    'tout petit': 'toddler', 'tout petits': 'toddler', toddler: 'toddler',
    enfant: 'kids', enfants: 'kids', kids: 'kids',
  };
  return aliases[normalized] || '';
}

function normalizeGmcAdult(value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (['yes', 'true', '1', 'oui'].includes(normalized)) return 'yes';
  return 'no';
}

function normalizeGmcShipping(value, currencyCode) {
  const raw = String(value ?? '').trim();
  const localized = raw.match(/^(\d+(?:[.,]\d{1,2})?)\s*([A-Z]{3}):([A-Z]{2})$/i);
  if (!localized) return raw;
  const amount = parseMoneyAmount(localized[1]);
  if (amount == null) return raw;
  const currency = (localized[2] || currencyCode || 'EUR').toUpperCase();
  const country = localized[3].toUpperCase();
  return `${country}:::${amount.toFixed(2)} ${currency}`;
}

/**
 * Construit l'export d'un flux pour une plateforme donnée.
 *
 * @param {object} options
 * @param {object} options.prisma            Client Prisma prêt.
 * @param {{id: string, accountId: string}} options.feed  Flux cible + compte propriétaire
 *   (utilisé pour les règles Optimiser, tests A/B, LIA et quotas de traduction).
 * @param {string} options.platform          Clé plateforme (∈ SUPPORTED_PLATFORMS).
 * @param {string} options.format            'csv' | 'json' (json : chatgpt uniquement).
 * @param {string} [options.channel]         Canal Amazon (amazon_fr, ...) — requis si platform=amazon.
 * @param {number} [options.limit]           Nombre max d'items (borné à 50 000).
 * @param {string} [options.storeCode]       Filtre magasin pour LIA.
 * @param {object|null} [options.destinationContext] Contexte Destination (route authentifiée uniquement).
 * @param {object} options.deps              Normalizers + helpers injectés depuis server-minimal.
 * @returns {Promise<{filename: string, contentType: string, body: string}>}
 * @throws {ExportError} erreurs de validation (400).
 */
async function buildFeedExport({
  prisma,
  feed,
  platform,
  format,
  channel = '',
  limit = 10000,
  storeCode = '',
  destinationContext = null,
  deps,
}) {
  const {
    AMAZON_CHANNEL_CONFIG,
    escapeCsvCell,
    filterItemsForDestinationActivation,
    getOptimizedContentForPlatform,
    normalizeAvailabilityForGMC,
    normalizeConditionForGMC,
    normalizeForAmazon,
    normalizeForBaidu,
    normalizeForBing,
    normalizeForCdiscount,
    normalizeForChatGPT,
    normalizeForGemini,
    normalizeForMeta,
    normalizeForPerplexity,
    normalizeForPinterest,
    normalizeForRakuten,
    normalizeForSnapchat,
    normalizeForTikTok,
    normalizeForYandex,
  } = deps;

  const id = feed.id;
  const accountId = feed.accountId;
  await requireDistributionAccess(prisma, accountId);
  const boundedLimit = Math.min(parseInt(limit, 10) || 10000, 50000);

  if (!SUPPORTED_PLATFORMS.includes(platform)) {
    throw new ExportError(400, 'Plateforme non supportée. Utilisez platform=gmc|lia|meta|amazon|cdiscount|rakuten|chatgpt|bing|pinterest|tiktok|snapchat|yandex|baidu|perplexity|gemini.');
  }
  if (!JSON_PLATFORMS.includes(platform) && format !== 'csv') {
    throw new ExportError(400, 'Format non supporté pour cette plateforme. Utilisez format=csv.');
  }
  if (JSON_PLATFORMS.includes(platform) && format !== 'csv' && format !== 'json') {
    throw new ExportError(400, 'Format non supporté. Utilisez format=json ou format=csv pour ChatGPT.');
  }
  if (platform === 'amazon' && !AMAZON_CHANNEL_CONFIG[channel]) {
    throw new ExportError(400, 'Canal Amazon requis. Utilisez channel=amazon_fr|amazon_uk|amazon_de|amazon_it|amazon_es');
  }

  // Exclure les produits dont le canal est désactivé (_channelOverrides)
  const overrideKeyMap = { gmc: 'google', lia: 'google', meta: 'meta', amazon: 'amazon', chatgpt: 'chatgpt', bing: 'bing', pinterest: 'pinterest', tiktok: 'tiktok', snapchat: 'snapchat', yandex: 'yandex', baidu: 'baidu', perplexity: 'perplexity', gemini: 'gemini' };
  const overrideKey = overrideKeyMap[platform] || null;
  const excludeOverrides = overrideKey && !destinationContext
    ? `AND (customfields->'_channelOverrides'->>'${overrideKey}' IS NULL OR customfields->'_channelOverrides'->>'${overrideKey}' != 'false')`
    : '';
  let items = await prisma.$queryRawUnsafe(`
    SELECT id, feedid AS "feedId", originid AS "originId", url, title,
           descriptionhtml AS "descriptionHtml", descriptiontext AS "descriptionText", imageurl AS "imageUrl",
           brand, sku, price, currency, inventory, publishedat AS "publishedAt", updatedat AS "updatedAt",
           contenthash AS "contentHash", createdat AS "createdAt",
           gtin, mpn, condition, customfields
    FROM "FeedItem"
    WHERE feedid = $1::text AND sourceactive = true ${excludeOverrides}
    ORDER BY createdat DESC
    LIMIT $2::int
  `, id, boundedLimit);
  items = await filterItemsForDestinationActivation(items, destinationContext);

  // Préparer exactement le même catalogue que le push direct. Une erreur de
  // règles bloque l'export : servir le brut ferait croire à tort au marchand
  // que ses transformations ont été prises en compte.
  const channelKey = platform === 'gmc' ? 'gmc' : (platform === 'amazon' ? (channel || 'amazon') : (platform === 'chatgpt' ? 'chatgpt' : platform));
  let ruleExecution;
  try {
    const prepared = await prepareItemsForOutput({
      prisma,
      accountId,
      feedId: id,
      channelId: channelKey,
      destinationId: destinationContext?.id || null,
      items,
    });
    items = prepared.items;
    ruleExecution = prepared.summary;
    console.log(`[export-rules] account=${accountId} feed=${id} channel=${channelKey} rules=${ruleExecution.activeRules} transformations=${ruleExecution.transformations} excluded=${ruleExecution.excluded} output=${ruleExecution.outputProducts}`);
  } catch (rulesErr) {
    console.error('Export interrompu avant diffusion :', rulesErr.cause?.message || rulesErr.message);
    throw new ExportError(503, rulesErr.message);
  }

  // Tests A/B (titres, descriptions, images) : si un test RUNNING existe, overlay control = original, variant = variantValue
  let abTitleMap = new Map();
  let abDescriptionMap = new Map();
  let abImageMap = new Map();
  try {
    const platformNorm = (platform === 'gmc' ? 'GMC' : platform === 'amazon' ? 'AMAZON' : platform === 'chatgpt' ? 'CHATGPT' : (platform || 'GMC').toUpperCase());
    const itemIds = items.map(i => i.id);
    for (const field of ['title', 'description', 'image']) {
      const tests = await prisma.aBTest.findMany({
        where: {
          accountId,
          status: 'RUNNING',
          fieldUnderTest: field,
          platform: platformNorm,
          OR: [{ feedId: id }, { feedId: null }]
        }
      });
      const test = tests.length > 0 ? (tests.find(t => t.feedId === id) || tests.find(t => !t.feedId)) : null;
      if (!test) continue;
      const assignments = await prisma.aBTestAssignment.findMany({
        where: { testId: test.id, itemId: { in: itemIds } }
      });
      for (const a of assignments) {
        const it = items.find(i => i.id === a.itemId);
        if (field === 'title') {
          const original = (it && it.title) ? String(it.title) : '';
          abTitleMap.set(a.itemId, a.arm === 'CONTROL' ? original : (a.variantValue || original));
        } else if (field === 'description') {
          const original = (it && (it.descriptionText || it.descriptiontext)) ? String(it.descriptionText || it.descriptiontext) : '';
          abDescriptionMap.set(a.itemId, a.arm === 'CONTROL' ? original : (a.variantValue || original));
        } else if (field === 'image') {
          const original = (it && (it.imageUrl || it.imageurl)) ? String(it.imageUrl || it.imageurl) : '';
          abImageMap.set(a.itemId, a.arm === 'CONTROL' ? original : (a.variantValue || original));
        }
      }
    }
  } catch (e) {
    console.warn('AB test export:', e.message);
  }

  // ─── Traduction par marché (v2) ────────────────────────────────────
  // Si l'export cible une Destination liée à un marché dont la locale
  // n'est pas la langue source du catalogue, on traduit les `title` et
  // `descriptionText` à la volée via Gemini. Le cache AICache (déjà
  // persistant) fait que la 2e exécution est gratuite. Best-effort : un
  // item qui échoue garde sa version source plutôt que de planter l'export.
  try {
    const { translateItemsForDestination } = require('../../optimization/market-translation');
    const { items: translatedItems, stats } = await translateItemsForDestination(
      prisma,
      items,
      destinationContext,
      { prisma, accountId },
    );
    items = translatedItems;
    if (stats.quotaExceeded) {
      console.warn(`[market-translation] export ${platform} : plafond IA texte atteint → contenu source (pas de traduction)`);
    } else if (!stats.skipped) {
      console.log(`[market-translation] export ${platform} → ${destinationContext?.localeCode || stats.targetLanguage} : translated=${stats.translated} cached=${stats.cached} failed=${stats.failed}`);
    }
  } catch (translationErr) {
    console.warn('⚠️ Traduction marché ignorée:', translationErr?.message);
  }

  let headers;
  let rows;
  let filename;

  if (platform === 'gmc') {
    // Colonnes et normalisation GMC : quel que soit le flux source (Shopify, CSV, etc.)
    headers = [
      'id', 'title', 'description', 'link', 'image_link', 'additional_image_link',
      'availability', 'price', 'sale_price', 'brand', 'gtin', 'mpn', 'condition',
      'google_product_category', 'product_type', 'item_group_id',
      'color', 'size', 'gender', 'age_group', 'adult',
      'product_highlight', 'shipping', 'identifier_exists',
      'custom_label_0', 'custom_label_1', 'custom_label_2', 'custom_label_3', 'custom_label_4'
    ];
    const DEFAULT_GOOGLE_PRODUCT_CATEGORY = '';
    const DEFAULT_PRODUCT_TYPE = 'Products';

    rows = items.map(item => {
      const cf = item.customfields && typeof item.customfields === 'object' ? item.customfields : {};
      const titleForExport = abTitleMap.get(item.id) ?? getOptimizedContentForPlatform(item, 'gmc', { destinationId: destinationContext?.id || null }).title;
      const optTitle = titleForExport;
      const { description: optDesc, highlights: optHighlights = [] } = getOptimizedContentForPlatform(item, 'gmc', { destinationId: destinationContext?.id || null });
      let desc = (typeof optDesc === 'string' ? optDesc.replace(/<[^>]*>/g, '').trim() : '') || '';
      if (abDescriptionMap.has(item.id)) desc = String(abDescriptionMap.get(item.id)).replace(/<[^>]*>/g, '').trim().substring(0, 5000);
      const inv = item.inventory;
      const availability = normalizeAvailabilityForGMC(cf.availability || cf.inventory, inv);
      const currencyCode = item.currency || cf.currency || destinationContext?.currencyCode || 'EUR';
      const priceAmount = parseMoneyAmount(item.price);
      const salePriceAmount = parseMoneyAmount(cf.sale_price);
      const priceStr = priceAmount != null ? `${priceAmount.toFixed(2)} ${currencyCode}` : '';
      const salePriceStr = salePriceAmount != null ? `${salePriceAmount.toFixed(2)} ${currencyCode}` : '';
      const gtin = item.gtin || cf.gtin || cf.GTIN || '';
      const mpn = item.mpn || cf.mpn || cf.MPN || item.sku || '';
      const condition = normalizeConditionForGMC(item.condition || cf.condition);
      const identifierExists = (gtin || mpn) ? 'yes' : 'no';
      const shipping = normalizeGmcShipping(cf.shipping || cf.shipping_cost || '', currencyCode);
      const googleProductCategory = (cf.google_product_category && String(cf.google_product_category).trim()) || DEFAULT_GOOGLE_PRODUCT_CATEGORY;
      const productType = (cf.product_type && String(cf.product_type).trim()) || DEFAULT_PRODUCT_TYPE;
      const itemGroupId = cf.item_group_id || '';
      const color = cf.color || '';
      const size = cf.size || '';
      const gender = normalizeGmcGender(cf.gender);
      const ageGroup = normalizeGmcAgeGroup(cf.age_group);
      const adult = normalizeGmcAdult(cf.adult);
      const productHighlights = Array.isArray(optHighlights)
        ? optHighlights
          .map((entry) => String(entry || '').replace(/<[^>]*>/g, '').trim().substring(0, 150))
          .filter(Boolean)
          .slice(0, 10)
          .join(' | ')
        : '';
      let imageLink = (item.imageurl ?? item.imageUrl) || cf.image_link || cf.imageUrl || '';
      if (abImageMap.has(item.id)) imageLink = String(abImageMap.get(item.id));
      const additionalImageLink = cf.additional_image_link || '';
      const linkUrl = item.url || cf.link || '';
      const productId = ((item.originid ?? item.originId) || item.id).toString().substring(0, 50);
      return [
        productId,
        (optTitle || item.title || '').substring(0, 150),
        desc.substring(0, 5000),
        linkUrl,
        imageLink,
        additionalImageLink,
        availability,
        priceStr,
        salePriceStr,
        (item.brand || cf.brand || ''),
        gtin,
        mpn,
        condition,
        googleProductCategory,
        productType,
        itemGroupId,
        color,
        size,
        gender,
        ageGroup,
        adult,
        productHighlights,
        shipping,
        identifierExists,
        ...Array.from({ length: 5 }, (_, index) => cf[`custom_label_${index}`] ?? '')
      ];
    });
    filename = `feed-gmc-${id}${destinationContext?.slug ? `-${destinationContext.slug}` : ''}.csv`;
  } else if (platform === 'lia') {
    // Google Local Inventory Ads : flux d'inventaire local, une ligne par
    // produit × magasin. Le flux produit principal reste l'export GMC ;
    // celui-ci ne porte que la dimension magasin (store_code, quantity, ...).
    const { buildLiaRows } = require('../../lib/local-inventory');
    const requestedStoreCode = String(storeCode || '').trim();
    const stores = await prisma.$queryRawUnsafe(`
      SELECT storecode FROM "StoreLocation"
      WHERE accountid = $1::text AND isactive = true
      ORDER BY storecode
    `, accountId);
    if (!stores || stores.length === 0) {
      throw new ExportError(400, 'Aucun magasin configuré. Créez vos magasins (Paramètres → Magasins LIA) avant d\'exporter le flux d\'inventaire local.');
    }
    if (requestedStoreCode && !stores.some(s => s.storecode === requestedStoreCode)) {
      throw new ExportError(400, `Magasin inconnu : ${requestedStoreCode}`);
    }
    const inventories = await prisma.$queryRawUnsafe(`
      SELECT storecode, offerid, quantity, availability, price, saleprice, pickupmethod, pickupsla
      FROM "LocalInventory"
      WHERE accountid = $1::text
    `, accountId);
    const lia = buildLiaRows({ items, stores, inventories, storeCode: requestedStoreCode || null });
    headers = lia.headers;
    rows = lia.rows;
    filename = `feed-lia-${id}${requestedStoreCode ? `-${requestedStoreCode.toLowerCase()}` : ''}.csv`;
  } else if (platform === 'meta') {
    // Meta (Facebook Commerce / Catalogue) : colonnes attendues par le format CSV Meta
    headers = ['id', 'title', 'description', 'link', 'image_link', 'availability', 'condition', 'price', 'brand', 'gtin', 'mpn'];
    rows = items.map(item => {
      const n = normalizeForMeta(item);
      if (abTitleMap.has(item.id)) n.title = String(abTitleMap.get(item.id)).substring(0, 150);
      if (abDescriptionMap.has(item.id)) n.description = String(abDescriptionMap.get(item.id)).replace(/<[^>]*>/g, '').trim().substring(0, 5000);
      if (abImageMap.has(item.id)) n.image_link = String(abImageMap.get(item.id));
      return [n.id, n.title, n.description, n.link, n.image_link, n.availability, n.condition, n.price, n.brand, n.gtin, n.mpn];
    });
    filename = `feed-meta-${id}.csv`;
  } else if (platform === 'amazon') {
    // Amazon : normalisation quel que soit le flux source (normalizeForAmazon)
    const channelConfig = AMAZON_CHANNEL_CONFIG[channel];
    headers = [
      'product_id', 'sku', 'item_name', 'brand', 'manufacturer', 'bullet_point', 'product_description',
      'standard_price', 'quantity', 'condition_type', 'main_image_url',
      'external_product_id', 'external_product_id_type', 'link'
    ];
    rows = items.map(item => {
      const n = normalizeForAmazon(item, channelConfig, { destinationId: destinationContext?.id || null });
      return [
        n.product_id,
        n.sku,
        n.item_name,
        n.brand,
        n.manufacturer,
        n.bullet_point,
        n.product_description,
        n.standard_price,
        n.quantity,
        n.condition_type,
        n.main_image_url,
        n.external_product_id,
        n.external_product_id_type,
        n.link
      ];
    });
    filename = `feed-amazon-${channel}-${id}${destinationContext?.slug ? `-${destinationContext.slug}` : ''}.csv`;
  } else if (platform === 'cdiscount') {
    headers = [
      'SellerProductId', 'ProductEan', 'Price', 'Stock', 'ProductCondition',
      'ProductName', 'ProductDescription', 'ImageUrl', 'ProductUrl', 'Brand'
    ];
    rows = items.map(item => {
      const n = normalizeForCdiscount(item);
      return [
        n.SellerProductId,
        n.ProductEan,
        n.Price,
        n.Stock,
        n.ProductCondition,
        n.ProductName,
        n.ProductDescription,
        n.ImageUrl,
        n.ProductUrl,
        n.Brand
      ];
    });
    filename = `feed-cdiscount-${id}.csv`;
  } else if (platform === 'rakuten') {
    headers = [
      'sku', 'code_barres', 'prix', 'quantite', 'qualite', 'commentaire_annonce', 'reconditionne', 'url_images'
    ];
    rows = items.map(item => {
      const n = normalizeForRakuten(item);
      return [
        n.sku,
        n.code_barres,
        n.prix,
        n.quantite,
        n.qualite,
        n.commentaire_annonce,
        n.reconditionne,
        n.url_images
      ];
    });
    filename = `feed-rakuten-${id}.csv`;
  } else if (platform === 'chatgpt') {
    // ChatGPT Product Feed Spec (OpenAI / Agentic Commerce Protocol) — JSON ou CSV
    const chatgptConfig = {};
    const chatgptRows = items.map(item => normalizeForChatGPT(item, chatgptConfig));
    const chatgptHeaders = ['item_id', 'title', 'description', 'url', 'brand', 'image_url', 'price', 'availability', 'group_id', 'listing_has_variations', 'is_eligible_search', 'is_eligible_checkout', 'seller_name', 'seller_url', 'return_policy', 'target_countries', 'store_country', 'condition', 'gtin', 'mpn'];
    if (format === 'json') {
      const jsonPayload = chatgptRows.length === 1 ? chatgptRows[0] : chatgptRows;
      return {
        filename: `feed-chatgpt-${id}.json`,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(jsonPayload, null, 2),
        ruleExecution,
      };
    }
    headers = chatgptHeaders;
    rows = chatgptRows.map(row => chatgptHeaders.map(h => {
      const v = row[h];
      return Array.isArray(v) ? (v.join(';') || '') : (v ?? '');
    }));
    filename = `feed-chatgpt-${id}.csv`;
  } else if (platform === 'bing') {
    headers = ['id', 'title', 'description', 'link', 'image_link', 'additional_image_link', 'availability', 'price', 'sale_price', 'brand', 'gtin', 'mpn', 'condition', 'google_product_category', 'product_type', 'item_group_id'];
    rows = items.map(item => {
      const n = normalizeForBing(item);
      if (abTitleMap.has(item.id)) n.title = String(abTitleMap.get(item.id)).substring(0, 150);
      if (abDescriptionMap.has(item.id)) n.description = String(abDescriptionMap.get(item.id)).replace(/<[^>]*>/g, '').trim().substring(0, 5000);
      if (abImageMap.has(item.id)) n.image_link = String(abImageMap.get(item.id));
      return [n.id, n.title, n.description, n.link, n.image_link, n.additional_image_link, n.availability, n.price, n.sale_price, n.brand, n.gtin, n.mpn, n.condition, n.google_product_category, n.product_type, n.item_group_id];
    });
    filename = `feed-bing-${id}.csv`;
  } else if (platform === 'pinterest') {
    headers = ['id', 'title', 'description', 'link', 'image_link', 'price', 'availability', 'item_group_id', 'product_type', 'additional_image_link'];
    rows = items.map(item => {
      const n = normalizeForPinterest(item);
      if (abTitleMap.has(item.id)) n.title = String(abTitleMap.get(item.id)).substring(0, 500);
      if (abDescriptionMap.has(item.id)) n.description = String(abDescriptionMap.get(item.id)).replace(/<[^>]*>/g, '').trim().substring(0, 10000);
      if (abImageMap.has(item.id)) n.image_link = String(abImageMap.get(item.id));
      return [n.id, n.title, n.description, n.link, n.image_link, n.price, n.availability, n.item_group_id, n.product_type, n.additional_image_link];
    });
    filename = `feed-pinterest-${id}.csv`;
  } else if (platform === 'tiktok') {
    headers = ['product_id', 'name', 'description', 'price', 'quantity', 'link', 'image_link', 'brand', 'gtin', 'availability'];
    rows = items.map(item => {
      const n = normalizeForTikTok(item);
      if (abTitleMap.has(item.id)) n.name = String(abTitleMap.get(item.id)).substring(0, 255);
      if (abDescriptionMap.has(item.id)) n.description = String(abDescriptionMap.get(item.id)).replace(/<[^>]*>/g, '').trim().substring(0, 5000);
      if (abImageMap.has(item.id)) n.image_link = String(abImageMap.get(item.id));
      return [n.product_id, n.name, n.description, n.price, n.quantity, n.link, n.image_link, n.brand, n.gtin, n.availability];
    });
    filename = `feed-tiktok-${id}.csv`;
  } else if (platform === 'snapchat') {
    headers = ['id', 'title', 'description', 'link', 'image_link', 'availability', 'condition', 'price', 'brand', 'gtin', 'mpn'];
    rows = items.map(item => {
      const n = normalizeForSnapchat(item);
      if (abTitleMap.has(item.id)) n.title = String(abTitleMap.get(item.id)).substring(0, 150);
      if (abDescriptionMap.has(item.id)) n.description = String(abDescriptionMap.get(item.id)).replace(/<[^>]*>/g, '').trim().substring(0, 5000);
      if (abImageMap.has(item.id)) n.image_link = String(abImageMap.get(item.id));
      return [n.id, n.title, n.description, n.link, n.image_link, n.availability, n.condition, n.price, n.brand, n.gtin, n.mpn];
    });
    filename = `feed-snapchat-${id}.csv`;
  } else if (platform === 'yandex') {
    headers = ['id', 'name', 'description', 'url', 'picture', 'price', 'currency', 'category', 'vendor', 'gtin'];
    rows = items.map(item => {
      const n = normalizeForYandex(item);
      if (abTitleMap.has(item.id)) n.name = String(abTitleMap.get(item.id)).substring(0, 512);
      if (abDescriptionMap.has(item.id)) n.description = String(abDescriptionMap.get(item.id)).replace(/<[^>]*>/g, '').trim().substring(0, 3000);
      if (abImageMap.has(item.id)) n.picture = String(abImageMap.get(item.id));
      return [n.id, n.name, n.description, n.url, n.picture, n.price, n.currency, n.category, n.vendor, n.gtin];
    });
    filename = `feed-yandex-${id}.csv`;
  } else if (platform === 'baidu') {
    headers = ['id', 'title', 'description', 'link', 'image_link', 'price', 'currency', 'brand', 'category'];
    rows = items.map(item => {
      const n = normalizeForBaidu(item);
      if (abTitleMap.has(item.id)) n.title = String(abTitleMap.get(item.id)).substring(0, 200);
      if (abDescriptionMap.has(item.id)) n.description = String(abDescriptionMap.get(item.id)).replace(/<[^>]*>/g, '').trim().substring(0, 2000);
      if (abImageMap.has(item.id)) n.image_link = String(abImageMap.get(item.id));
      return [n.id, n.title, n.description, n.link, n.image_link, n.price, n.currency, n.brand, n.category];
    });
    filename = `feed-baidu-${id}.csv`;
  } else if (platform === 'perplexity') {
    headers = ['id', 'title', 'description', 'url', 'image_url', 'price', 'brand'];
    rows = items.map(item => {
      const n = normalizeForPerplexity(item);
      if (abTitleMap.has(item.id)) n.title = String(abTitleMap.get(item.id)).substring(0, 200);
      if (abDescriptionMap.has(item.id)) n.description = String(abDescriptionMap.get(item.id)).replace(/<[^>]*>/g, '').trim().substring(0, 2000);
      if (abImageMap.has(item.id)) n.image_url = String(abImageMap.get(item.id));
      return [n.id, n.title, n.description, n.url, n.image_url, n.price, n.brand];
    });
    filename = `feed-perplexity-${id}.csv`;
  } else if (platform === 'gemini') {
    headers = ['id', 'title', 'description', 'link', 'image_link', 'price', 'brand', 'availability'];
    rows = items.map(item => {
      const n = normalizeForGemini(item);
      if (abTitleMap.has(item.id)) n.title = String(abTitleMap.get(item.id)).substring(0, 200);
      if (abDescriptionMap.has(item.id)) n.description = String(abDescriptionMap.get(item.id)).replace(/<[^>]*>/g, '').trim().substring(0, 2000);
      if (abImageMap.has(item.id)) n.image_link = String(abImageMap.get(item.id));
      return [n.id, n.title, n.description, n.link, n.image_link, n.price, n.brand, n.availability];
    });
    filename = `feed-gemini-${id}.csv`;
  } else {
    throw new ExportError(400, 'Plateforme non supportée.');
  }

  const csvLines = [headers.join(',')];
  for (const row of rows) {
    csvLines.push(row.map(escapeCsvCell).join(','));
  }
  const csv = '\uFEFF' + csvLines.join('\r\n'); // BOM for Excel UTF-8

  return {
    filename,
    contentType: 'text/csv; charset=utf-8',
    body: csv,
    ruleExecution,
  };
}

module.exports = {
  buildFeedExport,
  ExportError,
  SUPPORTED_PLATFORMS,
  JSON_PLATFORMS,
};
