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
