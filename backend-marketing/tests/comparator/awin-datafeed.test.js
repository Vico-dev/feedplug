const test = require('node:test');
const assert = require('node:assert/strict');
const { gzipSync } = require('node:zlib');
const { parseImportedInventory } = require('../../ingestion/product-validation');
const {
  buildMappingFromHeaders, fetchDatafeedList, fetchFeedHeaders, planAwinSync,
} = require('../../domains/comparator/awin-datafeed');

test('la découverte Awin déduplique les marchands par pays et prépare uniquement les flux joints', async () => {
  const csv = [
    'Feed ID,Advertiser ID,Advertiser Name,Region,Membership Status,No of Products,Datafeed Format,URL',
    '1,19,"Synthetic, merchant",France,joined,10,Awin,https://productdata.awin.com/test',
    '2,19,"Synthetic, merchant",France,joined,10,Google,https://productdata.awin.com/test-alt',
    '3,27,Other merchant,France,pending,10,Awin,https://productdata.awin.com/other-test',
  ].join('\n');
  const feeds = await fetchDatafeedList({
    apiKey: 'fixture-key',
    publisherId: '123',
    fetchImpl: async (url) => {
      assert.equal(new URL(url).pathname, '/productdata-darwin-download/publisher/123/fixture-key/1/feedList');
      return new Response(csv);
    },
  });
  const result = planAwinSync(feeds, [], { countries: ['FR'] });
  assert.equal(result.toCreate.length, 1);
  assert.equal(result.toCreate[0].name, 'Synthetic, merchant');
  assert.equal(result.toCreate[0].countryCode, 'FR');
  assert.deepEqual(result.skipped.map(item => item.reason), ['duplicate_merchant_country', 'not_joined']);
  assert.equal(planAwinSync(feeds, [{
    id: 'existing-fixture', advertiserId: '19', countryCode: 'FR', csvUrl: result.toCreate[0].csvUrl,
  }]).toCreate.length, 0);
});

test('la lecture des en-têtes gzip identifie les champs du format Google ou Awin', async () => {
  const data = gzipSync(Buffer.from('\uFEFFid;title;link;price;gtin;availability\n1;Sample;https://shop.example.test/p/1;12;1000000000001;out of stock'));
  const headers = await fetchFeedHeaders({
    csvUrl: 'https://productdata.awin.com/fixture',
    fetchImpl: async () => new Response(data),
  });
  assert.deepEqual(Object.entries(buildMappingFromHeaders(headers)).sort(), Object.entries({
    sku: 'id', title: 'title', url: 'link', price: 'price', gtin: 'gtin', inventory: 'availability',
  }).sort());
  assert.deepEqual(buildMappingFromHeaders(['merchant_product_id', 'product_name', 'search_price', 'ean']), {
    sku: 'merchant_product_id', title: 'product_name', price: 'search_price', gtin: 'ean',
  });
});

test('un stock Awin ou Google en texte n’est pas écrit comme un entier invalide', () => {
  assert.equal(parseImportedInventory('out of stock'), 0);
  assert.equal(parseImportedInventory('in_stock'), 1);
  assert.equal(parseImportedInventory('0'), 0);
  assert.equal(parseImportedInventory('35'), 35);
  assert.equal(parseImportedInventory('not specified'), null);
});
