import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), params: { id: 'product' }, router: { push: vi.fn() } }));
vi.mock('next/navigation', () => ({ useParams: () => mocks.params, usePathname: () => '/catalogue/product', useRouter: () => mocks.router }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/lib/api', () => ({ apiClient: { get: mocks.get, put: mocks.put } }));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));
vi.mock('@/components/optimization/product-ai-optimization-modal', () => ({ ProductAiOptimizationModal: ({ isOpen, autoGenerateOnOpen }: { isOpen: boolean; autoGenerateOnOpen: boolean }) => isOpen ? <div role="dialog" data-auto={String(autoGenerateOnOpen)}>Atelier IA</div> : null }));
import Product from '@/app/[locale]/(dashboard)/catalogue/[id]/page';
let root: Root; let container: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers(); vi.clearAllMocks();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  window.matchMedia = vi.fn().mockReturnValue({ matches: true });
  HTMLElement.prototype.scrollIntoView = vi.fn();
  mocks.get.mockImplementation(async (url: string) => ({ data: url.endsWith('/product') ? {
    id: 'product', title: 'Sérum', price: 27, brand: null, sku: 'SKU', imageUrl: 'https://example.test/image.jpg', url: 'https://example.test/product', descriptionText: 'Description', customfields: { product_type: 'Beauté' }, feed: { id: 'feed', name: 'Boutique', mappingJson: {} },
  } : url.endsWith('/score') ? { qualityScore: 68 } : null }));
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); });
async function render() { await act(async () => root.render(<Product />)); }
function button(text: string) { return Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === text)!; }
it('keeps drafts across tabs and reveals the field selected from the required tasks', async () => {
  await render();
  expect(container.querySelectorAll('[role="tab"]')).toHaveLength(3);
  await act(async () => button('Diffusion').click());
  expect((container.querySelector('#product-panel-donnees') as HTMLElement).hidden).toBe(true);
  await act(async () => button('Compléter : Marque →').click());
  await act(async () => { vi.advanceTimersByTime(30); });
  expect((container.querySelector('#product-panel-donnees') as HTMLElement).hidden).toBe(false);
  expect(button('Enregistrer')).toBeDefined();
  expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled();
  const input = container.querySelector<HTMLInputElement>('input[aria-label="fields.brand"]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Marque corrigée'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => button('Historique').click());
  await act(async () => button('Données produit').click());
  expect(input.value).toBe('Marque corrigée');
  await act(async () => button('Annuler').click());
  expect(button('Modifier')).toBeDefined();
});
it('opens the AI workshop from a single main action without generating automatically', async () => {
  await render();
  expect(Array.from(container.querySelectorAll('button')).filter(b => b.textContent?.includes('Optimiser avec l’IA'))).toHaveLength(1);
  await act(async () => button('Optimiser avec l’IA').click());
  expect(container.querySelector('[role="dialog"]')?.getAttribute('data-auto')).toBe('false');
});
it('supports keyboard tab navigation', async () => {
  await render();
  const first = container.querySelector('[role="tab"]') as HTMLButtonElement;
  await act(async () => first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
  expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('Diffusion');
  expect(document.activeElement?.id).toBe('product-tab-diffusion');
});

it('edits directly, preserves a zero price and can restore the imported value', async () => {
  await render();
  await act(async () => button('Modifier').click());
  const price = container.querySelector<HTMLInputElement>('input[aria-label="catalogue.price"]')!;
  expect(price.value).toBe('27');
  expect(button('Autre valeur')).toBeUndefined();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(price, '0');
    price.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(price.value).toBe('0');
  expect(container.textContent).toContain('Modifications non enregistrées');
  await act(async () => button('Rétablir la valeur importée').click());
  expect(price.value).toBe('27');
  expect(container.textContent).not.toContain('Modifications non enregistrées');
});

async function editInput(label: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
it('saves multiple edits after switching tabs and clears the corrected required task', async () => {
  const initialGet = mocks.get.getMockImplementation()!;
  let saved: Record<string, unknown> | null = null;
  mocks.put.mockImplementation(async (_url, body) => { saved = { ...(await initialGet('/ingestion/items/product')).data, ...structuredClone(body) }; return { data: saved }; });
  mocks.get.mockImplementation(async (url: string) => url.endsWith('/product') && saved ? { data: structuredClone(saved) } : initialGet(url));
  await render();
  await act(async () => button('Compléter : Marque →').click());
  await editInput('fields.brand', 'Epycure');
  await editInput('catalogue.price', '29.90');
  await act(async () => button('Diffusion').click());
  await act(async () => button('Historique').click());
  await act(async () => button('Enregistrer').click());
  expect(mocks.put).toHaveBeenCalledWith('/ingestion/items/product', expect.objectContaining({ brand: 'Epycure', price: 29.9 }));
  expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('Historique');
  expect(button('Compléter : Marque →')).toBeUndefined();
  expect(container.textContent).toContain('Champs requis complets');
  expect(container.textContent).toContain('common.modificationsSaved');
  await act(async () => button('Données produit').click());
  expect(container.textContent).toContain('Epycure');
  expect(container.textContent).toContain('29.90');
});
it('keeps the draft and displays a failure if saving is rejected', async () => {
  mocks.put.mockRejectedValue(new Error('Enregistrement indisponible'));
  await render();
  await act(async () => button('Modifier').click());
  await editInput('fields.brand', 'Brouillon conservé');
  await act(async () => button('Enregistrer').click());
  expect(container.querySelector<HTMLInputElement>('input[aria-label="fields.brand"]')?.value).toBe('Brouillon conservé');
  expect(container.textContent).toContain('Enregistrement indisponible');
  expect(container.textContent).not.toContain('common.modificationsSaved');
  expect(button('Enregistrer')?.disabled).toBe(false);
});
it('does not announce refreshed data if save succeeds but subsequent reading fails', async () => {
  await render();
  await act(async () => button('Modifier').click());
  await editInput('fields.brand', 'Valeur enregistrée');
  mocks.put.mockResolvedValue({ data: {} });
  mocks.get.mockRejectedValue(new Error('Lecture indisponible'));
  await act(async () => button('Enregistrer').click());
  expect(container.textContent).toContain('Les modifications ont été enregistrées, mais la fiche');
  expect(container.textContent).not.toContain('common.modificationsSaved');
  expect(container.querySelector<HTMLInputElement>('input[aria-label="fields.brand"]')?.value).toBe('Valeur enregistrée');
});

it('adds a custom field without a feed mapping and persists it with existing attributes', async () => {
  await render();
  await act(async () => button('Modifier').click());
  const select = container.querySelector<HTMLSelectElement>('select[aria-label="Champ à ajouter"]')!;
  await act(async () => { select.value = 'custom'; select.dispatchEvent(new Event('change', { bubbles: true })); });
  await editInput('Nom du champ personnalisé', 'collection');
  await act(async () => button('Ajouter le champ').click());
  await editInput('collection', 'Automne');
  await act(async () => button('Enregistrer').click());
  expect(mocks.put).toHaveBeenCalledWith('/ingestion/items/product', { customfields: { product_type: 'Beauté', collection: 'Automne' } });
});
