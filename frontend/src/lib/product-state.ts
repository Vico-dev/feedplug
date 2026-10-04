import { parseProductCustomFields } from './optimized-product-content';

/** Imported monetary strings may include a decimal comma or an ISO currency. */
export function productPrice(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const amount = value.trim().replace(/\s+[A-Z]{3}$/i, '').replace(',', '.');
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(amount)) return null;
  const parsed = Number(amount);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Matches the default used by the catalogue API and Google export. */
export function googleSelected(overrides: Record<string, unknown> = {}): boolean {
  return overrides.google !== false;
}

export function requiredProductFields(item: Record<string, unknown>, category?: string) {
  const fields = parseProductCustomFields(item.customfields ?? item.customFields);
  const text = (...values: unknown[]) => values.some(value => typeof value === 'string' && value.trim().length > 0);
  return [
    { field: 'title', label: 'Titre', ok: text(item.title) },
    { field: 'description', label: 'Description', ok: text(item.descriptionText, item.descriptiontext, item.descriptionHtml, item.descriptionhtml, fields.description) },
    { field: 'image', label: 'Image', ok: text(item.imageUrl, item.imageurl) },
    { field: 'price', label: 'Prix', ok: productPrice(item.price) !== null },
    { field: 'url', label: 'Lien produit', ok: text(item.url, item.link) },
    { field: 'brand', label: 'Marque', ok: text(item.brand) },
    { field: 'product_type', label: 'Catégorie', ok: text(category ?? fields.product_type, category ?? fields.google_product_category, category ?? fields.category) },
    { field: 'sku', label: 'Identifiant (GTIN, MPN ou SKU)', ok: text(item.gtin, item.mpn, item.sku) },
  ];
}

export function hasRequiredProductFields(item: Record<string, unknown>, category?: string): boolean {
  return requiredProductFields(item, category).every(entry => entry.ok);
}
