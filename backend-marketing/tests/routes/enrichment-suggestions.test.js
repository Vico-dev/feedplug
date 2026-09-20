'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerEnrichmentRoutes } = require('../../routes/enrichment');

function registerSuggestionsHandler(prisma, ready = true) {
  const handlers = new Map();
  const app = {
    get(path, handler) { handlers.set(`GET ${path}`, handler); },
    post(path, handler) { handlers.set(`POST ${path}`, handler); },
  };
  registerEnrichmentRoutes(app, {
    getPrisma: () => prisma,
    getPrismaReady: () => ready,
  });
  return handlers.get('GET /api/v1/enrichment/suggestions');
}

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('les suggestions utilisent les volumes reels et restent limitees au compte et au flux', async () => {
  let queryCall;
  const prisma = {
    async $queryRawUnsafe(sql, ...params) {
      queryCall = { sql, params };
      return [{
        total: 42,
        missing_category: 8,
        weak_title: 3,
        thin_description: 12,
        missing_image: 0,
        missing_price: 2,
      }];
    },
  };
  const handler = registerSuggestionsHandler(prisma);
  const res = responseRecorder();

  await handler({ accountId: 'account-1', query: { feedId: 'feed-9' } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.analysedProducts, 42);
  assert.deepEqual(res.body.suggestions.map((entry) => [entry.smartView, entry.affectedProducts, entry.mode]), [
    ['missing_category', 8, 'rule'],
    ['weak_title', 3, 'rule'],
    ['thin_description', 12, 'rule'],
    ['missing_price', 2, 'browse'],
  ]);
  assert.match(queryCall.sql, /INNER JOIN "Feed" f ON f\.id = i\.feedid/);
  assert.match(queryCall.sql, /f\.accountid = \$1::text/);
  assert.match(queryCall.sql, /i\.feedid = \$2::text/);
  assert.deepEqual(queryCall.params, ['account-1', 'feed-9']);
});

test('le diagnostic echoue explicitement quand la base est indisponible', async () => {
  const handler = registerSuggestionsHandler(null, false);
  const res = responseRecorder();

  await handler({ accountId: 'account-1', query: {} }, res);

  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'CATALOGUE_ANALYSIS_UNAVAILABLE');
  assert.equal(res.body.suggestions, undefined);
});
