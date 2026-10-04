'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  descriptionSql,
  missingRequiredOutputSql,
  hasRequiredOutputFields,
} = require('../../lib/catalogue-readiness');

function validItem(overrides = {}) {
  return {
    title: 'Produit',
    descriptionText: 'Description',
    imageUrl: 'https://example.test/image.jpg',
    price: 20,
    url: 'https://example.test/produit',
    brand: 'Marque',
    sku: 'SKU-1',
    customfields: { google_product_category: 'Apparel' },
    ...overrides,
  };
}

test('la préparation catalogue reconnaît une description historique dans customfields', () => {
  const item = validItem({ descriptionText: null, customfields: { description: 'Description historique', category: 'Catégorie' } });
  assert.equal(hasRequiredOutputFields(item), true);
  assert.match(descriptionSql(), /customfields->>'description'/);
});

test('la préparation catalogue exige les mêmes champs de sortie que l’audit', () => {
  for (const [field, value] of [
    ['descriptionText', ''], ['imageUrl', ''], ['price', null], ['url', ''], ['brand', ''], ['sku', ''],
  ]) {
    assert.equal(hasRequiredOutputFields(validItem({ [field]: value })), false, `${field} doit bloquer`);
  }
  assert.match(missingRequiredOutputSql(), /description/);
  assert.match(missingRequiredOutputSql(), /price IS NULL/);
  assert.match(missingRequiredOutputSql(), /BTRIM\(sku\)/);
});

test('les champs historiques vides utilisent les mêmes replis que les compteurs SQL', () => {
  assert.equal(hasRequiredOutputFields(validItem({
    descriptionText: '', descriptionHtml: 'Description HTML', gtin: '', mpn: '',
    customfields: { product_type: ' ', google_product_category: 'Beauté' },
  })), true);
});
