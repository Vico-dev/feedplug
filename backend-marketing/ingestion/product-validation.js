function parseImportedPrice(value) {
  if (value == null || !['string', 'number'].includes(typeof value)) return null;
  const amount = String(value).trim().replace(/\s+[A-Z]{3}$/i, '').replace(',', '.');
  if (!/^\+?\d+(?:\.\d+)?$/.test(amount)) return null;
  const number = Number(amount);
  return Number.isFinite(number) ? number : null;
}
function parseImportedInventory(value) {
  const stock = String(value ?? '').trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (['true', 'yes', 'in stock', 'instock', 'available'].includes(stock)) return 1;
  if (['false', 'no', 'out of stock', 'outofstock', 'unavailable', 'preorder', 'backorder'].includes(stock)) return 0;
  if (!/^\+?\d+(?:\.0+)?$/.test(stock)) return null;
  const quantity = Number(stock);
  return Number.isSafeInteger(quantity) && quantity <= 2147483647 ? quantity : null;
}

// Inspect source values before enrichment, without inventing replacement values.
function inspectImportedProduct(item) {
  const issues = [];
  const missing = value => value == null || String(value).trim() === '';
  for (const [field, value, label] of [['title', item.title, 'Titre'], ['price', item.price, 'Prix'], ['url', item.url, 'Lien produit'], ['imageUrl', item.imageUrl, 'Image']]) {
    if (missing(value)) issues.push({ field, message: `${label} absent du flux.` });
  }
  if (!missing(item.price)) {
    if (parseImportedPrice(item.price) === null) {
      issues.push({ field: 'price', message: 'Prix illisible, négatif ou au format ambigu dans le flux. Vérifiez la valeur source.' });
    }
  }
  for (const [field, value] of [['url', item.url], ['imageUrl', item.imageUrl]]) {
    if (missing(value)) continue;
    try { const parsed = new URL(String(value)); if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error(); }
    catch { issues.push({ field, message: `${field === 'url' ? 'Lien produit' : 'Adresse de l’image'} invalide dans le flux.` }); }
  }
  return issues;
}
module.exports = { inspectImportedProduct, parseImportedPrice, parseImportedInventory };
