const test = require('node:test');
const assert = require('node:assert/strict');
const { registerRulesRoutes } = require('../../rules/routes');

function makeApp() {
  const routes = {};
  const register = (method) => (path, handler) => { routes[`${method} ${path}`] = handler; };
  return {
    routes,
    get: register('GET'),
    post: register('POST'),
    patch: register('PATCH'),
    delete: register('DELETE'),
  };
}

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('PATCH /rules/reorder enregistre tout le pipeline en une écriture atomique', async () => {
  const writes = [];
  const prisma = {
    async $queryRawUnsafe(sql) {
      if (/SELECT id FROM "Rule"/.test(sql)) return [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }];
      throw new Error(`Lecture inattendue: ${sql}`);
    },
    async $executeRawUnsafe(sql, ...params) {
      writes.push({ sql, params });
      return 3;
    },
  };
  const app = makeApp();
  registerRulesRoutes(app, prisma, () => true);
  const handler = app.routes['PATCH /api/v1/rules/reorder'];
  assert.ok(handler);

  const res = makeRes();
  await handler({ accountId: 'acc-1', body: { orderedRuleIds: ['r3', 'r1', 'r2'] } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.orderedRuleIds, ['r3', 'r1', 'r2']);
  assert.equal(writes.length, 1);
  assert.match(writes[0].sql, /WHEN \$2::text THEN 10/);
  assert.match(writes[0].sql, /WHEN \$4::text THEN 30/);
  assert.deepEqual(writes[0].params, ['acc-1', 'r3', 'r1', 'r2']);
});

test('PATCH /rules/reorder refuse une liste partielle ou dupliquée', async () => {
  const prisma = {
    async $queryRawUnsafe() { return [{ id: 'r1' }, { id: 'r2' }]; },
    async $executeRawUnsafe() { throw new Error('ne doit pas écrire'); },
  };
  const app = makeApp();
  registerRulesRoutes(app, prisma, () => true);
  const handler = app.routes['PATCH /api/v1/rules/reorder'];

  const duplicate = makeRes();
  await handler({ accountId: 'acc-1', body: { orderedRuleIds: ['r1', 'r1'] } }, duplicate);
  assert.equal(duplicate.statusCode, 400);

  const partial = makeRes();
  await handler({ accountId: 'acc-1', body: { orderedRuleIds: ['r1'] } }, partial);
  assert.equal(partial.statusCode, 409);
});
