const jwt = require('jsonwebtoken');
const { normalizeShopifyShop } = require('./config');

function verifyShopifySessionToken(token, { apiKey, apiSecret } = {}) {
  if (!token || !apiSecret || !apiKey) {
    throw new Error('Shopify session token verification unavailable');
  }

  const payload = jwt.verify(token, apiSecret, {
    algorithms: ['HS256'],
    audience: apiKey,
    clockTolerance: 10,
  });
  if (payload?.aud !== apiKey || !Number.isFinite(payload.exp) || !Number.isFinite(payload.nbf)) {
    throw new Error('Invalid Shopify session token claims');
  }

  const destination = typeof payload.dest === 'string' ? payload.dest : '';
  const shop = normalizeShopifyShop(destination);
  if (!shop || destination !== `https://${shop}`) {
    throw new Error('Invalid Shopify session token destination');
  }
  if (payload.iss !== `${destination}/admin`) {
    throw new Error('Invalid Shopify Admin session token issuer');
  }

  return { payload, shop };
}

module.exports = { verifyShopifySessionToken };
