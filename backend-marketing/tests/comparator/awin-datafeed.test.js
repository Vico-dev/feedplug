'use strict';
const test = require('node:test');
const assert = require('node:assert');
const {
  buildListUrl,
  parseCsvLine,
  isJoined,
  parseDatafeedListCsv,
  resolveCountryCode,
  planAwinSync,
  fetchDatafeedList,
} = require('../../domains/comparator/awin-datafeed');

// En-tête réaliste de la liste de flux AWIN (ordre volontairement "exotique"
// pour vérifier que le parsing se fait bien PAR NOM et non par position).
const HEADER = 'Feed Name,Advertiser ID,Advertiser Name,Primary Region,Membership Status,Feed ID,Language,No of products,URL';
function row(cells) { return cells.join(','); }

test('buildListUrl encode la clé et construit l’URL productdata', () => {
  assert.strictEqual(buildListUrl('abc 123'), 'https://productdata.awin.com/datafeed/list/apikey/abc%20123/');
});

test('parseCsvLine gère guillemets, virgules internes et "" échappé', () => {
  assert.deepStrictEqual(
    parseCsvLine('a,"b,c","d""e",f'),
    ['a', 'b,c', 'd"e', 'f'],
  );
});

test('isJoined reconnaît les statuts joints et rejette le reste', () => {
  for (const s of ['active', 'Active', 'joined', 'yes', 'true', '1']) assert.strictEqual(isJoined(s), true, s);
  for (const s of ['pending', 'notjoined', '', null, 'no', '0']) assert.strictEqual(isJoined(s), false, String(s));
});

test('resolveCountryCode mappe noms de pays et codes ISO2, null sinon', () => {
  assert.strictEqual(resolveCountryCode('France'), 'FR');
  assert.strictEqual(resolveCountryCode('United Kingdom'), 'GB');
  assert.strictEqual(resolveCountryCode('de'), 'DE');
  assert.strictEqual(resolveCountryCode('Espagne inconnue'), null);
  assert.strictEqual(resolveCountryCode(''), null);
});

test('parseDatafeedListCsv normalise les lignes et ignore les vides/sans feedId', () => {
  const csv = [
    HEADER,
    row(['Flux FR', '111', 'Boutique FR', 'France', 'active', '9001', 'French', '4 200', 'https://productdata.awin.com/dl/9001.csv.gz']),
    row(['Flux PENDING', '222', 'Boutique2', 'Germany', 'pending', '9002', 'German', '10', 'https://productdata.awin.com/dl/9002.csv.gz']),
    '',
    row(['Sans feed', '333', 'X', 'France', 'active', '', 'French', '5', 'https://x']),
  ].join('\n');
  const feeds = parseDatafeedListCsv(csv);
  assert.strictEqual(feeds.length, 2); // ligne vide + ligne sans feedId écartées
  assert.deepStrictEqual(feeds[0], {
    feedId: '9001', advertiserId: '111', advertiserName: 'Boutique FR', region: 'France',
    language: 'French', vertical: null, feedName: 'Flux FR', productCount: 4200, currency: null,
    membershipStatus: 'active', joined: true, downloadUrl: 'https://productdata.awin.com/dl/9001.csv.gz',
  });
  assert.strictEqual(feeds[1].joined, false);
});

test('parseDatafeedListCsv renvoie [] si en-tête inconnu ou vide', () => {
  assert.deepStrictEqual(parseDatafeedListCsv(''), []);
  assert.deepStrictEqual(parseDatafeedListCsv('col1,col2\na,b'), []);
});

test('planAwinSync : crée les nouveaux flux joints, ignore non-joints / sans URL / trop petits', () => {
  const feeds = [
    { feedId: '1', advertiserId: '111', advertiserName: 'A', region: 'France', productCount: 500, joined: true, downloadUrl: 'https://f/1' },
    { feedId: '2', advertiserId: '222', advertiserName: 'B', region: 'France', productCount: 500, joined: false, downloadUrl: 'https://f/2' },
    { feedId: '3', advertiserId: '333', advertiserName: 'C', region: 'France', productCount: 500, joined: true, downloadUrl: null },
    { feedId: '4', advertiserId: '444', advertiserName: 'D', region: 'France', productCount: 0, joined: true, downloadUrl: 'https://f/4' },
    { feedId: '5', advertiserId: '555', advertiserName: 'E', region: 'Mars', productCount: 500, joined: true, downloadUrl: 'https://f/5' },
  ];
  const plan = planAwinSync(feeds, [], { minProducts: 1 });
  assert.strictEqual(plan.toCreate.length, 1);
  assert.strictEqual(plan.toCreate[0].feed.advertiserId, '111');
  assert.strictEqual(plan.toCreate[0].countryCode, 'FR');
  const reasons = plan.skipped.map((s) => s.reason).sort();
  assert.deepStrictEqual(reasons, ['no_download_url', 'not_joined', 'too_few_products', 'unresolved_country']);
});

test('planAwinSync : idempotent — inchangé si URL identique, update si URL change', () => {
  const feeds = [
    { feedId: '1', advertiserId: '111', advertiserName: 'A', region: 'France', productCount: 10, joined: true, downloadUrl: 'https://f/NEW' },
    { feedId: '2', advertiserId: '222', advertiserName: 'B', region: 'France', productCount: 10, joined: true, downloadUrl: 'https://f/SAME' },
  ];
  const existing = [
    { id: 's1', advertiserId: '111', countryCode: 'FR', csvUrl: 'https://f/OLD' },
    { id: 's2', advertiserId: '222', countryCode: 'FR', csvUrl: 'https://f/SAME' },
  ];
  const plan = planAwinSync(feeds, existing, {});
  assert.strictEqual(plan.toCreate.length, 0);
  assert.strictEqual(plan.toUpdate.length, 1);
  assert.strictEqual(plan.toUpdate[0].sourceId, 's1');
  assert.strictEqual(plan.skipped.filter((s) => s.reason === 'unchanged').length, 1);
});

test('planAwinSync : filtre par pays autorisé', () => {
  const feeds = [
    { feedId: '1', advertiserId: '111', advertiserName: 'A', region: 'France', productCount: 10, joined: true, downloadUrl: 'https://f/1' },
    { feedId: '2', advertiserId: '222', advertiserName: 'B', region: 'Germany', productCount: 10, joined: true, downloadUrl: 'https://f/2' },
  ];
  const plan = planAwinSync(feeds, [], { countries: ['FR'] });
  assert.strictEqual(plan.toCreate.length, 1);
  assert.strictEqual(plan.toCreate[0].countryCode, 'FR');
  assert.strictEqual(plan.skipped.filter((s) => s.reason === 'country_filtered').length, 1);
});

test('fetchDatafeedList : injecte fetch, parse le CSV, lève si !ok', async () => {
  const okFetch = async (url) => {
    assert.match(url, /datafeed\/list\/apikey\/KEY/);
    return { ok: true, text: async () => `${HEADER}\n${row(['F', '111', 'A', 'France', 'active', '9001', 'French', '5', 'https://f/1'])}` };
  };
  const feeds = await fetchDatafeedList({ apiKey: 'KEY', fetchImpl: okFetch });
  assert.strictEqual(feeds.length, 1);
  assert.strictEqual(feeds[0].advertiserId, '111');

  await assert.rejects(
    () => fetchDatafeedList({ apiKey: 'KEY', fetchImpl: async () => ({ ok: false, status: 403, text: async () => 'forbidden' }) }),
    /AWIN datafeed list 403/,
  );
  await assert.rejects(() => fetchDatafeedList({ apiKey: '' }), /AWIN_DATAFEED_API_KEY requis/);
});
