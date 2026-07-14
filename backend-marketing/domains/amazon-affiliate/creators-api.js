'use strict';

/**
 * domains/amazon-affiliate/creators-api.js
 *
 * Client de l'Amazon **Creators API** — le remplaçant de PA-API 5.0, qui a été
 * ÉTEINTE le 15/05/2026. Ne jamais recoder sur PA-API : elle n'existe plus.
 *
 * ⚠️ SEUL FICHIER DU CONNECTEUR QUI PORTE DE L'INCERTITUDE.
 * La Creators API est récente et sa doc est derrière le portail Associates. La forme
 * des REQUÊTES est documentée publiquement et fiable ; la forme des RÉPONSES l'est
 * moins. Le parsing ci-dessous est donc volontairement DÉFENSIF : il essaie plusieurs
 * chemins plausibles et ne casse pas si l'un manque. À valider en une passe contre la
 * vraie API dès que les credentials existent (cf. `PATHS_A_VALIDER` en bas).
 *
 * Contraintes structurelles Amazon (elles dictent toute l'architecture) :
 *   - AUCUN flux produit : on interroge par ASIN. Amazon n'est donc pas une "source"
 *     de catalogue, mais une SECONDE OFFRE sur des fiches qu'on a déjà.
 *   - Quota indexé sur le CA généré : 1 TPS / 8 640 requêtes par jour au départ.
 *     D'où le cache permanent des ASIN (voir migration 071) : on ne paie la
 *     résolution GTIN->ASIN qu'une seule fois.
 *   - Les PRIX ne peuvent pas être conservés plus de 24 h (licence Associates).
 *
 * Fonctions pures exportées pour test ; `fetchImpl` injectable (aucun réseau en test).
 */

const BASE_URL = 'https://creatorsapi.amazon';
const TOKEN_URL = 'https://api.amazon.com/auth/o2/token';
const SCOPE = 'creatorsapi::default';
const DEFAULT_MARKETPLACE = 'www.amazon.fr';

// getItems accepte au maximum 10 identifiants par appel : c'est ce qui rend le
// rafraîchissement quotidien des prix tenable dans le quota (N/10 requêtes).
const MAX_ITEMS_PER_CALL = 10;

// Ressources demandées. Le prix vit sous `offersV2` (offersV1 a été retiré en 01/2026).
const ITEM_RESOURCES = [
  'itemInfo.title',
  'images.primary.large',
  'offersV2.listings.price',
  'offersV2.listings.availability',
];

/** Découpe une liste d'ASIN en lots de 10 (limite de l'API). PUR. */
function chunkAsins(asins, size = MAX_ITEMS_PER_CALL) {
  const list = (asins || []).filter(Boolean);
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Corps d'une requête getItems. PUR. */
function buildGetItemsBody({ asins, partnerTag, marketplace = DEFAULT_MARKETPLACE }) {
  return {
    itemIds: (asins || []).slice(0, MAX_ITEMS_PER_CALL),
    itemIdType: 'ASIN', // seul type confirmé (comme PA-API 5 : pas de lookup EAN direct)
    resources: ITEM_RESOURCES,
    partnerTag,
    partnerType: 'Associates',
    marketplace,
  };
}

/**
 * Corps d'une requête searchItems. PUR.
 * On y passe le GTIN/EAN comme MOT-CLÉ : c'est le seul moyen d'atteindre un ASIN à
 * partir d'un code-barres, `itemIdType` n'acceptant que l'ASIN. Amazon indexe les EAN,
 * donc ça fonctionne en pratique — mais ce n'est PAS un lookup exact : on valide le
 * résultat en aval (cf. asin-resolver) avant de le mémoriser.
 */
function buildSearchItemsBody({ keywords, partnerTag, marketplace = DEFAULT_MARKETPLACE, itemCount = 3 }) {
  return {
    keywords: String(keywords),
    resources: ITEM_RESOURCES,
    itemCount,
    partnerTag,
    partnerType: 'Associates',
    marketplace,
  };
}

/** Lit un chemin pointé dans un objet, sans lever. PUR. */
function pick(obj, path) {
  return String(path).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/** Première valeur non nulle parmi plusieurs chemins candidats. PUR. */
function firstOf(obj, paths) {
  for (const p of paths) {
    const v = pick(obj, p);
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return null;
}

/**
 * Normalise un item de réponse Amazon en offre interne. PUR.
 * DÉFENSIF : plusieurs chemins candidats par champ (la réponse Creators API reprend
 * PA-API 5 en lowerCamelCase, mais certains chemins restent à confirmer).
 * Retourne null si l'item n'a ni ASIN ni prix exploitable.
 */
function parseItem(item) {
  if (!item || typeof item !== 'object') return null;
  const asin = firstOf(item, ['asin', 'ASIN']);
  if (!asin) return null;

  const price = firstOf(item, [
    'offersV2.listings.0.price.amount',
    'offersV2.listings.0.price.value',
    'offers.listings.0.price.amount',
  ]);
  const currency = firstOf(item, [
    'offersV2.listings.0.price.currency',
    'offersV2.listings.0.price.currencyCode',
    'offers.listings.0.price.currency',
  ]);
  const availability = firstOf(item, [
    'offersV2.listings.0.availability.type',
    'offersV2.listings.0.availability.message',
    'offers.listings.0.availability.message',
  ]);

  const numericPrice = price != null ? Number(price) : null;
  return {
    asin: String(asin),
    title: firstOf(item, ['itemInfo.title.displayValue', 'itemInfo.title.value']),
    imageUrl: firstOf(item, ['images.primary.large.url', 'images.primary.large.URL']),
    detailUrl: firstOf(item, ['detailPageUrl', 'detailPageURL', 'DetailPageURL']),
    price: Number.isFinite(numericPrice) && numericPrice > 0 ? numericPrice : null,
    currency: currency ? String(currency) : null,
    // Amazon exprime la dispo en texte libre ; on ne garde qu'un booléen prudent :
    // absence d'information => on ne prétend PAS que c'est en stock.
    inStock: availability == null ? null : !/out of stock|indisponible|unavailable/i.test(String(availability)),
  };
}

/** Extrait la liste d'items d'une réponse, quel que soit l'emballage. PUR. */
function extractItems(payload) {
  const candidates = [
    pick(payload, 'itemsResult.items'),
    pick(payload, 'searchResult.items'),
    pick(payload, 'items'),
  ];
  for (const c of candidates) if (Array.isArray(c)) return c;
  return [];
}

/** true si la config Amazon est complète. PUR. */
function isAmazonConfigured(env = process.env) {
  return Boolean(
    (env.AMAZON_CREATORS_CLIENT_ID || '').trim() &&
    (env.AMAZON_CREATORS_CLIENT_SECRET || '').trim() &&
    (env.AMAZON_PARTNER_TAG || '').trim(),
  );
}

// ── Réseau ───────────────────────────────────────────────────────────────────
// Jeton OAuth2 mis en cache en mémoire (validité 1 h). Marge de 60 s pour ne jamais
// présenter un jeton qui expire pendant le vol.
let tokenCache = { value: null, expiresAt: 0 };

/** Réinitialise le cache de jeton (utilisé par les tests). */
function resetTokenCache() {
  tokenCache = { value: null, expiresAt: 0 };
}

/**
 * Jeton d'accès OAuth2 (client_credentials). Mis en cache jusqu'à ~1 h.
 * @param now injectable pour les tests (pas de Date.now() figé).
 */
async function getAccessToken({ env = process.env, fetchImpl, now = Date.now() } = {}) {
  if (tokenCache.value && now < tokenCache.expiresAt) return tokenCache.value;

  const doFetch = fetchImpl || fetch;
  const res = await doFetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      scope: SCOPE,
      client_id: (env.AMAZON_CREATORS_CLIENT_ID || '').trim(),
      client_secret: (env.AMAZON_CREATORS_CLIENT_SECRET || '').trim(),
    }).toString(),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Amazon OAuth ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = await res.json();
  const token = data && data.access_token;
  if (!token) throw new Error('Amazon OAuth : access_token absent');

  const ttlMs = (Number(data.expires_in) || 3600) * 1000;
  tokenCache = { value: token, expiresAt: now + ttlMs - 60_000 }; // marge 60 s
  return token;
}

/** Appel POST authentifié sur la Creators API. */
async function callApi(path, body, { env = process.env, fetchImpl, marketplace = DEFAULT_MARKETPLACE } = {}) {
  const doFetch = fetchImpl || fetch;
  const token = await getAccessToken({ env, fetchImpl });
  const res = await doFetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      'authorization': `Bearer ${token}`,
      'content-type': 'application/json',
      'x-marketplace': marketplace,
    },
    body: JSON.stringify(body),
  });
  if (res.status === 429) {
    // Quota dépassé : le quota Amazon dépend du CA généré. On remonte une erreur
    // typée pour que l'appelant recule au lieu d'insister (et de se faire bannir).
    const e = new Error('Amazon Creators API : quota dépassé (429)');
    e.code = 'AMAZON_THROTTLED';
    throw e;
  }
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`Amazon Creators API ${res.status} sur ${path}: ${t.slice(0, 200)}`);
  }
  return res.json();
}

/** Récupère jusqu'à 10 items par ASIN. Retourne des offres normalisées. */
async function getItems(asins, { env = process.env, fetchImpl, marketplace = DEFAULT_MARKETPLACE } = {}) {
  const ids = (asins || []).filter(Boolean).slice(0, MAX_ITEMS_PER_CALL);
  if (ids.length === 0) return [];
  const body = buildGetItemsBody({ asins: ids, partnerTag: (env.AMAZON_PARTNER_TAG || '').trim(), marketplace });
  const payload = await callApi('/catalog/v1/getItems', body, { env, fetchImpl, marketplace });
  return extractItems(payload).map(parseItem).filter(Boolean);
}

/** Recherche par mots-clés (on y passe le GTIN). Retourne des offres normalisées. */
async function searchItems(keywords, { env = process.env, fetchImpl, marketplace = DEFAULT_MARKETPLACE, itemCount = 3 } = {}) {
  if (!keywords) return [];
  const body = buildSearchItemsBody({ keywords, partnerTag: (env.AMAZON_PARTNER_TAG || '').trim(), marketplace, itemCount });
  const payload = await callApi('/catalog/v1/searchItems', body, { env, fetchImpl, marketplace });
  return extractItems(payload).map(parseItem).filter(Boolean);
}

/**
 * PATHS_A_VALIDER — à confirmer en une passe dès que les credentials existent :
 *   1. `itemIdType` accepte-t-il autre chose qu'ASIN (EAN/UPC) ? Si oui, la résolution
 *      GTIN->ASIN devient un lookup exact et `searchItems` n'est plus nécessaire.
 *   2. Chemin réel du lien affilié dans la réponse (`detailPageUrl` ?).
 *   3. Chemin réel du prix sous `offersV2.listings[].price` (amount/value, currency).
 *   4. Forme de `availability` (type ? message ?).
 * Le parsing est défensif : si un chemin diffère, seul `parseItem` est à ajuster.
 */
module.exports = {
  BASE_URL,
  TOKEN_URL,
  SCOPE,
  DEFAULT_MARKETPLACE,
  MAX_ITEMS_PER_CALL,
  ITEM_RESOURCES,
  // purs
  chunkAsins,
  buildGetItemsBody,
  buildSearchItemsBody,
  pick,
  firstOf,
  parseItem,
  extractItems,
  isAmazonConfigured,
  // réseau
  resetTokenCache,
  getAccessToken,
  getItems,
  searchItems,
};
