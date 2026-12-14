const assert = require('node:assert/strict');
const { gzipSync } = require('node:zlib');
const test = require('node:test');
const { downloadBuffer, downloadFirstLine, downloadText } = require('../../lib/remote-download');

const fixtureUrl = 'https://catalogue.example.test/fixture.csv';

test('borne les octets reçus même sans Content-Length', async () => {
  const fetchImpl = async () => new Response('un,deux,trois');
  await assert.rejects(downloadBuffer(fixtureUrl, { maxBytes: 4, fetchImpl }), /trop volumineux/);
});

test('interrompt une lecture qui ne progresse plus après réception des en-têtes', async () => {
  const keepAlive = setInterval(() => {}, 1_000);
  let cancelled = false;
  try {
    const fetchImpl = async () => new Response(new ReadableStream({ cancel() { cancelled = true; } }));
    await assert.rejects(downloadBuffer(fixtureUrl, { maxBytes: 64, timeoutMs: 25, fetchImpl }), { name: 'AbortError' });
    assert.equal(cancelled, true);
  } finally {
    clearInterval(keepAlive);
  }
});

test('borne la sortie gzip et préserve le contenu d’un flux valide', async () => {
  const text = 'code,nom\n1,Café\n';
  const fetchImpl = async () => new Response(gzipSync(text));
  assert.equal(await downloadText(fixtureUrl, { maxBytes: 128, maxDecodedBytes: 64, fetchImpl }), text);
  await assert.rejects(downloadText(fixtureUrl, { maxBytes: 128, maxDecodedBytes: 4, fetchImpl }), { code: 'ERR_BUFFER_TOO_LARGE' });
});

test('lit la première ligne AWIN sans attendre le reste du flux', async () => {
  let cancelled = false;
  const fetchImpl = async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(Buffer.from('id,titre\r\n1,Café')); },
    cancel() { cancelled = true; },
  }));
  assert.equal(await downloadFirstLine(fixtureUrl, { fetchImpl, timeoutMs: 100 }), 'id,titre');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cancelled, true);
});
