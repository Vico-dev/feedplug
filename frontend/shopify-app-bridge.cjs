/* eslint-disable @typescript-eslint/no-require-imports */
const HEAD_LIMIT = 8192;
const HEAD_OPEN = /^<!doctype html>\s*<html\b[^>]*>\s*<head\b[^>]*>/i;
const BRIDGE_URL = 'https://cdn.shopify.com/shopifycloud/app-bridge.js';

function serveShopifyAppBridge(req, res, pathname, apiKey) {
  if (!apiKey || req.method !== 'GET' || req.headers.rsc === '1' ||
      !/^\/embedded(?:\/|$)/.test(pathname)) return;

  // Next emits its bootstrap scripts before the app layout. Insert the Shopify
  // preamble in the response stream to keep it ahead of all scripts.
  req.headers['accept-encoding'] = 'identity';
  delete req.headers['if-none-match'];
  delete req.headers['if-modified-since'];
  const escapedKey = apiKey.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  const preamble = Buffer.from(`<meta name="shopify-api-key" content="${escapedKey}"><script src="${BRIDGE_URL}"></script>`);

  const writeHead = res.writeHead.bind(res);
  const write = res.write.bind(res);
  const end = res.end.bind(res);
  let pending = Buffer.alloc(0);
  let headProcessed = false;

  function isDocument(statusCode) {
    return statusCode === 200 && /^text\/html\b/i.test(res.getHeader('Content-Type') || '') &&
      (!res.hasHeader('Content-Encoding') || res.getHeader('Content-Encoding') === 'identity');
  }

  res.writeHead = (statusCode, ...args) => {
    if (isDocument(statusCode)) {
      res.removeHeader('Content-Length');
      res.removeHeader('ETag');
    }
    return writeHead(statusCode, ...args);
  };

  function insertHead(chunk, encoding, final = false) {
    if (headProcessed || !isDocument(res.statusCode)) return chunk;
    const bytes = typeof chunk === 'string' ? Buffer.from(chunk, encoding) : chunk;
    const body = pending.length ? Buffer.concat([pending, bytes]) : bytes;
    const head = body.subarray(0, HEAD_LIMIT).toString('latin1').match(HEAD_OPEN);
    if (!head && !final && body.length < HEAD_LIMIT) {
      pending = body;
      return null;
    }
    headProcessed = true;
    pending = Buffer.alloc(0);
    if (!head) return body;
    const offset = head[0].length;
    return Buffer.concat([body.subarray(0, offset), preamble, body.subarray(offset)]);
  }

  res.write = (chunk, encoding, callback) => {
    if (typeof encoding === 'function') [encoding, callback] = [undefined, encoding];
    const output = insertHead(chunk, encoding);
    if (output !== null) return write(output, encoding, callback);
    if (callback) process.nextTick(callback);
    return true;
  };

  res.end = (chunk, encoding, callback) => {
    if (typeof chunk === 'function') [chunk, callback] = [undefined, chunk];
    if (typeof encoding === 'function') [encoding, callback] = [undefined, encoding];
    return end(insertHead(chunk ?? Buffer.alloc(0), encoding, true), encoding, callback);
  };
}

module.exports = { serveShopifyAppBridge };
