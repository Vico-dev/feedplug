'use strict';

/**
 * domains/comparator/awin-datafeed.js
 *
 * Onboarding marchand AUTOMATIQUE : découverte des flux produits AWIN auxquels le
 * publisher a accès, via l'API "Create-a-Feed" (productdata.awin.com), puis
 * planification des sources à créer/mettre à jour dans le comparateur.
 *
 * Deux identifiants AWIN distincts (cf. env.comparator.example) :
 *   - AWIN_API_TOKEN        (OAuth2, api.awin.com) → poll des conversions (cashback).
 *   - AWIN_DATAFEED_API_KEY (Create-a-Feed)        → CETTE brique (liste des flux).
 *
 * L'endpoint de liste renvoie un CSV. On le parse PAR NOM D'EN-TÊTE (et non par
 * position) pour rester robuste aux évolutions de colonnes AWIN. Toute la logique
 * est PURE et exportée pour être testée sans réseau ni DB ; seul `fetchDatafeedList`
 * touche le réseau.
 */

const DATAFEED_BASE = 'https://ui.awin.com';

/**
 * URL de la LISTE des flux du publisher. PUR.
 * Format « darwin » — VÉRIFIÉ contre une vraie URL AWIN le 14/07/2026 :
 *   https://ui.awin.com/productdata-darwin-download/publisher/{publisherId}/{apiKey}/1/feedList
 * ⚠️ Ce n'est PAS `productdata.awin.com/datafeed/list/apikey/…` (format documenté par
 * de vieux articles, mais qui renvoie 404). Les URLs de TÉLÉCHARGEMENT des flux, elles,
 * restent bien sur productdata.awin.com — ce sont deux domaines différents.
 */
function buildListUrl(apiKey, publisherId) {
  const key = encodeURIComponent(String(apiKey || ''));
  const pub = encodeURIComponent(String(publisherId || ''));
  return `${DATAFEED_BASE}/productdata-darwin-download/publisher/${pub}/${key}/1/feedList`;
}

/**
 * Parse une ligne CSV (RFC-4180 simplifié : guillemets doubles, virgules
 * échappées, "" = guillemet littéral). PUR. Retourne un tableau de champs.
 */
function parseCsvLine(line) {
  const out = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes) {
      if (c === '"') {
        if (line[i + 1] === '"') { field += '"'; i++; }
        else { inQuotes = false; }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      out.push(field); field = '';
    } else {
      field += c;
    }
  }
  out.push(field);
  return out;
}

/** Normalise un nom d'en-tête : minuscules + suppression des non-alphanumériques. PUR. */
function normalizeHeader(h) {
  return String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// En-têtes AWIN possibles -> clé canonique. Plusieurs alias par champ (AWIN varie
// selon la locale de l'UI et l'historique du format).
const HEADER_ALIASES = {
  feedid: ['feedid'],
  advertiserid: ['advertiserid', 'advertiserids'],
  advertisername: ['advertisername', 'programmename'],
  region: ['primaryregion', 'region'],
  membershipstatus: ['membershipstatus', 'membership', 'status', 'joined'],
  feedname: ['feedname'],
  language: ['language', 'lang'],
  vertical: ['vertical', 'sector'],
  productcount: ['noofproducts', 'numberofproducts', 'products', 'productcount'],
  // CRUCIAL : 'Awin' vs 'Google' — les deux formats n'ont PAS les mêmes colonnes
  // (GTIN = `ean` en Awin, `gtin` en Google ; prix = `search_price` vs `price`).
  // Le mapping à appliquer dépend donc de cette valeur.
  format: ['datafeedformat', 'format'],
  lastimported: ['lastimported', 'lastupdated', 'lastimport'],
  lastchecked: ['lastchecked'],
  currency: ['productdatacurrency', 'currency'],
  url: ['url', 'downloadurl', 'feedurl'],
};

/** Construit l'index {clé canonique -> position colonne} à partir de la ligne d'en-tête. PUR. */
function indexHeaders(headerFields) {
  const norm = headerFields.map(normalizeHeader);
  const idx = {};
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    const pos = norm.findIndex((h) => aliases.includes(h));
    if (pos >= 0) idx[key] = pos;
  }
  return idx;
}

/** true si le statut d'adhésion AWIN correspond à un flux exploitable (joint). PUR. */
function isJoined(status) {
  const s = String(status || '').toLowerCase().trim();
  return s === 'active' || s === 'joined' || s === 'yes' || s === 'true' || s === '1';
}

/**
 * Parse le CSV complet de la liste des flux AWIN. PUR.
 * Retourne un tableau d'objets normalisés (une entrée par flux), en ignorant les
 * lignes vides et celles sans feedId. `joined` reflète le statut d'adhésion.
 */
function parseDatafeedListCsv(text) {
  const raw = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = raw.split('\n').filter((l) => l.length > 0);
  if (lines.length < 2) return [];
  const idx = indexHeaders(parseCsvLine(lines[0]));
  if (idx.feedid == null) return []; // en-tête inattendu : on ne devine pas
  const at = (fields, key) => (idx[key] != null ? (fields[idx[key]] || '').trim() : '');

  const feeds = [];
  for (let i = 1; i < lines.length; i++) {
    const f = parseCsvLine(lines[i]);
    const feedId = at(f, 'feedid');
    if (!feedId) continue;
    const membershipStatus = at(f, 'membershipstatus');
    feeds.push({
      feedId,
      advertiserId: at(f, 'advertiserid') || null,
      advertiserName: at(f, 'advertisername') || null,
      region: at(f, 'region') || null,
      language: at(f, 'language') || null,
      vertical: at(f, 'vertical') || null,
      feedName: at(f, 'feedname') || null,
      productCount: Number(at(f, 'productcount').replace(/[^0-9]/g, '')) || 0,
      currency: at(f, 'currency') || null,
      format: at(f, 'format') || null, // 'Awin' | 'Google' -> détermine le mapping
      membershipStatus: membershipStatus || null,
      joined: isJoined(membershipStatus),
      downloadUrl: at(f, 'url') || null,
    });
  }
  return feeds;
}

/**
 * Récupère et parse la liste des flux AWIN du publisher (réseau).
 * `fetchImpl` injectable pour les tests ; défaut = fetch global.
 */
async function fetchDatafeedList({ apiKey, publisherId, fetchImpl } = {}) {
  if (!apiKey) throw new Error('AWIN_DATAFEED_API_KEY requis');
  if (!publisherId) throw new Error('COMPARATOR_PUBLISHER_ID requis (présent dans l’URL de la liste)');
  const doFetch = fetchImpl || fetch;
  const res = await doFetch(buildListUrl(apiKey, publisherId));
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`AWIN datafeed list ${res.status}: ${body.slice(0, 200)}`);
  }
  const text = await res.text();
  return parseDatafeedListCsv(text);
}

// Région AWIN (nom ou code) -> ISO-3166 alpha-2. Marchés couverts par le comparateur.
const REGION_TO_ISO = {
  france: 'FR', fr: 'FR',
  unitedkingdom: 'GB', uk: 'GB', gb: 'GB', greatbritain: 'GB',
  germany: 'DE', de: 'DE', deutschland: 'DE',
  spain: 'ES', es: 'ES', espana: 'ES',
  italy: 'IT', it: 'IT', italia: 'IT',
  belgium: 'BE', be: 'BE',
  netherlands: 'NL', nl: 'NL',
  ireland: 'IE', ie: 'IE',
  portugal: 'PT', pt: 'PT',
  switzerland: 'CH', ch: 'CH',
  austria: 'AT', at: 'AT',
  poland: 'PL', pl: 'PL',
  sweden: 'SE', se: 'SE',
  unitedstates: 'US', us: 'US', usa: 'US',
};

/** Résout un code pays ISO alpha-2 à partir de la région AWIN. PUR. Retourne null si inconnu. */
function resolveCountryCode(region) {
  const key = String(region || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!key) return null;
  if (REGION_TO_ISO[key]) return REGION_TO_ISO[key];
  if (/^[a-z]{2}$/.test(key)) return key.toUpperCase(); // déjà un code ISO2
  return null;
}

/**
 * Planifie la synchronisation des flux AWIN vers les sources du comparateur. PUR.
 *
 * @param feeds        sortie de parseDatafeedListCsv
 * @param existing     sources déjà en base : [{ id, advertiserId, countryCode, csvUrl }]
 * @param opts.minProducts   ignore les flux sous ce nombre de produits (défaut 1)
 * @param opts.countries     filtre optionnel de codes ISO2 autorisés (ex. ['FR'])
 * @param opts.defaultCountry pays de repli si la région AWIN est non résolue
 *
 * Retourne { toCreate, toUpdate, skipped } où chaque entrée porte le flux + la
 * raison. Idempotent : la clé d'unicité est advertiserId+countryCode.
 * Ne décide JAMAIS d'approuver (approbation = étape manuelle/explicite séparée).
 */
function planAwinSync(feeds, existing, opts = {}) {
  const minProducts = Number.isFinite(opts.minProducts) ? opts.minProducts : 1;
  const allow = Array.isArray(opts.countries) && opts.countries.length
    ? new Set(opts.countries.map((c) => String(c).toUpperCase()))
    : null;
  const defaultCountry = opts.defaultCountry ? String(opts.defaultCountry).toUpperCase() : null;

  const byKey = new Map();
  for (const e of (existing || [])) {
    if (e.advertiserId && e.countryCode) {
      byKey.set(`${e.advertiserId}::${String(e.countryCode).toUpperCase()}`, e);
    }
  }

  const toCreate = [];
  const toUpdate = [];
  const skipped = [];

  for (const feed of (feeds || [])) {
    if (!feed.joined) { skipped.push({ feed, reason: 'not_joined' }); continue; }
    if (!feed.downloadUrl) { skipped.push({ feed, reason: 'no_download_url' }); continue; }
    if (!feed.advertiserId) { skipped.push({ feed, reason: 'no_advertiser_id' }); continue; }
    if (feed.productCount < minProducts) { skipped.push({ feed, reason: 'too_few_products' }); continue; }

    const countryCode = resolveCountryCode(feed.region) || defaultCountry;
    if (!countryCode) { skipped.push({ feed, reason: 'unresolved_country' }); continue; }
    if (allow && !allow.has(countryCode)) { skipped.push({ feed, reason: 'country_filtered' }); continue; }

    const key = `${feed.advertiserId}::${countryCode}`;
    const found = byKey.get(key);
    const name = feed.advertiserName || feed.feedName || `AWIN ${feed.advertiserId}`;

    if (!found) {
      toCreate.push({ feed, countryCode, name, csvUrl: feed.downloadUrl });
    } else if (found.csvUrl !== feed.downloadUrl) {
      toUpdate.push({ feed, countryCode, name, csvUrl: feed.downloadUrl, sourceId: found.id });
    } else {
      skipped.push({ feed, reason: 'unchanged' });
    }
  }

  return { toCreate, toUpdate, skipped };
}

/* ------------------------------------------------------------------ *
 * Mapping par en-têtes RÉELS du flux (incident du 17-18/07/2026).
 *
 * Chaque flux AWIN sert un SOUS-ENSEMBLE de colonnes qui lui est propre
 * (config par flux côté AWIN) : un mapping par défaut unique ne peut pas
 * convenir à tous. Quand le mapping ne correspond à aucune colonne, la
 * chaîne d'ingestion se replie sur la première colonne (data_feed_id,
 * constante par flux) → tout le flux s'écrase dans UN item, que la purge
 * des délistés supprime ensuite. Le mapping doit donc être construit
 * depuis les colonnes effectivement servies, téléchargées au moment de
 * la création de la source.
 * ------------------------------------------------------------------ */

// Par clé cible : colonnes candidates par ordre de préférence, couvrant les
// deux dialectes AWIN (productdata « awin » : product_name/search_price/ean ;
// « google » : title/price/gtin).
// ⚠️ PAS sale_price comme rrp : c'est un prix promo, pas une référence — le
// prendre comme prix barré fausserait le signal de baisse des bons plans.
const MAPPING_CANDIDATES = {
  title:         ['product_name', 'title'],
  price:         ['search_price', 'price', 'price_num'],
  url:           ['aw_deep_link', 'link'],
  imageUrl:      ['merchant_image_url', 'image_link', 'aw_image_url'],
  brand:         ['brand_name', 'brand'],
  sku:           ['merchant_product_id', 'id'],
  gtin:          ['ean', 'gtin', 'product_GTIN', 'upc'],
  mpn:           ['mpn', 'model_number'],
  currency:      ['currency'],
  inventory:     ['in_stock', 'availability', 'stock_quantity'],
  rrp_price:     ['rrp_price', 'product_price_old', 'store_price'],
  base_price:    ['base_price'],
  merchant_id:   ['merchant_id', 'advertiser_id'],
  merchant_name: ['merchant_name', 'advertiser_name'],
};

/** Délimiteur le plus plausible d'une ligne d'en-tête. PUR. */
function detectDelimiter(headerLine) {
  const line = String(headerLine || '');
  let best = ',', max = 0;
  for (const d of [',', ';', '\t', '|']) {
    const n = line.split(d).length;
    if (n > max) { max = n; best = d; }
  }
  return best;
}

/**
 * Construit le mapping cible→colonne depuis les en-têtes réels du flux. PUR.
 * Ne retient que les clés dont une colonne candidate existe : pas de mapping
 * « aveugle » vers une colonne absente (c'est précisément le bug d'origine).
 */
function buildMappingFromHeaders(headers) {
  const set = new Set((headers || []).map((h) => String(h).trim()));
  const mapping = {};
  for (const [target, candidates] of Object.entries(MAPPING_CANDIDATES)) {
    const hit = candidates.find((c) => set.has(c));
    if (hit) mapping[target] = hit;
  }
  return mapping;
}

/**
 * Télécharge la 1re ligne d'un flux (gzip ou non) et retourne ses en-têtes.
 * Réseau. `fetchImpl` injectable pour les tests.
 */
async function fetchFeedHeaders({ csvUrl, fetchImpl } = {}) {
  if (!csvUrl) throw new Error('csvUrl requis');
  const doFetch = fetchImpl || fetch;
  const res = await doFetch(csvUrl, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Flux AWIN injoignable (HTTP ${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  const text = (buf[0] === 0x1f && buf[1] === 0x8b)
    ? require('zlib').gunzipSync(buf).toString('utf8')
    : buf.toString('utf8');
  const firstLine = text.split(/\r?\n/)[0].replace(/^﻿/, '');
  const delim = detectDelimiter(firstLine);
  return firstLine.split(delim).map((h) => h.trim().replace(/^"|"$/g, ''));
}

module.exports = {
  DATAFEED_BASE,
  buildListUrl,
  parseCsvLine,
  normalizeHeader,
  indexHeaders,
  isJoined,
  parseDatafeedListCsv,
  fetchDatafeedList,
  resolveCountryCode,
  planAwinSync,
  MAPPING_CANDIDATES,
  detectDelimiter,
  buildMappingFromHeaders,
  fetchFeedHeaders,
};
