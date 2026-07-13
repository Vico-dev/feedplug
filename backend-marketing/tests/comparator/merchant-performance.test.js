'use strict';
const test = require('node:test');
const assert = require('node:assert');
const {
  resolveWindow,
  withDerivedMetrics,
  summarize,
  getMerchantPerformance,
} = require('../../domains/comparator/merchant-performance');

test('resolveWindow : fenêtre par défaut de 30 j se terminant à `now`', () => {
  const now = Date.parse('2026-07-08T00:00:00.000Z');
  const { start, end } = resolveWindow({}, now);
  assert.strictEqual(end, '2026-07-08T00:00:00.000Z');
  assert.strictEqual(start, '2026-06-08T00:00:00.000Z');
});

test('resolveWindow : `days` explicite et bornes fournies', () => {
  const now = Date.parse('2026-07-08T00:00:00.000Z');
  assert.strictEqual(resolveWindow({ days: 7 }, now).start, '2026-07-01T00:00:00.000Z');
  const w = resolveWindow({ from: '2026-01-01', to: '2026-02-01' }, now);
  assert.strictEqual(w.start, '2026-01-01T00:00:00.000Z');
  assert.strictEqual(w.end, '2026-02-01T00:00:00.000Z');
});

test('withDerivedMetrics : EPC, taux de conversion et de validation', () => {
  const r = withDerivedMetrics({
    merchantname: 'Boutique', clicks: 200, uniquevisitors: 150, signedinclicks: 40,
    conversions: 10, validated: 6, sales: 1000, commission: 50, cashback: 25,
  });
  assert.strictEqual(r.epc, 0.25);            // 50 / 200
  assert.strictEqual(r.conversionRate, 0.05); // 10 / 200
  assert.strictEqual(r.validationRate, 0.6);  // 6 / 10
  assert.strictEqual(r.merchantName, 'Boutique');
});

test('withDerivedMetrics : zéro clic → pas de division par zéro, marchand null → (inconnu)', () => {
  const r = withDerivedMetrics({ merchantname: null, clicks: 0, conversions: 3, commission: 5 });
  assert.strictEqual(r.epc, 0);
  assert.strictEqual(r.conversionRate, 0);
  assert.strictEqual(r.merchantName, '(inconnu)');
});

test('summarize : agrège les totaux et l’EPC global', () => {
  const rows = [
    withDerivedMetrics({ merchantname: 'A', clicks: 100, conversions: 5, commission: 20, cashback: 10, sales: 400 }),
    withDerivedMetrics({ merchantname: 'B', clicks: 100, conversions: 5, commission: 30, cashback: 15, sales: 600 }),
  ];
  const t = summarize(rows);
  assert.strictEqual(t.merchants, 2);
  assert.strictEqual(t.clicks, 200);
  assert.strictEqual(t.commission, 50);
  assert.strictEqual(t.epc, 0.25);            // 50 / 200
  assert.strictEqual(t.conversionRate, 0.05); // 10 / 200
});

test('getMerchantPerformance : passe la fenêtre en params et enrichit les lignes', async () => {
  let capturedParams = null;
  const prisma = {
    async $queryRawUnsafe(sql, ...params) {
      capturedParams = params;
      assert.match(sql, /FULL OUTER JOIN/);
      return [
        { merchantname: 'A', clicks: 100, uniquevisitors: 80, signedinclicks: 20, conversions: 5, validated: 3, sales: 500, commission: 25, cashback: 12.5 },
      ];
    },
  };
  const report = await getMerchantPerformance(prisma, { from: '2026-06-01', to: '2026-07-01' });
  assert.strictEqual(capturedParams[0], '2026-06-01T00:00:00.000Z');
  assert.strictEqual(capturedParams[1], '2026-07-01T00:00:00.000Z');
  assert.strictEqual(report.merchants.length, 1);
  assert.strictEqual(report.merchants[0].epc, 0.25);
  assert.strictEqual(report.total.clicks, 100);
});
