import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ get: vi.fn(), router: { push: vi.fn() } }));
vi.mock('next/navigation', () => ({ usePathname: () => '/catalogue', useRouter: () => mocks.router }));
vi.mock('next-intl', () => ({ useLocale: () => 'fr', useTranslations: () => (key: string) => key }));
vi.mock('@/lib/api', () => ({ apiClient: { get: mocks.get } }));
vi.mock('@/lib/services/markets.service', () => ({ getMarkets: async () => [] }));
import { CatalogueWorkbench } from './catalogue-workbench';
let root: Root;
let container: HTMLDivElement;
const feeds = [{ id: 'feed-a', name: 'Catalogue A' }, { id: 'feed-b', name: 'Catalogue B' }];
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  window.localStorage.clear(); window.sessionStorage.clear();
  window.history.replaceState(null, '', '/catalogue?feed=feed-a&fromFeed=feed-a');
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  window.scrollTo = vi.fn();
  mocks.get.mockImplementation(async (url: string) => {
    if (url === '/ingestion/feeds') return { data: feeds };
    if (url.includes('/items?')) return { data: { items: [{ id: 'product-a', title: 'Produit test', price: 10, customfields: {} }], total: 1 } };
    return { data: null };
  });
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); });
async function render() { await act(async () => { root.render(<CatalogueWorkbench />); }); }
function button(text: string) { return Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === text)!; }
const scoreCalls = () => mocks.get.mock.calls.filter(([url]) => String(url).includes('/catalogue/score'));
it('loads the score once per feed, not again for table filters or sorting', async () => {
  await render();
  expect(scoreCalls()).toHaveLength(1);
  await act(async () => { const view = container.querySelector('select[aria-label="Autres vues"]') as HTMLSelectElement; view.value = 'missing_image'; view.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(mocks.get.mock.calls.some(([url]) => String(url).includes('smartView=missing_image'))).toBe(true);
  expect(scoreCalls()).toHaveLength(1);
  const selects = Array.from(container.querySelectorAll('select'));
  const sortSelect = selects.find(s => Array.from(s.options).some(o => o.value === 'price_asc'))!;
  await act(async () => { sortSelect.value = 'price_asc'; sortSelect.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(scoreCalls()).toHaveLength(1);
  const feedSelect = selects.find(s => Array.from(s.options).some(o => o.value === 'feed-b'))!;
  await act(async () => { feedSelect.value = 'feed-b'; feedSelect.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(scoreCalls().map(([url]) => url)).toEqual(['/ingestion/catalogue/score?feedId=feed-a', '/ingestion/catalogue/score?feedId=feed-b']);
});
it('opens products with client navigation and preserves their originating feed', async () => {
  await render();
  await act(async () => button('Produit test').click());
  expect(mocks.router.push).toHaveBeenCalledWith('/catalogue/product-a?fromFeed=feed-a');
  expect(window.location.pathname).toBe('/catalogue');
});

it('keeps diagnosis collapsed and shows bulk actions only after a selection', async () => {
  await render();
  expect(container.querySelector('details')?.open).toBe(false);
  expect(button('Activer la diffusion')).toBeUndefined();
  await act(async () => (container.querySelector('input[aria-label="Sélectionner les produits visibles"]') as HTMLInputElement).click());
  expect(button('Activer la diffusion')).toBeDefined();
  expect(Array.from(container.querySelectorAll('button')).filter(b => b.textContent?.trim() === 'Activer la diffusion')).toHaveLength(1);
  await act(async () => button('Effacer').click());
  expect(button('Activer la diffusion')).toBeUndefined();
});

it('restores filters, ordering and loaded rows, then saves the complete return context', async () => {
  window.history.replaceState(null, '', '/catalogue?feed=feed-a&fromFeed=feed-a&brand=Botanique&image=without&sort=price_asc&smartView=to_fix&limit=100&q=serum');
  await render();
  const itemUrl = mocks.get.mock.calls.find(([url]) => String(url).includes('/items?'))![0];
  expect(itemUrl).toContain('brandFilter=Botanique');
  expect(itemUrl).toContain('imageFilter=without');
  expect(itemUrl).toContain('sortBy=price_asc');
  expect(itemUrl).toContain('limit=100');
  expect(itemUrl).toContain('smartView=to_fix');
  expect(itemUrl).toContain('q=serum');
  await act(async () => button('Produit test').click());
  const saved = JSON.parse(sessionStorage.getItem('feedplug_catalogue_context')!);
  const params = new URL(saved.returnUrl, 'http://localhost').searchParams;
  expect(params.get('feed')).toBe('feed-a');
  expect(params.get('brand')).toBe('Botanique');
  expect(params.get('sort')).toBe('price_asc');
  expect(params.get('smartView')).toBe('to_fix');
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function selectFeed(value: string) {
  await act(async () => {
    const select = container.querySelector('select[aria-label="Flux du catalogue"]') as HTMLSelectElement;
    select.value = value; select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
it('ignores late products and score responses from the previous feed', async () => {
  const oldItems = deferred<unknown>(); const oldScore = deferred<unknown>();
  mocks.get.mockImplementation((url: string) => {
    if (url === '/ingestion/feeds') return Promise.resolve({ data: feeds });
    if (url.includes('/feed-a/items?')) return oldItems.promise;
    if (url.includes('/score?feedId=feed-a')) return oldScore.promise;
    if (url.includes('/items?')) return Promise.resolve({ data: { items: [{ id: 'b', title: 'Produit B', price: 20 }], total: 1 } });
    if (url.includes('/score?feedId=feed-b')) return Promise.resolve({ data: { globalScore: 88 } });
    return Promise.resolve({ data: null });
  });
  await render(); await selectFeed('feed-b');
  expect(container.textContent).toContain('Produit B');
  await act(async () => {
    oldItems.resolve({ data: { items: [{ id: 'a', title: 'Ancien produit' }], total: 99 } });
    oldScore.resolve({ data: { globalScore: 12 } });
  });
  expect(container.textContent).toContain('Produit B');
  expect(container.textContent).not.toContain('Ancien produit');
  expect(container.querySelector('summary')?.textContent).toContain('88/100');
});
it('ignores an old failure without ending the current loading state', async () => {
  const oldItems = deferred<unknown>(); const newItems = deferred<unknown>();
  mocks.get.mockImplementation((url: string) => {
    if (url === '/ingestion/feeds') return Promise.resolve({ data: feeds });
    if (url.includes('/feed-a/items?')) return oldItems.promise;
    if (url.includes('/feed-b/items?')) return newItems.promise;
    return Promise.resolve({ data: null });
  });
  await render(); await selectFeed('feed-b');
  await act(async () => oldItems.reject(new Error('Ancienne erreur')));
  expect(container.textContent).not.toContain('Ancienne erreur');
  await act(async () => newItems.resolve({ data: { items: [{ id: 'b', title: 'Résultat courant' }], total: 1 } }));
  expect(container.textContent).toContain('Résultat courant');
});
it('discards a search response when the search is cleared and the feed changes rapidly', async () => {
  window.history.replaceState(null, '', '/catalogue?feed=feed-a&q=Digestion');
  const oldSearch = deferred<unknown>();
  mocks.get.mockImplementation((url: string) => {
    if (url === '/ingestion/feeds') return Promise.resolve({ data: feeds });
    if (url.includes('/items?') && url.includes('q=Digestion')) return oldSearch.promise;
    if (url.includes('/items?')) return Promise.resolve({ data: { items: [{ id: 'b', title: 'Catalogue complet' }], total: 7856 } });
    return Promise.resolve({ data: null });
  });
  await render();
  await act(async () => {
    const input = container.querySelector('input[placeholder="Rechercher par titre, SKU, marque..."]') as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await selectFeed('feed-b');
  await act(async () => { vi.advanceTimersByTime(500); });
  await act(async () => oldSearch.resolve({ data: { items: [{ id: 'old', title: 'Recherche périmée' }], total: 80 } }));
  expect(container.textContent).toContain('Catalogue complet');
  expect(container.textContent).not.toContain('Recherche périmée');
  expect(container.textContent).toContain('7856');
});
