const test = require('node:test');
const assert = require('node:assert/strict');

const { buildPublicFeedUrls, isValidPublicTokenFormat } = require('../../domains/exports/public-token');
const { prepareItemsForOutput } = require('../../rules/output-pipeline');
const { registerPublicFeedsRoutes } = require('../../routes/public-feeds');

test('les URL de flux gardent le domaine public configuré et les extensions historiques', () => {
  const token = 'fixture_link_for_public_feed';
  assert.equal(isValidPublicTokenFormat(token), true);
  const urls = buildPublicFeedUrls(token, { env: {
    PUBLIC_FEED_BASE_URL: 'https://feed.example.test/api/v1/',
    API_PUBLIC_URL: 'https://other.example.test',
  } });
  assert.equal(urls.gmc, `https://feed.example.test/public/feed/${token}/gmc.csv`);
  assert.equal(urls.chatgpt, `https://feed.example.test/public/feed/${token}/chatgpt.json`);
  assert.equal(urls.amazon, undefined);
});

test('la diffusion applique les règles du flux et s’interrompt si leur lecture échoue', async () => {
  const fixture = {
    accountId: 'owner-fixture', feedId: 'feed-fixture', channelId: 'gmc',
    items: [{ id: 'excluded-fixture', title: 'Hide me' }, { id: 'included-fixture', title: 'Keep me' }],
  };
  const db = {
    async $queryRawUnsafe(sql, accountId) {
      assert.match(sql, /conditionjson AS "conditionJson"/);
      assert.equal(accountId, fixture.accountId);
      return [{
        id: 'rule-fixture',
        conditionJson: { conditions: [{ field: 'title', operator: 'equals', value: 'Hide me' }] },
        actionJson: { type: 'exclude' },
        feedIds: [fixture.feedId],
        channelIds: ['gmc'],
      }];
    },
    aBTest: { findMany: async () => [] },
    aBTestAssignment: { findMany: async () => [] },
  };
  const result = await prepareItemsForOutput({ ...fixture, prisma: db });
  assert.deepEqual(result.items.map(item => item.id), ['included-fixture']);
  assert.equal(result.summary.excluded, 1);
  assert.equal(fixture.items[0]._excluded, undefined);
  await assert.rejects(prepareItemsForOutput({ ...fixture, prisma: {
    async $queryRawUnsafe() { throw new Error('fixture availability'); },
  } }), { code: 'RULE_OUTPUT_PIPELINE_FAILED' });
});

test('une requête au format non pris en charge reçoit le 404 générique sans réponse cacheable', async () => {
  let serve;
  registerPublicFeedsRoutes({ get(path, handler) {
    assert.equal(path, '/public/feed/:token/:platform.:ext');
    serve = handler;
  } }, {
    getPrisma: () => ({ async $queryRawUnsafe() { assert.fail('Le format doit être vérifié avant la lecture'); } }),
    getPrismaReady: () => true,
  });
  const headers = {};
  const result = {};
  const response = {
    setHeader(name, value) { headers[name] = value; },
    status(code) { result.code = code; return this; },
    json(body) { result.body = body; },
  };
  await serve({ params: { token: 'fixture_link_for_public_feed', platform: 'gmc', ext: 'json' } }, response);
  assert.deepEqual(result, { code: 404, body: { message: 'Flux introuvable' } });
  assert.equal(headers['Cache-Control'], 'no-store');
});
