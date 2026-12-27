const { buildShopifyApps } = require('../domains/shopify/app-registry');
const { lockShopifyInstallation } = require('../domains/shopify/provisioning');
const {
  exchangeSessionTokenForAccessToken,
  refreshShopifyOfflineToken,
} = require('../domains/shopify/token-exchange');
const { decryptSecret, encryptObjectSecrets } = require('./secret-crypto');

const REFRESH_MARGIN_MS = 2 * 60 * 1000;

async function readShopifyCredential(db, { accountId, auditId, credentialId, shop }, lock = false) {
  const [row] = await db.$queryRawUnsafe(
    'SELECT secretjson FROM "Credential"' +
    ' WHERE id = $1::text AND accountid IS NOT DISTINCT FROM $2::text AND connector = \'SHOPIFY\'' +
    ' AND secretjson->>\'shop\' = $3::text AND (secretjson->>\'auditId\') IS NOT DISTINCT FROM $4::text' +
    (lock ? ' FOR UPDATE' : ''),
    credentialId, accountId || null, shop, auditId || null,
  );
  if (!row) return null;
  const stored = typeof row.secretjson === 'string' ? JSON.parse(row.secretjson) : row.secretjson;
  return stored || null;
}

function usableAccessToken(credential, sessionToken) {
  const token = credential.accessToken || credential.access_token;
  if (Number.isFinite(credential.accessExpiresAt)) {
    const now = Date.now();
    if (sessionToken && !(credential.refreshExpiresAt > now)) return null;
    return credential.accessExpiresAt > now + REFRESH_MARGIN_MS ? token : null;
  }
  // A verified Shopify session can upgrade a legacy installation. Until then,
  // its previous offline token is still usable by consumers without a session.
  return !sessionToken && !credential.refreshToken ? token : null;
}

async function saveShopifyPair(tx, credentialId, stored, pair, metadata = {}) {
  const { access_token: _legacyAccessToken, ...previous } = stored;
  const next = { ...previous, ...encryptObjectSecrets({ ...pair, scope: pair.scope || stored.scope }), ...metadata };
  await tx.$executeRawUnsafe(
    'UPDATE "Credential" SET secretjson = $2::jsonb, updatedat = NOW() WHERE id = $1::text',
    credentialId, JSON.stringify(next),
  );
}

async function resumeReinstalledShopifySource({ prisma, accountId, credentialId, shop, sessionToken, listedApp, fetchImpl }) {
  if (!sessionToken || !accountId || !credentialId || !shop) return false;
  return prisma.$transaction(async tx => {
    await lockShopifyInstallation(tx, 'SHOPIFY', shop);
    const stored = await readShopifyCredential(tx, { accountId, credentialId, shop }, true);
    if (!stored || (stored.appId && stored.appId !== 'listed') || stored.webLinked === true) return false;
    const [paused] = await tx.$queryRawUnsafe(
      `SELECT s.id FROM "FeedSource" s
       JOIN "Account" a ON a.id = s.accountid AND a.billing_provider = 'SHOPIFY'
       WHERE s.credentialid = $1 AND s.accountid = $2 AND s.connector = 'SHOPIFY'
         AND COALESCE(s.configjson->>'shop', s.configjson->>'Shop') = $3
         AND s.status = 'PAUSED' AND s.configjson ? 'shopifyUninstalledAt'
       LIMIT 1 FOR UPDATE OF s`,
      credentialId, accountId, shop,
    );
    if (!paused) return false;

    // The old offline pair can still look valid locally after Shopify revokes it.
    const pair = await exchangeSessionTokenForAccessToken({
      shop, sessionToken, clientId: listedApp.apiKey, clientSecret: listedApp.apiSecret, fetchImpl,
    });
    await saveShopifyPair(tx, credentialId, stored, pair, { shopifyReinstalledAt: new Date().toISOString() });
    await tx.$executeRawUnsafe(
      `UPDATE "FeedSource"
       SET status = 'ACTIVE', configjson = configjson - 'shopifyUninstalledAt', updatedat = NOW()
       WHERE credentialid = $1 AND accountid = $2 AND connector = 'SHOPIFY'
         AND COALESCE(configjson->>'shop', configjson->>'Shop') = $3
         AND status = 'PAUSED' AND configjson ? 'shopifyUninstalledAt'`,
      credentialId, accountId, shop,
    );
    return true;
  }, { maxWait: 5_000, timeout: 25_000 });
}

async function resolveShopifySourceCredential({
  prisma, accountId, auditId, credentialId, shop, normalizeShopifyShop,
  sessionToken, shopifyApps = buildShopifyApps(process.env), fetchImpl,
}) {
  if ((!accountId && !auditId) || (accountId && auditId) || typeof credentialId !== 'string' || !credentialId) {
    return null;
  }
  const normalizedShop = normalizeShopifyShop(shop);
  if (!normalizedShop) return null;
  const filters = { accountId, auditId, credentialId, shop: normalizedShop };
  const credential = await readShopifyCredential(prisma, filters);
  if (!credential) return null;
  const token = usableAccessToken(credential, sessionToken);
  if (token) return { accessToken: decryptSecret(token), shop: normalizedShop };
  if (!credential.refreshToken && !sessionToken) return null;

  // Shopify rotates refresh tokens. Keep the read, request and persistence
  // under a database lock shared by the API, webhooks and scheduled workers.
  const appId = credential.appId || 'listed';
  const app = shopifyApps[appId];
  if (!app?.apiKey || !app?.apiSecret) throw new Error('Application OAuth Shopify indisponible');
  return prisma.$transaction(async (tx) => {
    await lockShopifyInstallation(tx, app.billingProvider, normalizedShop);
    const stored = await readShopifyCredential(tx, filters, true);
    if (!stored) return null;
    const current = usableAccessToken(stored, sessionToken);
    if (current) return { accessToken: decryptSecret(current), shop: normalizedShop };

    const request = { shop: normalizedShop, clientId: app.apiKey, clientSecret: app.apiSecret, fetchImpl };
    const canExchangeSession = Boolean(sessionToken && accountId && appId === 'listed');

    let pair;
    if (stored.refreshToken && stored.refreshExpiresAt > Date.now()) {
      try {
        pair = await refreshShopifyOfflineToken({ ...request, refreshToken: decryptSecret(stored.refreshToken) });
      } catch (error) {
        if (error.code !== 'SHOPIFY_RECONNECT_REQUIRED') throw error;
        if (!canExchangeSession) return null;
      }
    }
    if (!pair) {
      if (!canExchangeSession) return null;
      pair = await exchangeSessionTokenForAccessToken({ ...request, sessionToken });
    }

    await saveShopifyPair(tx, credentialId, stored, pair);
    return { accessToken: pair.accessToken, shop: normalizedShop };
  }, { maxWait: 5_000, timeout: 25_000 });
}

module.exports = { resolveShopifySourceCredential, resumeReinstalledShopifySource };
