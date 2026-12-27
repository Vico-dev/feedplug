/**
 * Jeton d'URL de flux PUBLIQUE par Feed (migration 075_feed_public_token.sql).
 *
 * La modalité commerciale centrale du SaaS : « collez cette URL dans Google
 * Merchant Center / votre régie, elle récupère votre flux toute seule ».
 * Le jeton (colonne Feed.publictoken, NULL = désactivé) porte l'accès public
 * en lecture seule :
 *
 *   GET /public/feed/{publictoken}/{platform}.{csv|json}
 *
 * Propriétés : opaque (32 octets d'entropie, base64url), révocable (NULL),
 * un jeton par Feed — le path porte la plateforme. Logique testable à part
 * (fake prisma) ; les routes (routes/ingestion.js + routes/public-feeds.js)
 * sont de simples adaptateurs HTTP.
 */

const crypto = require('crypto');
const { SUPPORTED_PLATFORMS, JSON_PLATFORMS } = require('./build-export');

// Plateformes proposées dans la carte d'URLs publiques. Amazon est exclu :
// c'est l'exception connue du modèle « URL pull » (Amazon passe par SP-API,
// il n'accepte pas d'URL de flux) et son export exige un paramètre channel.
const PUBLIC_URL_PLATFORMS = SUPPORTED_PLATFORMS.filter((p) => p !== 'amazon');

/** 32 octets d'entropie, alphabet URL-safe → 43 caractères. */
function generateFeedPublicToken() {
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * Garde-fou de forme AVANT tout accès DB sur la route publique : alphabet
 * base64url uniquement, longueur plausible. Un token malformé reçoit le même
 * 404 générique qu'un token inconnu (anti-énumération).
 */
function isValidPublicTokenFormat(token) {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{20,128}$/.test(token);
}

/**
 * Base publique de l'API (même cascade d'env que SHOPIFY_CALLBACK_URL dans
 * server-minimal.js) — on retire un éventuel suffixe /api/v1 car la route
 * publique vit à la racine (/public/feed/...).
 */
function getPublicApiBase(env = process.env) {
  // PUBLIC_FEED_BASE_URL d'abord : l'URL donnée aux marchands/régies doit être
  // le domaine PROPRE (https://api.feedplug.com), pas l'URL Cloud Run brute que
  // porte API_PUBLIC_URL (réservée aux callbacks OAuth Shopify/Google/Amazon).
  return String(env.PUBLIC_FEED_BASE_URL || env.API_PUBLIC_URL || env.PUBLIC_BACKEND_URL || env.API_URL || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api\/v1$/i, '');
}

/** Extension canonique de l'URL publique pour une plateforme. */
function publicFeedExtension(platform) {
  return JSON_PLATFORMS.includes(platform) ? 'json' : 'csv';
}

/**
 * Carte { plateforme → URL publique complète } pour un jeton.
 * `baseUrl` optionnel (tests) ; sinon cascade d'env via getPublicApiBase.
 */
function buildPublicFeedUrls(token, { baseUrl, env } = {}) {
  const base = baseUrl != null
    ? String(baseUrl).trim().replace(/\/+$/, '')
    : getPublicApiBase(env);
  const urls = {};
  for (const platform of PUBLIC_URL_PLATFORMS) {
    urls[platform] = `${base}/public/feed/${token}/${platform}.${publicFeedExtension(platform)}`;
  }
  return urls;
}

/**
 * Génère (ou régénère) le jeton public d'un Feed. Le WHERE porte aussi
 * accountid (défense en profondeur : le middleware ownership de
 * /api/v1/ingestion/feeds/:id vérifie déjà l'appartenance).
 * @returns {{ token: string }|null} null si le feed n'appartient pas au compte.
 */
async function rotateFeedPublicToken(prisma, { feedId, accountId }) {
  const token = generateFeedPublicToken();
  const updated = await prisma.$executeRawUnsafe(
    `UPDATE "Feed" SET publictoken = $1::text WHERE id = $2::text AND accountid = $3::text`,
    token, feedId, accountId
  );
  if (!updated) return null;
  return { token };
}

/**
 * Révoque le jeton public d'un Feed (publictoken = NULL) : l'ancienne URL
 * devient immédiatement un 404 générique.
 * @returns {{ revoked: true }|null} null si le feed n'appartient pas au compte.
 */
async function revokeFeedPublicToken(prisma, { feedId, accountId }) {
  const updated = await prisma.$executeRawUnsafe(
    `UPDATE "Feed" SET publictoken = NULL WHERE id = $1::text AND accountid = $2::text`,
    feedId, accountId
  );
  if (!updated) return null;
  return { revoked: true };
}

/**
 * Jeton public courant d'un Feed du compte (pour réafficher l'URL dans l'UI).
 * @returns {{ token: string|null }|null} null si le feed n'appartient pas au compte.
 */
async function getFeedPublicToken(prisma, { feedId, accountId }) {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT publictoken AS "publicToken" FROM "Feed" WHERE id = $1::text AND accountid = $2::text LIMIT 1`,
    feedId, accountId
  );
  if (!rows || rows.length === 0) return null;
  return { token: rows[0].publicToken || null };
}

/**
 * Résolution d'un Feed par jeton public (chemin chaud de la route publique,
 * couvert par l'index partiel idx_feed_publictoken).
 * @returns {{ id: string, accountId: string }|null}
 */
async function resolveFeedByPublicToken(prisma, token) {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT id, accountid AS "accountId" FROM "Feed" WHERE publictoken = $1::text LIMIT 1`,
    token
  );
  if (!rows || rows.length === 0) return null;
  return rows[0];
}

/**
 * Détecte l'absence de la colonne publictoken (migration 075 non appliquée —
 * rappel : les migrations ne sont PAS auto-appliquées au déploiement).
 */
function isPublicTokenColumnMissing(error) {
  const message = String(error?.message || error?.meta?.message || '');
  return /publictoken/i.test(message) && /(column|colonne|does not exist|n'existe pas)/i.test(message);
}

module.exports = {
  PUBLIC_URL_PLATFORMS,
  generateFeedPublicToken,
  isValidPublicTokenFormat,
  getPublicApiBase,
  publicFeedExtension,
  buildPublicFeedUrls,
  rotateFeedPublicToken,
  revokeFeedPublicToken,
  getFeedPublicToken,
  resolveFeedByPublicToken,
  isPublicTokenColumnMissing,
};
