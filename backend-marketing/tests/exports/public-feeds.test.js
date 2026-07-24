const test = require('node:test');
const assert = require('node:assert/strict');
const { registerPublicFeedsRoutes, createTokenRateLimiter } = require('../../routes/public-feeds');

// --- Faux Express + req/res pour exercer le handler de route en isolation ---
function fakeApp() {
  let handler = null;
  return {
    get(_path, h) { handler = h; },
    async invoke(req) {
      const res = fakeRes();
      await handler(req, res);
      return res;
    },
  };
}
function fakeRes() {
  return {
    statusCode: 200, body: null, headers: {},
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.body = b; return this; },
    setHeader(k, v) { this.headers[k] = v; },
  };
}
function req(token, platform, ext, query = {}) {
  return { params: { token, platform, ext }, query };
}

const VALID_TOKEN = 'A'.repeat(43); // format base64url plausible

function mount(overrides = {}) {
  const app = fakeApp();
  registerPublicFeedsRoutes(app, {
    getPrisma: () => overrides.prisma ?? { $queryRawUnsafe: async () => [] },
    getPrismaReady: () => overrides.ready ?? true,
    exportDeps: {},
    rateLimiter: overrides.rateLimiter,
  });
  return app;
}

test('anti-énumération : token MALFORMÉ → 404 générique (même message que tout le reste)', async () => {
  const res = await mount().invoke(req("' OR 1=1", 'gmc', 'csv'));
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.message, 'Flux introuvable');
});

test('plateforme NON supportée → 404 générique', async () => {
  const res = await mount().invoke(req(VALID_TOKEN, 'plateforme_bidon', 'csv'));
  assert.equal(res.statusCode, 404);
});

test('extension incohérente (json pour un canal CSV-only) → 404', async () => {
  const res = await mount().invoke(req(VALID_TOKEN, 'gmc', 'json'));
  assert.equal(res.statusCode, 404);
});

test('token bien formé mais INCONNU (feed absent) → 404 générique (indistinguable)', async () => {
  const res = await mount({ prisma: { $queryRawUnsafe: async () => [] } }).invoke(req(VALID_TOKEN, 'gmc', 'csv'));
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.message, 'Flux introuvable');
});

test('base de données non prête → 503 (pas 404 : ce n\'est pas un problème de token)', async () => {
  const res = await mount({ ready: false }).invoke(req(VALID_TOKEN, 'gmc', 'csv'));
  assert.equal(res.statusCode, 503);
});

test('rate-limit atteint → 429', async () => {
  const res = await mount({ rateLimiter: () => true }).invoke(req(VALID_TOKEN, 'gmc', 'csv'));
  assert.equal(res.statusCode, 429);
});

// --- createTokenRateLimiter (logique pure) ---
test('createTokenRateLimiter : bloque au-delà de max, se réinitialise après la fenêtre', () => {
  let clock = 1000;
  const limited = createTokenRateLimiter({ max: 3, windowMs: 1000, now: () => clock });
  assert.equal(limited('t'), false); // 1
  assert.equal(limited('t'), false); // 2
  assert.equal(limited('t'), false); // 3
  assert.equal(limited('t'), true);  // 4 > max
  clock += 1001; // fenêtre écoulée
  assert.equal(limited('t'), false); // compteur remis à zéro
});

test('createTokenRateLimiter : tokens distincts comptés séparément', () => {
  const limited = createTokenRateLimiter({ max: 1, windowMs: 10000, now: () => 0 });
  assert.equal(limited('a'), false);
  assert.equal(limited('a'), true);
  assert.equal(limited('b'), false); // 'b' a son propre compteur
});
