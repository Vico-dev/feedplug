const test = require('node:test');
const assert = require('node:assert/strict');

const {
  fetchAggregateProductStatuses,
  summarizeAggregateProductStatuses,
} = require('../../domains/gmc/status');

test('summarizeAggregateProductStatuses garde Shopping Ads et expose les problèmes principaux', () => {
  const summary = summarizeAggregateProductStatuses([
    {
      reportingContext: 'SHOPPING_ADS',
      country: 'fr',
      stats: { activeCount: '8', pendingCount: '1', disapprovedCount: '2', expiringCount: '3' },
      itemLevelIssues: [
        { code: 'missing_gtin', severity: 'DEMOTED', description: 'GTIN manquant', productCount: '4' },
        { code: 'invalid_price', severity: 'DISAPPROVED', description: 'Prix invalide', productCount: '2' },
      ],
    },
    { reportingContext: 'FREE_LISTINGS', country: 'FR', stats: { activeCount: '99' } },
  ]);

  assert.equal(summary.available, true);
  assert.equal(summary.countries.length, 1);
  assert.equal(summary.countries[0].countryCode, 'FR');
  assert.equal(summary.countries[0].active, 8);
  assert.equal(summary.countries[0].pending, 1);
  assert.equal(summary.countries[0].disapproved, 2);
  assert.equal(summary.countries[0].expiring, 3);
  assert.equal(summary.countries[0].total, 11);
  assert.equal(summary.countries[0].issues[0].code, 'missing_gtin');
  assert.equal(summary.countries[0].issues[0].productCount, 4);
});

test('fetchAggregateProductStatuses suit la pagination Merchant API', async () => {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options });
    const secondPage = url.includes('pageToken=next-1');
    return {
      ok: true,
      status: 200,
      async json() {
        return secondPage
          ? { aggregateProductStatuses: [{ country: 'DE' }] }
          : { aggregateProductStatuses: [{ country: 'FR' }], nextPageToken: 'next-1' };
      },
    };
  };

  const result = await fetchAggregateProductStatuses({ fetch, merchantId: '123', accessToken: 'secret-token' });

  assert.equal(result.rows.length, 2);
  assert.equal(result.pages, 2);
  assert.equal(result.partial, false);
  assert.match(calls[0].url, /issueresolution\/v1\/accounts\/123\/aggregateProductStatuses\?pageSize=250/);
  assert.match(calls[1].url, /pageToken=next-1/);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer secret-token');
});

test('fetchAggregateProductStatuses remonte le statut HTTP pour rafraîchir OAuth', async () => {
  await assert.rejects(
    () => fetchAggregateProductStatuses({
      fetch: async () => ({ ok: false, status: 401 }),
      merchantId: '123',
      accessToken: 'expired',
    }),
    (error) => error.statusCode === 401 && /HTTP 401/.test(error.message)
  );
});
