const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const { verifyShopifySessionToken } = require('../../domains/shopify/admin-session');

const credentials = { apiKey: 'fixture-client', apiSecret: 'local-fixture-signing-key' };
const destination = 'https://fixture-shop.myshopify.com';
const issuer = `${destination}/admin`;
const now = Math.floor(Date.now() / 1000);
const claims = { dest: destination, iss: issuer, aud: credentials.apiKey, nbf: now - 1, exp: now + 60 };

function check(overrides, secret = credentials.apiSecret) {
  const token = jwt.sign({ ...claims, ...overrides }, secret, { algorithm: 'HS256' });
  return verifyShopifySessionToken(token, credentials);
}

test('accepts a signed Shopify Admin token for the exact shop', () => {
  const verified = check();
  assert.equal(verified.shop, 'fixture-shop.myshopify.com');
  assert.equal(verified.payload.iss, issuer);
});

test('requires the exact Admin issuer of the destination shop', () => {
  for (const invalidIssuer of [undefined, destination, `${issuer}/`, 'https://another-shop.myshopify.com/admin']) {
    const payload = { ...claims };
    if (invalidIssuer === undefined) delete payload.iss;
    else payload.iss = invalidIssuer;
    const token = jwt.sign(payload, credentials.apiSecret);
    assert.throws(() => verifyShopifySessionToken(token, credentials), /invalid shopify admin session token issuer/i);
  }
});

test('requires the canonical HTTPS origin as the destination', () => {
  for (const invalidDestination of [`${destination}/`, 'http://fixture-shop.myshopify.com', 'fixture-shop']) {
    assert.throws(() => check({ dest: invalidDestination }), /invalid shopify session token destination/i);
  }
});

test('continues to require the app signature, audience and time window', () => {
  assert.throws(() => check({}, 'different-fixture-key'), /invalid signature/i);
  assert.throws(() => check({ aud: 'other-fixture-app' }), /audience invalid/i);
  assert.throws(() => check({ exp: now - 60 }), /jwt expired/i);
  assert.throws(() => check({ nbf: now + 60 }), /jwt not active/i);
  const { exp, ...missingExpiry } = claims;
  const token = jwt.sign(missingExpiry, credentials.apiSecret);
  assert.throws(() => verifyShopifySessionToken(token, credentials), /invalid shopify session token claims/i);
});
