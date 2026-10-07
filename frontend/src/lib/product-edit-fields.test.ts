import { expect, it } from 'vitest';
import { canEditProductField, productEditPayload, setProductField } from './product-edit-fields';
it('routes mapped aliases to persisted columns and extra attributes to customfields', () => {
  expect(setProductField({}, 'image_link', 'image.jpg')).toEqual({ imageUrl: 'image.jpg' });
  expect(setProductField({}, 'color', 'bleu').customfields).toEqual({ color: 'bleu' });
});
it('preserves newer AI and activation data when adding or clearing custom attributes', () => {
  const original = { title: 'Titre', customfields: { color: 'bleu', optimized: { gmc: { title: 'Ancien' } } } };
  const draft = setProductField(setProductField(original, 'color', ''), 'collection', 'été');
  const latest = { color: 'bleu', optimized: { gmc: { title: 'Nouveau' } }, _channelOverrides: { google: false } };
  expect(productEditPayload(original, draft, latest)).toEqual({ customfields: { ...latest, color: '', collection: 'été' } });
});
it('sends only changed standard fields, retaining zero and avoiding stale custom metadata', () => {
  const original = { title: 'Titre', price: 27, customfields: { optimized: {} } };
  expect(productEditPayload(original, { ...original, price: 0 })).toEqual({ price: 0 });
});
it('does not allow internal metadata or prototype keys as custom fields', () => {
  for (const key of ['_channelOverrides', 'optimized', 'optimized_title', '__proto__', 'constructor', 'id', 'feedId']) expect(canEditProductField(key)).toBe(false);
  expect(canEditProductField('collection')).toBe(true);
});
