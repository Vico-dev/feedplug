import { expect, it } from 'vitest';
import { googleSelected, hasRequiredProductFields, productPrice } from './product-state';

it('normalizes imported prices without displaying NaN or treating missing values as zero', () => {
  for (const value of [27, '27.00', '27,00', '27.00 EUR']) expect(productPrice(value)).toBe(27);
  expect(productPrice(0)).toBe(0);
  for (const value of [null, undefined, '', ' ', 'invalid', NaN, Infinity, {}, false]) expect(productPrice(value)).toBeNull();
});
it('uses the same Google selection default as the catalogue and export', () => {
  expect(googleSelected()).toBe(true);
  expect(googleSelected({ google: true })).toBe(true);
  expect(googleSelected({ google: false })).toBe(false);
});
const complete = { title: 'Produit', descriptionText: 'Description', imageUrl: 'https://example.com/image', price: 27, url: 'https://example.com/product', brand: 'Marque', sku: 'sku', customfields: { product_type: 'Beauté' } };
it('checks required fields independently of SEO score, selection or Google acceptance', () => {
  expect(hasRequiredProductFields(complete)).toBe(true);
  expect(hasRequiredProductFields({ ...complete, customfields: { ...complete.customfields, _channelOverrides: { google: false } } })).toBe(true);
  for (const field of ['title', 'descriptionText', 'imageUrl', 'price', 'url', 'brand', 'sku', 'customfields']) expect(hasRequiredProductFields({ ...complete, [field]: null })).toBe(false);
  expect(hasRequiredProductFields({ ...complete, price: NaN })).toBe(false);
  expect(hasRequiredProductFields({ ...complete, gtin: '', mpn: 'MPN', sku: null })).toBe(true);
});
