/**
 * Tests de l'aperçu d'impact (dry-run) : fonction pure buildImpactPreview et
 * route POST /api/v1/rules/preview (mode { feedId, rule, sampleSize }).
 * Le prisma factice ÉCHOUE sur toute écriture : le dry-run ne doit rien persister.
 */
const test = require('node:test');
const assert = require('node:assert');
const { buildImpactPreview } = require('../../rules/engine');
const { registerRulesRoutes } = require('../../rules/routes');

function cond(field, operator, value) {
  return { operator: 'AND', conditions: [{ field, operator, value }] };
}

const RULE_UPPER_TITLE = {
  name: 'Majuscules Nike',
  conditionJson: cond('brand', 'equals', 'nike'),
  actionJson: { type: 'text_transform', params: { field: 'title', transform: 'uppercase' } },
};

function makeItems() {
  return [
    { id: 'i1', brand: 'Nike', title: 'air max', customfields: {} },
    { id: 'i2', brand: 'Adidas', title: 'gazelle', customfields: {} },
    { id: 'i3', brand: 'Nike', title: 'pegasus', customfields: { color: 'noir' } },
  ];
}

// ---------------------------------------------------------------------------
// buildImpactPreview (pur)
// ---------------------------------------------------------------------------

test('buildImpactPreview : matchedCount/totalCount/samples corrects', () => {
  const result = buildImpactPreview(makeItems(), RULE_UPPER_TITLE, {});
  assert.strictEqual(result.totalCount, 3);
  assert.strictEqual(result.matchedCount, 2);
  assert.deepStrictEqual(result.samples, [
    { itemId: 'i1', field: 'title', before: 'air max', after: 'AIR MAX' },
    { itemId: 'i3', field: 'title', before: 'pegasus', after: 'PEGASUS' },
  ]);
});

test('buildImpactPreview : ne mute jamais les items sources (customfields compris)', () => {
  const items = makeItems();
  const snapshot = JSON.parse(JSON.stringify(items));
  const ruleTarget = {
    ...RULE_UPPER_TITLE,
    actionJson: { type: 'set_value', params: { field: 'title', value: 'X', target: { platform: 'gmc' } } },
  };
  buildImpactPreview(items, ruleTarget, {});
  assert.deepStrictEqual(items, snapshot);
});

test('buildImpactPreview : sampleSize plafonne les samples (défaut 20, max 50)', () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ id: `i${i}`, brand: 'Nike', title: `t${i}` }));
  const def = buildImpactPreview(many, RULE_UPPER_TITLE, {});
  assert.strictEqual(def.matchedCount, 60);
  assert.strictEqual(def.samples.length, 20);
  const five = buildImpactPreview(many, RULE_UPPER_TITLE, { sampleSize: 5 });
  assert.strictEqual(five.samples.length, 5);
  const capped = buildImpactPreview(many, RULE_UPPER_TITLE, { sampleSize: 999 });
  assert.strictEqual(capped.samples.length, 50);
});

test('buildImpactPreview : les items matchés mais inchangés ne sont pas dans samples', () => {
  const items = [{ id: 'i1', brand: 'Nike', title: 'DEJA MAJ' }];
  const result = buildImpactPreview(items, RULE_UPPER_TITLE, {});
  assert.strictEqual(result.matchedCount, 1);
  assert.strictEqual(result.samples.length, 0);
});

test('buildImpactPreview : règle exclude → sample marqué excluded', () => {
  const rule = { name: 'Exclure sans marque', conditionJson: cond('brand', 'is_empty'), actionJson: { type: 'exclude' } };
  const items = [{ id: 'i1', brand: '', title: 't' }, { id: 'i2', brand: 'Nike', title: 't' }];
  const result = buildImpactPreview(items, rule, {});
  assert.strictEqual(result.matchedCount, 1);
  assert.deepStrictEqual(result.samples, [{ itemId: 'i1', field: null, before: null, after: null, excluded: true }]);
  // Le dry-run ne pose pas le drapeau _excluded sur la source
  assert.strictEqual(items[0]._excluded, undefined);
});

test('buildImpactPreview : la fenêtre de validité est honorée (now injecté)', () => {
  const rule = { ...RULE_UPPER_TITLE, validTo: '2020-01-01T00:00:00Z' };
  const result = buildImpactPreview(makeItems(), rule, { now: new Date('2026-07-22T00:00:00Z') });
  assert.strictEqual(result.matchedCount, 0);
  assert.strictEqual(result.totalCount, 3);
});

// ---------------------------------------------------------------------------
// Route POST /api/v1/rules/preview (dry-run, aucune écriture DB)
// ---------------------------------------------------------------------------

function makeApp() {
  const routes = {};
  const reg = (method) => (path, handler) => { routes[`${method} ${path}`] = handler; };
  return { routes, post: reg('POST'), get: reg('GET'), patch: reg('PATCH'), delete: reg('DELETE'), put: reg('PUT') };
}

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

// Prisma factice : lectures OK, toute écriture jette (garantie dry-run)
function makeReadOnlyPrisma(items) {
  const calls = { reads: [], writes: 0 };
  return {
    calls,
    $queryRawUnsafe: async (sql, ...params) => {
      calls.reads.push({ sql, params });
      return items;
    },
    $executeRawUnsafe: async () => {
      calls.writes++;
      throw new Error('Écriture interdite pendant un dry-run');
    },
  };
}

function setupRoute(items) {
  const app = makeApp();
  const prisma = makeReadOnlyPrisma(items);
  registerRulesRoutes(app, prisma, () => true);
  const handler = app.routes['POST /api/v1/rules/preview'];
  assert.ok(handler, 'route POST /api/v1/rules/preview enregistrée');
  return { handler, prisma };
}

test('route preview (mode impact) : réponse {matchedCount, totalCount, samples} sans aucune écriture', async () => {
  const items = makeItems();
  const snapshot = JSON.parse(JSON.stringify(items));
  const { handler, prisma } = setupRoute(items);
  const res = makeRes();
  await handler({ accountId: 'acc-1', body: { feedId: 'feed-1', rule: RULE_UPPER_TITLE, sampleSize: 1 } }, res);

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.matchedCount, 2);
  assert.strictEqual(res.body.totalCount, 3);
  assert.deepStrictEqual(res.body.samples, [
    { itemId: 'i1', field: 'title', before: 'air max', after: 'AIR MAX' },
  ]);
  // Aucune écriture tentée, items sources intacts
  assert.strictEqual(prisma.calls.writes, 0);
  assert.deepStrictEqual(items, snapshot);
  // La requête de lecture est bien scopée compte + flux
  const read = prisma.calls.reads[0];
  assert.match(read.sql, /accountid = \$1/);
  assert.deepStrictEqual(read.params, ['acc-1', 'feed-1']);
});

test('route preview (mode impact) : customfields en chaîne JSON (lignes SQL brutes) supporté', async () => {
  const items = [{ id: 'i1', brand: 'Nike', title: 'air max', customfields: '{"color":"noir"}' }];
  const { handler } = setupRoute(items);
  const res = makeRes();
  await handler({ accountId: 'acc-1', body: { feedId: 'feed-1', rule: RULE_UPPER_TITLE } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.matchedCount, 1);
  assert.strictEqual(items[0].customfields, '{"color":"noir"}');
});

test('route preview (mode impact) : feedId manquant → 400, règle invalide → 400', async () => {
  const { handler } = setupRoute([]);

  const resNoFeed = makeRes();
  await handler({ accountId: 'acc-1', body: { rule: RULE_UPPER_TITLE } }, resNoFeed);
  assert.strictEqual(resNoFeed.statusCode, 400);

  const resBadRule = makeRes();
  await handler({
    accountId: 'acc-1',
    body: {
      feedId: 'feed-1',
      rule: {
        conditionJson: cond('brand', 'equals', 'nike'),
        // target interdit sur un champ autre que title/description
        actionJson: { type: 'set_value', params: { field: 'brand', value: 'x', target: { platform: 'gmc' } } },
      },
    },
  }, resBadRule);
  assert.strictEqual(resBadRule.statusCode, 400);
  assert.ok(Array.isArray(resBadRule.body.errors));
});

test('route preview : le mode historique draftRule fonctionne toujours', async () => {
  const items = makeItems();
  const { handler, prisma } = setupRoute(items);
  const res = makeRes();
  await handler({
    accountId: 'acc-1',
    body: {
      draftRule: {
        name: 'Brouillon',
        conditionJson: cond('brand', 'equals', 'nike'),
        actionJson: { type: 'set_value', params: { field: 'title', value: 'X' } },
      },
      feedId: 'feed-1',
      limit: 5,
    },
  }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.affectedCount, 2);
  assert.ok(Array.isArray(res.body.preview));
  assert.strictEqual(prisma.calls.writes, 0);
});
