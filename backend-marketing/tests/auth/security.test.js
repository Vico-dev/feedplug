const test = require('node:test');
const assert = require('node:assert/strict');

const {
  hashAuthActionToken,
  normalizeAuthActionToken,
  validatePasswordPolicy,
} = require('../../domains/auth/security');
const { loadAccountSession, canUseAccountRoute } = require('../../lib/account-session');

test('normalizeAuthActionToken trims and sanitizes invalid inputs', () => {
  assert.equal(normalizeAuthActionToken('  abc  '), 'abc');
  assert.equal(normalizeAuthActionToken(null), '');
});

test('hashAuthActionToken returns deterministic sha256 hashes', () => {
  const first = hashAuthActionToken(' token ');
  const second = hashAuthActionToken('token');
  assert.equal(first, second);
  assert.equal(first.length, 64);
});

test('validatePasswordPolicy rejects weak passwords and accepts strong ones', () => {
  assert.deepEqual(validatePasswordPolicy('short'), {
    valid: false,
    code: 'min_length',
    message: 'Le mot de passe doit contenir au moins 8 caractères',
  });
  assert.deepEqual(validatePasswordPolicy('longpassword1'), {
    valid: false,
    code: 'uppercase',
    message: 'Le mot de passe doit contenir au moins une majuscule',
  });
  assert.deepEqual(validatePasswordPolicy('Longpassword'), {
    valid: false,
    code: 'digit',
    message: 'Le mot de passe doit contenir au moins un chiffre',
  });
  assert.deepEqual(validatePasswordPolicy('Longpassword1'), {
    valid: true,
    code: null,
    message: null,
  });
});

test('account sessions reload the active membership scoped to the token account', async () => {
  const token = { id: 'fixture-user', accountId: 'fixture-account', jti: 'fixture-jti', iat: 200, role: 'OWNER' };
  const membership = {
    email: 'member@example.test',
    accountid: 'fixture-account',
    role: 'VIEWER',
    status: 'ACTIVE',
    passwordchangedat: new Date(100_000),
    revoked: false,
  };
  const prisma = {
    async $queryRawUnsafe(query, ...values) {
      assert.match(query, /u.id = \$1::text AND u.accountid = \$2::text/);
      assert.deepEqual(values, [token.id, token.accountId, token.jti]);
      return [membership];
    },
  };
  const session = await loadAccountSession(prisma, token);
  assert.equal(session.role, 'VIEWER');
  assert.equal(session.email, membership.email);

  for (const flags of [
    { revoked: true },
    { status: 'INACTIVE' },
    { passwordchangedat: new Date(201_000) },
  ]) {
    const changed = { $queryRawUnsafe: async () => [{ ...membership, ...flags }] };
    assert.equal(await loadAccountSession(changed, token), null);
  }
  assert.equal(await loadAccountSession({ $queryRawUnsafe: async () => [] }, token), null);
});

test('read-only memberships can preview rules and cannot mutate imports, start OAuth or manage billing', () => {
  const viewer = { role: 'VIEWER' };
  const allows = (method, originalUrl, user = viewer) => canUseAccountRoute({ method, originalUrl }, user);
  assert.equal(allows('POST', '/api/v1/rules/preview/?fixture=true'), true);
  assert.equal(allows('POST', '/api/v1/ingestion/feeds'), false);
  assert.equal(allows('GET', '/api/v1/platforms/gmc/auth-url'), false);
  assert.equal(allows('GET', '/api/v1/billing/status'), false);
  assert.equal(allows('GET', '/api/v1/billing/status', { role: 'OWNER' }), true);
});
