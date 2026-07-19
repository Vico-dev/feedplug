const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const {
  detectDelimiter,
  buildMappingFromHeaders,
  fetchFeedHeaders,
} = require('../../domains/comparator/awin-datafeed');

// En-têtes réels observés en prod le 18/07/2026 (extraits).
const HEADERS_AWIN_STYLE = ['data_feed_id', 'merchant_id', 'merchant_name', 'aw_product_id', 'aw_deep_link', 'merchant_product_id', 'ean', 'mpn', 'product_name', 'merchant_image_url', 'currency', 'search_price', 'store_price', 'in_stock', 'product_price_old'];
const HEADERS_GOOGLE_STYLE = ['advertiser_id', 'advertiser_name', 'id', 'title', 'link', 'image_link', 'gtin', 'mpn', 'brand', 'availability', 'price', 'sale_price', 'aw_deep_link'];

test('buildMappingFromHeaders : dialecte awin (product_name/ean/search_price)', () => {
  const m = buildMappingFromHeaders(HEADERS_AWIN_STYLE);
  assert.equal(m.title, 'product_name');
  assert.equal(m.gtin, 'ean');
  assert.equal(m.price, 'search_price');
  assert.equal(m.rrp_price, 'product_price_old');
  assert.equal(m.sku, 'merchant_product_id');
  assert.equal(m.url, 'aw_deep_link');
});

test('buildMappingFromHeaders : dialecte google (title/gtin/price) — sale_price JAMAIS pris comme rrp', () => {
  const m = buildMappingFromHeaders(HEADERS_GOOGLE_STYLE);
  assert.equal(m.title, 'title');
  assert.equal(m.gtin, 'gtin');
  assert.equal(m.price, 'price');
  assert.equal(m.url, 'aw_deep_link');
  // sale_price est un prix promo, pas une référence.
  assert.equal(m.rrp_price, undefined);
});

test('buildMappingFromHeaders : aucune clé mappée vers une colonne absente (bug d\'origine)', () => {
  const m = buildMappingFromHeaders(['data_feed_id', 'foo', 'bar']);
  // Rien d'inventé : pas de title/product_name → pas de clé title du tout.
  assert.equal(m.title, undefined);
  assert.equal(m.gtin, undefined);
  for (const source of Object.values(m)) {
    assert.ok(['data_feed_id', 'foo', 'bar'].includes(source));
  }
});

test('detectDelimiter : virgule, point-virgule, tabulation', () => {
  assert.equal(detectDelimiter('a,b,c,d'), ',');
  assert.equal(detectDelimiter('a;b;c;d'), ';');
  assert.equal(detectDelimiter('a\tb\tc\td'), '\t');
});

test('fetchFeedHeaders : gzip + BOM + guillemets, via fetchImpl injecté', async () => {
  const csv = '﻿"data_feed_id","product_name","ean"\n1,"Truc",123\n';
  const gz = zlib.gzipSync(Buffer.from(csv));
  const fetchImpl = async () => ({ ok: true, arrayBuffer: async () => gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.byteLength) });
  const headers = await fetchFeedHeaders({ csvUrl: 'https://productdata.awin.com/x', fetchImpl });
  assert.deepEqual(headers, ['data_feed_id', 'product_name', 'ean']);
});

test('fetchFeedHeaders : HTTP non-2xx -> erreur explicite', async () => {
  const fetchImpl = async () => ({ ok: false, status: 403 });
  await assert.rejects(
    () => fetchFeedHeaders({ csvUrl: 'https://productdata.awin.com/x', fetchImpl }),
    /HTTP 403/,
  );
});
