import { parseProductCustomFields } from './optimized-product-content';

const aliases: Record<string, string> = {
  description: 'descriptionText', link: 'url', image_link: 'imageUrl',
  imageurl: 'imageUrl', descriptiontext: 'descriptionText', descriptionhtml: 'descriptionHtml',
  quantity: 'inventory', googleProductCategory: 'google_product_category', productType: 'product_type',
};
const columns = new Set(['title', 'descriptionText', 'descriptionHtml', 'url', 'imageUrl', 'brand', 'sku', 'price', 'currency', 'inventory', 'gtin', 'mpn', 'condition']);
export function editableProductKey(key: string) { return aliases[key] ?? key; }
export function canEditProductField(key: string) {
  return /^[a-z][a-z0-9_]*$/i.test(key) && !/^(id|feedid|accountid|originid|createdat|updatedat|customfields|optimized|constructor|prototype)$/i.test(key) && !/^optimized/i.test(key);
}
export function setProductField(draft: Record<string, unknown>, key: string, value: unknown) {
  const canonical = editableProductKey(key);
  if (columns.has(canonical)) return { ...draft, [canonical]: value };
  const customfields = { ...parseProductCustomFields(draft.customfields ?? draft.customFields), [canonical]: value };
  return { ...draft, [canonical]: value, customfields, customFields: customfields };
}
export function productEditPayload(original: Record<string, unknown>, draft: Record<string, unknown>, latestCustomFields?: unknown) {
  const payload: Record<string, unknown> = {};
  for (const key of [...columns, 'google_product_category', 'product_type', 'availability']) {
    if (draft[key] !== undefined && draft[key] !== original[key]) payload[key] = draft[key];
  }
  const before = parseProductCustomFields(original.customfields ?? original.customFields);
  const after = parseProductCustomFields(draft.customfields ?? draft.customFields);
  const changed = Object.keys(after).filter(key => canEditProductField(key) && JSON.stringify(after[key]) !== JSON.stringify(before[key]));
  if (changed.length) {
    payload.customfields = { ...parseProductCustomFields(latestCustomFields ?? before) };
    for (const key of changed) (payload.customfields as Record<string, unknown>)[key] = after[key];
  }
  return payload;
}
