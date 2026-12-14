const { Readable } = require('node:stream');
const { promisify } = require('node:util');
const { createGunzip, gunzip } = require('node:zlib');
const { safeFetch } = require('./safe-url');

const decompress = promisify(gunzip);
const MiB = 1024 * 1024;
const FEED_LIMITS = { maxBytes: 150 * MiB, maxDecodedBytes: 300 * MiB };
const PREVIEW_LIMITS = { maxBytes: 25 * MiB, maxDecodedBytes: 50 * MiB };
const MAX_IMAGE_BYTES = 16 * MiB;

async function withResponse(url, { timeoutMs = 60_000, headers, fetchImpl = safeFetch }, consume) {
  const signal = AbortSignal.timeout(timeoutMs);
  const response = await fetchImpl(url, { headers, signal });
  try {
    if (!response.ok) {
      throw Object.assign(new Error(`Flux distant injoignable (HTTP ${response.status})`), { remoteStatus: response.status });
    }
    return await consume(response, signal);
  } finally {
    if (response.body && !response.body.locked) void response.body.cancel().catch(() => undefined);
  }
}

async function* cappedChunks(source, maxBytes) {
  let length = 0;
  for await (const chunk of source) {
    length += chunk.byteLength;
    if (length > maxBytes) throw new Error('Flux distant trop volumineux');
    yield chunk;
  }
}

async function downloadBuffer(url, { maxBytes, ...options } = {}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new TypeError('Plafond de téléchargement requis');
  return withResponse(url, options, async (response, signal) => {
    if (Number(response.headers.get('content-length')) > maxBytes) throw new Error('Flux distant trop volumineux');
    const chunks = [];
    if (response.body) {
      const source = Readable.fromWeb(response.body, { signal });
      for await (const chunk of cappedChunks(source, maxBytes)) chunks.push(chunk);
    }
    return { buffer: Buffer.concat(chunks), contentType: response.headers.get('content-type'), signal };
  });
}

async function downloadText(url, { maxDecodedBytes, ...options } = {}) {
  if (!Number.isSafeInteger(maxDecodedBytes) || maxDecodedBytes < 1) throw new TypeError('Plafond de décompression requis');
  const { buffer, signal } = await downloadBuffer(url, options);
  const decoded = buffer[0] === 0x1f && buffer[1] === 0x8b
    ? await decompress(buffer, { maxOutputLength: maxDecodedBytes })
    : buffer;
  signal.throwIfAborted();
  if (decoded.length > maxDecodedBytes) throw new Error('Flux distant décompressé trop volumineux');
  return decoded.toString('utf8');
}

async function downloadFirstLine(url, options = {}) {
  return withResponse(url, options, async (response, signal) => {
    if (!response.body) return '';
    const source = Readable.fromWeb(response.body, { signal });
    const chunks = cappedChunks(source, PREVIEW_LIMITS.maxBytes);
    let prefix = Buffer.alloc(0);
    try {
      while (prefix.length < 2) {
        const { done, value } = await chunks.next();
        if (done) return prefix.toString('utf8');
        prefix = Buffer.concat([prefix, value]);
      }
      const input = Readable.from((async function* () {
        yield prefix;
        yield* chunks;
      })());
      const decoded = prefix[0] === 0x1f && prefix[1] === 0x8b ? input.compose(createGunzip()) : input;
      const line = [];
      let size = 0;
      for await (const chunk of decoded) {
        const newline = chunk.indexOf(10);
        const fragment = newline < 0 ? chunk : chunk.subarray(0, newline);
        size += fragment.length;
        if (size > 256 * 1024) throw new Error('En-têtes du flux trop volumineux');
        line.push(fragment);
        if (newline >= 0) break;
      }
      return Buffer.concat(line).toString('utf8').replace(/\r$/, '');
    } finally {
      source.destroy();
    }
  });
}

module.exports = { downloadBuffer, downloadText, downloadFirstLine, FEED_LIMITS, PREVIEW_LIMITS, MAX_IMAGE_BYTES };
