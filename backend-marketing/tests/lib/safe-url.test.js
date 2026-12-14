const test = require('node:test');
const assert = require('node:assert');
const dns = require('node:dns').promises;
const { assertPublicHttpUrl, safeFetch, isPrivateIp } = require('../../lib/safe-url');

test('isPrivateIp bloque loopback / privé / link-local (metadata cloud)', () => {
  assert.strictEqual(isPrivateIp('127.0.0.1'), true);
  assert.strictEqual(isPrivateIp('10.0.0.5'), true);
  assert.strictEqual(isPrivateIp('192.168.1.1'), true);
  assert.strictEqual(isPrivateIp('172.16.0.1'), true);
  assert.strictEqual(isPrivateIp('169.254.169.254'), true); // GCP/AWS metadata
  assert.strictEqual(isPrivateIp('::1'), true);
  // Public : autorisé.
  assert.strictEqual(isPrivateIp('8.8.8.8'), false);
});

test('assertPublicHttpUrl rejette les schémas et hôtes internes (SSRF ingestion CSV)', async () => {
  await assert.rejects(() => assertPublicHttpUrl('file:///etc/passwd'), /Schéma/);
  await assert.rejects(() => assertPublicHttpUrl('http://127.0.0.1:5432/'), /IP non autorisée/);
  await assert.rejects(() => assertPublicHttpUrl('http://169.254.169.254/computeMetadata/v1/'), /IP non autorisée/);
  await assert.rejects(() => assertPublicHttpUrl('http://10.0.0.1/feed.csv'), /IP non autorisée/);
  await assert.rejects(() => assertPublicHttpUrl('gopher://x'), /Schéma/);
});

test('assertPublicHttpUrl accepte une IP publique littérale', async () => {
  const parsed = await assertPublicHttpUrl('http://8.8.8.8/feed.csv');
  assert.strictEqual(parsed.hostname, '8.8.8.8');
});

test('valide toutes les adresses DNS dans la réponse du résolveur', async (context) => {
  const resolver = context.mock.method(dns, 'lookup', async () => [
    { address: '8.8.8.8', family: 4 }, { address: '10.0.0.1', family: 4 },
  ]);
  await assert.rejects(() => assertPublicHttpUrl('https://catalogue.example.test'), /adresse interne/);
  assert.deepEqual(resolver.mock.calls[0].arguments, ['catalogue.example.test', { all: true }]);
});

test('suit les redirections de flux sans transmettre une session au nouvel hôte', async (context) => {
  const requests = [];
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url: url.href, auth: options.headers.get('authorization'), accept: options.headers.get('accept') });
    assert.equal(options.redirect, 'manual');
    assert(options.dispatcher);
    return requests.length === 1
      ? new Response(null, { status: 302, headers: { location: 'https://storage.example.test/feed' } })
      : new Response('hello');
  });
  const response = await safeFetch('https://catalogue.example.test/feed', { headers: { Authorization: 'fixture', Accept: 'text/csv' } });
  assert.equal(await response.text(), 'hello');
  assert.deepEqual(requests, [
    { url: 'https://catalogue.example.test/feed', auth: 'fixture', accept: 'text/csv' },
    { url: 'https://storage.example.test/feed', auth: null, accept: 'text/csv' },
  ]);
});
