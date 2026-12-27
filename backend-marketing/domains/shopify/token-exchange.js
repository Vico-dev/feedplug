const { normalizeShopifyShop } = require('./config');

const SHOPIFY_TOKEN_EXCHANGE_GRANT = 'urn:ietf:params:oauth:grant-type:token-exchange';
const SHOPIFY_SUBJECT_TOKEN_TYPE_ID_TOKEN = 'urn:ietf:params:oauth:token-type:id_token';
const SHOPIFY_REQUESTED_TOKEN_TYPE_OFFLINE = 'urn:shopify:params:oauth:token-type:offline-access-token';
const SHOPIFY_REQUESTED_TOKEN_TYPE_ONLINE = 'urn:shopify:params:oauth:token-type:online-access-token';

async function requestShopifyToken({ shop, clientId, clientSecret, params, fetchImpl }) {
  const normalizedShop = normalizeShopifyShop(shop);
  if (!normalizedShop || normalizedShop !== String(shop).toLowerCase()) {
    throw new Error('Échange de jeton Shopify : shop invalide');
  }
  if (!clientId || !clientSecret) {
    throw new Error('Échange de jeton Shopify : clientId/clientSecret requis');
  }

  const response = await fetchImpl('https://' + normalizedShop + '/admin/oauth/access_token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }),
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    const error = new Error('Échange de jeton Shopify HTTP ' + response.status);
    const body = await response.json().catch(() => null);
    if (params.grant_type === 'refresh_token' && response.status === 401 && body?.error === 'invalid_request') {
      error.code = 'SHOPIFY_RECONNECT_REQUIRED';
    }
    throw error;
  }

  const data = await response.json();
  if (typeof data?.access_token !== 'string' || !data.access_token) {
    throw new Error('Shopify : access_token manquant dans la réponse');
  }
  return data;
}

function offlineTokenPair(data) {
  const { access_token, refresh_token, expires_in, refresh_token_expires_in, scope } = data;
  if (typeof refresh_token !== 'string' || !refresh_token ||
      !Number.isFinite(expires_in) || expires_in <= 0 ||
      !Number.isFinite(refresh_token_expires_in) || refresh_token_expires_in <= 0) {
    throw new Error('Shopify : paire de jetons avec expiration incomplète');
  }
  const now = Date.now();
  return {
    accessToken: access_token,
    refreshToken: refresh_token,
    accessExpiresAt: now + expires_in * 1000,
    refreshExpiresAt: now + refresh_token_expires_in * 1000,
    scope: typeof scope === 'string' ? scope : '',
  };
}

// Managed Installation fournit un ID token App Bridge vérifié par l'appelant.
async function exchangeSessionTokenForAccessToken({
  shop, sessionToken, clientId, clientSecret, tokenType = 'offline', fetchImpl = fetch,
}) {
  if (!sessionToken) throw new Error('Échange de jeton Shopify : sessionToken requis');
  const online = tokenType === 'online';
  const data = await requestShopifyToken({
    shop, clientId, clientSecret, fetchImpl,
    params: {
      grant_type: SHOPIFY_TOKEN_EXCHANGE_GRANT,
      subject_token: sessionToken,
      subject_token_type: SHOPIFY_SUBJECT_TOKEN_TYPE_ID_TOKEN,
      requested_token_type: online ? SHOPIFY_REQUESTED_TOKEN_TYPE_ONLINE : SHOPIFY_REQUESTED_TOKEN_TYPE_OFFLINE,
      ...(!online && { expiring: 1 }),
    },
  });

  if (!online) return offlineTokenPair(data);
  return {
    accessToken: data.access_token,
    scope: typeof data.scope === 'string' ? data.scope : '',
    expiresIn: typeof data.expires_in === 'number' ? data.expires_in : undefined,
    associatedUserScope: typeof data.associated_user_scope === 'string' ? data.associated_user_scope : undefined,
    associatedUser: data.associated_user || undefined,
  };
}

async function exchangeShopifyAuthorizationCode({ shop, code, clientId, clientSecret, fetchImpl = fetch }) {
  const data = await requestShopifyToken({
    shop, clientId, clientSecret, fetchImpl, params: { code, expiring: 1 },
  });
  return offlineTokenPair(data);
}

async function refreshShopifyOfflineToken({ shop, refreshToken, clientId, clientSecret, fetchImpl = fetch }) {
  const data = await requestShopifyToken({
    shop, clientId, clientSecret, fetchImpl,
    params: { grant_type: 'refresh_token', refresh_token: refreshToken },
  });
  return offlineTokenPair(data);
}

module.exports = {
  exchangeSessionTokenForAccessToken,
  exchangeShopifyAuthorizationCode,
  refreshShopifyOfflineToken,
  _constants: {
    SHOPIFY_TOKEN_EXCHANGE_GRANT,
    SHOPIFY_SUBJECT_TOKEN_TYPE_ID_TOKEN,
    SHOPIFY_REQUESTED_TOKEN_TYPE_OFFLINE,
    SHOPIFY_REQUESTED_TOKEN_TYPE_ONLINE,
  },
};
