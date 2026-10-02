const choices = {
  smartView: ['all', 'to_fix', 'to_optimize', 'ready_google', 'google_off', 'missing_category', 'missing_brand', 'missing_image', 'missing_identifier', 'weak_title', 'thin_description', 'missing_price'],
  image: ['all', 'with', 'without'], optimized: ['all', 'optimized', 'not_optimized'],
  channel: ['all', 'google_on', 'google_off'], stock: ['all', 'in_stock', 'out_of_stock'],
  sort: ['date_desc', 'date_asc', 'title_asc', 'title_desc', 'price_asc', 'price_desc'],
} as const;
export function readCatalogueContext(search: string) {
  const params = new URLSearchParams(search);
  function choice<K extends keyof typeof choices>(key: K): (typeof choices)[K][number] {
    const value = params.get(key);
    return (choices[key] as readonly string[]).includes(value || '') ? value as (typeof choices)[K][number] : choices[key][0];
  }
  return {
    feed: params.get('feed'), q: params.get('q') || '', destination: params.get('destination') || 'all',
    smartView: choice('smartView'), image: choice('image'), optimized: choice('optimized'), channel: choice('channel'), stock: choice('stock'), sort: choice('sort'),
    brand: params.get('brand') || 'all', category: params.get('category') || 'all', source: params.get('source') || 'all', recent: params.get('recent') === 'true',
    limit: Math.min(2000, Math.max(50, Math.floor(Number(params.get('limit'))) || 50)),
  };
}
export type CatalogueContext = ReturnType<typeof readCatalogueContext>;
export function catalogueContextHref(prefix: string, context: CatalogueContext) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(context)) {
    if (value !== null && value !== '' && (value !== 'all' || key === 'smartView') && value !== false && !(key === 'sort' && value === 'date_desc')) params.set(key, String(value));
  }
  return `${prefix}/catalogue?${params}`;
}
export function safeCatalogueReturn(saved: unknown, prefix: string): string | null {
  if (typeof saved !== 'string') return null;
  const path = `${prefix}/catalogue`;
  return saved === path || saved.startsWith(`${path}?`) ? saved : null;
}
