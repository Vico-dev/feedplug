const test = require('node:test');
const assert = require('node:assert/strict');
const { getDashboardAverageScore } = require('../../domains/scoring/dashboard-average');
const { calculateTitleScore } = require('../../optimization/title-optimizer');
const { calculateDescriptionScore } = require('../../optimization/description-optimizer');
const scoring = { calculateTitleScore, calculateDescriptionScore };

function legacyAverage(items) {
  const sum = items.reduce((total, item) => {
    const cf = item.customfields || {};
    const tech = (item.gtin || cf.gtin ? 30 : 0) + (item.mpn || cf.mpn ? 20 : 0)
      + (cf.google_product_category ? 30 : 0) + (item.brand ? 20 : 0);
    return total + Math.round(calculateTitleScore(item.title || '', item) * .30
      + calculateDescriptionScore(item.descriptiontext || '', item) * .25
      + (item.imageurl ? 60 : 0) * .25 + tech * .20);
  }, 0);
  return items.length ? Math.round(sum / items.length) : 0;
}

for (const count of [0, 1, 2000, 7859]) {
  test(`keeps the exact dashboard average across ${count} products with bounded reads`, async () => {
    const items = Array.from({ length: count }, (_, i) => ({
      id: String(i).padStart(6, '0'),
      title: i % 3 ? 'Marque Pull coton rouge femme taille M pour toutes les saisons' : '',
      descriptiontext: i % 2 ? 'Marque présente un pull rouge en coton. Confortable et pratique.\n\n• Entretien facile\n• Taille M\n• Coupe femme' : '',
      imageurl: i % 4 ? 'https://example.com/image.jpg' : null,
      brand: i % 2 ? 'Marque' : null,
      gtin: i % 5 ? '1234567890123' : null,
      customfields: { brand: 'Marque', color: 'rouge', size: 'M', material: 'coton', gender: 'femme', product_type: 'pull', mpn: 'pull-M', google_product_category: i % 2 ? 'Apparel' : null },
    }));
    let reads = 0;
    const seen = [];
    const prisma = { $queryRawUnsafe: async (sql, account, cursor, limit) => {
      assert.equal(account, 'account-a');
      assert.match(sql, /f.accountid = \$1::text AND i.sourceactive = true/);
      assert.doesNotMatch(sql, /OFFSET/);
      assert.match(sql, /jsonb_build_object/);
      assert.equal(limit, 2000);
      reads++;
      const batch = items.filter(item => cursor === null || item.id > cursor).slice(0, limit);
      seen.push(...batch.map(item => item.id));
      return batch;
    } };
    assert.equal(await getDashboardAverageScore(prisma, 'account-a', scoring), legacyAverage(items));
    assert.deepEqual(seen, items.map(item => item.id));
    assert.equal(reads, Math.floor(count / 2000) + 1);
  });
}

test('propagates database failures instead of returning a partial score', async () => {
  await assert.rejects(getDashboardAverageScore({ $queryRawUnsafe: async () => { throw new Error('database unavailable'); } }, 'a', scoring), /database unavailable/);
});
