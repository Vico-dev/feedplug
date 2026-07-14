const test = require('node:test');
const assert = require('node:assert/strict');

const {
  checkSecret,
  normalizeCountryCode,
  isValidApprovalStatus,
  defaultAwinMapping,
} = require('../../routes/comparator');

// Garde-fou : sans rrp_price/base_price dans customfields, domains/comparator/deals.js
// calcule un drop_score toujours nul et la page /deals reste vide À JAMAIS (le signal
// d'historique 30 j ne suffit pas : il faut 30 jours avant d'exister). Ne pas retirer.
test('defaultAwinMapping capture le prix de référence (signal de baisse instantané)', () => {
  const m = defaultAwinMapping();
  assert.equal(m.rrp_price, 'rrp_price');
  assert.equal(m.base_price, 'base_price');
  // Le reste du mapping AWIN reste intact.
  assert.equal(m.price, 'search_price');
  assert.equal(m.url, 'aw_deep_link');
  assert.equal(m.merchant_name, 'merchant_name');
});

test('defaultAwinMapping accepte des overrides sans perdre les clés de base', () => {
  const m = defaultAwinMapping({ price: 'store_price' });
  assert.equal(m.price, 'store_price');
  assert.equal(m.rrp_price, 'rrp_price');
});

test('checkSecret accepte deux secrets identiques non vides', () => {
  assert.equal(checkSecret('s3cr3t-token', 's3cr3t-token'), true);
});

test('checkSecret refuse un secret différent de même longueur', () => {
  assert.equal(checkSecret('aaaaaa', 'bbbbbb'), false);
});

test('checkSecret refuse des longueurs différentes (pas de crash timingSafeEqual)', () => {
  assert.equal(checkSecret('short', 'longer-secret'), false);
  assert.equal(checkSecret('longer-secret', 'short'), false);
});

test('checkSecret refuse les valeurs vides ou non-string', () => {
  assert.equal(checkSecret('', ''), false);
  assert.equal(checkSecret('abc', ''), false);
  assert.equal(checkSecret('', 'abc'), false);
  assert.equal(checkSecret(null, 'abc'), false);
  assert.equal(checkSecret('abc', undefined), false);
  assert.equal(checkSecret(123, 123), false);
});

test('normalizeCountryCode met en majuscules un alpha-2 valide', () => {
  assert.equal(normalizeCountryCode('fr'), 'FR');
  assert.equal(normalizeCountryCode('FR'), 'FR');
  assert.equal(normalizeCountryCode(' gb '), 'GB');
});

test('normalizeCountryCode rejette ce qui n\'est pas exactement 2 lettres', () => {
  assert.equal(normalizeCountryCode('FRA'), null);
  assert.equal(normalizeCountryCode(''), null);
  assert.equal(normalizeCountryCode('F'), null);
  assert.equal(normalizeCountryCode('F1'), null);
  assert.equal(normalizeCountryCode('  '), null);
  assert.equal(normalizeCountryCode(null), null);
  assert.equal(normalizeCountryCode(33), null);
});

test('isValidApprovalStatus accepte uniquement les statuts connus', () => {
  assert.equal(isValidApprovalStatus('pending'), true);
  assert.equal(isValidApprovalStatus('approved'), true);
  assert.equal(isValidApprovalStatus('rejected'), true);
  assert.equal(isValidApprovalStatus('revoked'), true);
  assert.equal(isValidApprovalStatus('APPROVED'), false);
  assert.equal(isValidApprovalStatus('autre'), false);
  assert.equal(isValidApprovalStatus(''), false);
  assert.equal(isValidApprovalStatus(null), false);
});
