const test = require('node:test');
const assert = require('node:assert/strict');
const {
  generateFeedPublicToken,
  isValidPublicTokenFormat,
  buildPublicFeedUrls,
  publicFeedExtension,
  rotateFeedPublicToken,
  revokeFeedPublicToken,
  getFeedPublicToken,
  resolveFeedByPublicToken,
  isPublicTokenColumnMissing,
  PUBLIC_URL_PLATFORMS,
} = require('../../domains/exports/public-token');

test('generateFeedPublicToken : base64url, ~43 caractères, unique', () => {
  const a = generateFeedPublicToken();
  const b = generateFeedPublicToken();
  assert.match(a, /^[A-Za-z0-9_-]+$/);
  assert.ok(a.length >= 42 && a.length <= 44, `longueur ${a.length}`);
  assert.notEqual(a, b);
});

test('isValidPublicTokenFormat : accepte un vrai jeton, rejette le malformé (anti-énumération/anti-injection)', () => {
  assert.equal(isValidPublicTokenFormat(generateFeedPublicToken()), true);
  assert.equal(isValidPublicTokenFormat('court'), false);            // trop court
  assert.equal(isValidPublicTokenFormat("' OR 1=1 --"), false);       // injection
  assert.equal(isValidPublicTokenFormat('a/b/c-with-slash-xxxxxx'), false); // caractère interdit
  assert.equal(isValidPublicTokenFormat(null), false);
  assert.equal(isValidPublicTokenFormat('x'.repeat(200)), false);     // trop long
});

test('buildPublicFeedUrls : une URL par canal, Amazon EXCLU, extension json pour chatgpt sinon csv', () => {
  const urls = buildPublicFeedUrls('TOK', { baseUrl: 'https://api.feedplug.com' });
  assert.equal(urls.amazon, undefined); // Amazon = exception (pas d'URL pull)
  assert.equal(Object.keys(urls).length, PUBLIC_URL_PLATFORMS.length);
  assert.equal(urls.gmc, 'https://api.feedplug.com/public/feed/TOK/gmc.csv');
  assert.equal(urls.chatgpt, 'https://api.feedplug.com/public/feed/TOK/chatgpt.json');
});

test('getPublicApiBase : retire le suffixe /api/v1 (la route publique vit à la racine)', () => {
  const { getPublicApiBase } = require('../../domains/exports/public-token');
  assert.equal(getPublicApiBase({ API_PUBLIC_URL: 'https://api.feedplug.com/api/v1' }), 'https://api.feedplug.com');
  assert.equal(getPublicApiBase({ API_URL: 'https://x.run.app/' }), 'https://x.run.app');
});

test('publicFeedExtension : json pour chatgpt, csv sinon', () => {
  assert.equal(publicFeedExtension('chatgpt'), 'json');
  assert.equal(publicFeedExtension('gmc'), 'csv');
  assert.equal(publicFeedExtension('meta'), 'csv');
});

// --- Helpers DB avec faux prisma ---
function fakePrisma({ execUpdated = 1, rows = [] } = {}) {
  return {
    calls: [],
    async $executeRawUnsafe(sql, ...params) { this.calls.push({ sql, params }); return execUpdated; },
    async $queryRawUnsafe(sql, ...params) { this.calls.push({ sql, params }); return rows; },
  };
}

test('rotateFeedPublicToken : génère un jeton et scope par accountid (défense en profondeur)', async () => {
  const prisma = fakePrisma({ execUpdated: 1 });
  const res = await rotateFeedPublicToken(prisma, { feedId: 'f1', accountId: 'acc1' });
  assert.ok(res && typeof res.token === 'string' && res.token.length > 20);
  // Le WHERE inclut accountid.
  assert.match(prisma.calls[0].sql, /accountid = \$3/);
  assert.deepEqual(prisma.calls[0].params.slice(1), ['f1', 'acc1']);
});

test('rotate/revoke : feed d\'un autre compte (0 ligne modifiée) → null', async () => {
  const prisma = fakePrisma({ execUpdated: 0 });
  assert.equal(await rotateFeedPublicToken(prisma, { feedId: 'x', accountId: 'other' }), null);
  assert.equal(await revokeFeedPublicToken(prisma, { feedId: 'x', accountId: 'other' }), null);
});

test('revokeFeedPublicToken : met publictoken à NULL', async () => {
  const prisma = fakePrisma({ execUpdated: 1 });
  const res = await revokeFeedPublicToken(prisma, { feedId: 'f1', accountId: 'acc1' });
  assert.deepEqual(res, { revoked: true });
  assert.match(prisma.calls[0].sql, /publictoken = NULL/);
});

test('resolveFeedByPublicToken : jeton inconnu → null', async () => {
  const prisma = fakePrisma({ rows: [] });
  assert.equal(await resolveFeedByPublicToken(prisma, 'inconnu'), null);
  const prisma2 = fakePrisma({ rows: [{ id: 'f1', accountId: 'acc1' }] });
  assert.deepEqual(await resolveFeedByPublicToken(prisma2, 'TOK'), { id: 'f1', accountId: 'acc1' });
});

test('getFeedPublicToken : renvoie le jeton courant ou null', async () => {
  const prisma = fakePrisma({ rows: [{ publicToken: 'ABC' }] });
  assert.deepEqual(await getFeedPublicToken(prisma, { feedId: 'f1', accountId: 'acc1' }), { token: 'ABC' });
  const empty = fakePrisma({ rows: [{ publicToken: null }] });
  assert.deepEqual(await getFeedPublicToken(empty, { feedId: 'f1', accountId: 'acc1' }), { token: null });
});

test('isPublicTokenColumnMissing : détecte la migration 075 non appliquée', () => {
  assert.equal(isPublicTokenColumnMissing(new Error('column "publictoken" does not exist')), true);
  assert.equal(isPublicTokenColumnMissing(new Error('timeout connexion pool')), false);
});
