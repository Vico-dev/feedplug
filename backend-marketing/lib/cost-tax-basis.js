// Source documentation only. Never used to infer or convert tax amounts.
function normalizeCostTaxBasis(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Indication HT/TTC invalide');
  const result = {};
  for (const [key, basis] of Object.entries(value)) {
    if (!['cost_of_goods_sold', 'shipping'].includes(key) || !['HT', 'TTC', 'unknown'].includes(basis)) throw new Error('Indication HT/TTC invalide');
    result[key] = basis;
  }
  return result;
}
module.exports = { normalizeCostTaxBasis };
