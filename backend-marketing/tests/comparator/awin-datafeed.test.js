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
// En-tête RÉEL d'AWIN (relevé sur un vrai feedList le 14/07/2026).
const HEADER = 'Advertiser ID,Advertiser Name,Primary Region,Membership Status,Datafeed Format,Feed ID,Feed Name,Language,Vertical,Last Imported,Last Checked,No of products,URL';
function row(cells) { return cells.join(','); }

// Format « darwin », vérifié contre une vraie URL AWIN. L'ancien format documenté
// (productdata.awin.com/datafeed/list/apikey/…) renvoie 404 : ne pas y revenir.
test('buildListUrl : format darwin (publisherId + clé dans le chemin)', () => {
  assert.strictEqual(
    buildListUrl('abc123', '1927579'),
    'https://ui.awin.com/productdata-darwin-download/publisher/1927579/abc123/1/feedList',
  );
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
    row(['111', 'Boutique FR', 'FR', 'active', 'Awin', '9001', 'Flux FR', 'French', 'Retail', 'd', 'd', '4200', 'https://productdata.awin.com/dl/9001.csv.gz']),
    row(['222', 'Boutique2', 'DE', 'Not Joined', 'Google', '9002', 'Flux2', 'German', 'Retail', 'd', 'd', '10', 'https://productdata.awin.com/dl/9002.csv.gz']),
    '',
    row(['333', 'X', 'FR', 'active', 'Awin', '', 'Sans feed', 'French', 'Retail', 'd', 'd', '5', 'https://x']),
  ].join('\n');
  const feeds = parseDatafeedListCsv(csv);
  assert.strictEqual(feeds.length, 2); // ligne vide + ligne sans feedId écartées
  assert.strictEqual(feeds[0].feedId, '9001');
  assert.strictEqual(feeds[0].advertiserId, '111');
  assert.strictEqual(feeds[0].region, 'FR');
  assert.strictEqual(feeds[0].productCount, 4200);
  assert.strictEqual(feeds[0].joined, true);
  assert.strictEqual(feeds[0].format, 'Awin'); // détermine le mapping à appliquer
  assert.strictEqual(feeds[0].downloadUrl, 'https://productdata.awin.com/dl/9001.csv.gz');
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
    assert.match(url, /publisher\/1927579\/KEY\/1\/feedList/);
    return { ok: true, text: async () => `${HEADER}\n${row(['111', 'A', 'FR', 'active', 'Awin', '9001', 'F', 'French', 'Retail', 'd', 'd', '5', 'https://f/1'])}` };
  };
  const feeds = await fetchDatafeedList({ apiKey: 'KEY', publisherId: '1927579', fetchImpl: okFetch });
  assert.strictEqual(feeds.length, 1);
  assert.strictEqual(feeds[0].advertiserId, '111');

  await assert.rejects(
    () => fetchDatafeedList({ apiKey: 'KEY', publisherId: '1', fetchImpl: async () => ({ ok: false, status: 403, text: async () => 'forbidden' }) }),
    /AWIN datafeed list 403/,
  );
  await assert.rejects(() => fetchDatafeedList({ apiKey: '' }), /AWIN_DATAFEED_API_KEY requis/);
  await assert.rejects(() => fetchDatafeedList({ apiKey: 'K' }), /COMPARATOR_PUBLISHER_ID requis/);
});
