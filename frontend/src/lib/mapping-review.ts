// Preview validation is advisory: it never rewrites imported values.
export function mappedPreview(rows: Record<string, unknown>[], mapping: Record<string, string>) {
  return rows.map(row => Object.fromEntries(Object.entries(mapping).filter(([, column]) => column).map(([key, column]) => [key, row[column] ?? ''])));
}
function amount(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim().replace(/\s*[A-Z]{3}$/i, '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}
const empty = (value: unknown) => value == null || String(value).trim() === '';
export function reviewMapping(rows: Record<string, unknown>[], mapping: Record<string, string>) {
  const issues: { row: number; message: string }[] = [];
  const seen = new Set<string>();
  mappedPreview(rows, mapping).forEach((row, index) => {
    const add = (message: string) => issues.push({ row: index + 1, message });
    if (mapping.title && empty(row.title)) add('Titre manquant');
    for (const key of ['price', 'sale_price', 'cost_of_goods_sold']) {
      if (!mapping[key]) continue;
      const label = key === 'price' ? 'Prix' : key === 'sale_price' ? 'Prix promotionnel' : 'Coût des marchandises';
      if (empty(row[key])) { if (key === 'price') add(`${label} manquant`); continue; }
      const n = amount(row[key]);
      if (n === null || n < 0) add(`${label} à vérifier : montant illisible ou négatif`);
    }
    const price = amount(row.price), sale = amount(row.sale_price);
    if (price !== null && sale !== null && sale > price) add('Prix promotionnel supérieur au prix normal');
    for (const key of ['link', 'image_link']) {
      if (!mapping[key]) continue;
      const label = key === 'link' ? 'URL produit' : 'URL image';
      if (empty(row[key])) { add(`${label} manquante`); continue; }
      try { const url = new URL(String(row[key])); if (!['http:', 'https:'].includes(url.protocol)) throw new Error(); }
      catch { add(`${label} invalide`); }
    }
    const id = row.id ?? row.sku;
    if (mapping.id || mapping.sku) {
      if (empty(id)) add('Identifiant manquant');
      else if (seen.has(String(id))) add('Identifiant répété dans cet échantillon');
      else seen.add(String(id));
    }
  });
  return issues;
}
