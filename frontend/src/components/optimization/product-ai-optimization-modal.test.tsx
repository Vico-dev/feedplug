import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ patch: vi.fn(), put: vi.fn(), get: vi.fn(), fetch: vi.fn(), close: vi.fn() }));
vi.mock('@/lib/api', () => ({ API_BASE_URL: '/api', apiClient: { patch: mocks.patch, put: mocks.put, get: mocks.get }, authFetch: mocks.fetch }));
vi.mock('@/hooks/use-plan-capabilities', () => ({ usePlanCapabilities: () => ({ canUseAddonIA: true }) }));
vi.mock('next/link', () => ({ default: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));
import { ProductAiOptimizationModal } from './product-ai-optimization-modal';
let root: Root; let container: HTMLDivElement;
const product = { id: 'p', title: 'Produit', description: 'Description', imageUrl: '/original.jpg', customfields: { optimized: { gmc: { title: 'Titre Google' } } } };
beforeEach(() => {
  vi.clearAllMocks(); Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  mocks.patch.mockResolvedValue({ data: {} }); mocks.put.mockResolvedValue({ data: {} });
  mocks.get.mockResolvedValue({ data: { customfields: { optimized: { gmc: { title: 'Nouveau titre' } }, collection: 'été' } } });
  mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ url: 'https://example.test/generated.jpg', optimizedTitle: 'Nouveau titre' }) });
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
async function render() { await act(async () => root.render(<ProductAiOptimizationModal product={product} isOpen onClose={mocks.close} destinations={[{ id: 'fr', label: 'France', platformKey: 'gmc' }, { id: 'meta', label: 'Meta France', platformKey: 'meta' }]} />)); }
function button(text: string) { return Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === text)!; }
it('keeps the selected destination and applies text only to that scope', async () => {
  await render();
  const select = document.querySelector<HTMLSelectElement>('[aria-label="Destination de l’optimisation"]')!;
  await act(async () => { select.value = 'fr'; select.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(select.value).toBe('fr');
  expect(button('Image').disabled).toBe(true);
  await act(async () => button('Appliquer').click());
  expect(mocks.patch).toHaveBeenCalledWith('/ingestion/items/p/optimized', expect.objectContaining({ destinationId: 'fr', platform: 'gmc' }));
  expect(mocks.put).not.toHaveBeenCalled();
});
it('does not save generated text before application and locks scope while generating', async () => {
  await render();
  let resolve!: (value: unknown) => void;
  mocks.fetch.mockReturnValue(new Promise(r => { resolve = r; }));
  const generate = Array.from(document.querySelectorAll('button')).find(b => /Générer|Régénérer/.test(b.textContent || '') && b.textContent?.trim() !== 'Tout générer')!;
  await act(async () => generate.click());
  expect(document.querySelector<HTMLSelectElement>('[aria-label="Destination de l’optimisation"]')!.disabled).toBe(true);
  expect(button('Appliquer').disabled).toBe(true);
  await act(async () => resolve({ ok: true, json: async () => ({ optimizedTitle: 'Nouveau titre' }) }));
  expect(mocks.patch).not.toHaveBeenCalled();
  expect(mocks.put).not.toHaveBeenCalled();
});
it('preserves the freshly saved optimized text when saving a generated image', async () => {
  await render();
  await act(async () => button('Image').click());
  const generate = Array.from(document.querySelectorAll('button')).find(b => /Générer/.test(b.textContent || '') && b.textContent?.trim() !== 'Tout générer')!;
  await act(async () => generate.click());
  await act(async () => button('Appliquer').click());
  expect(mocks.get).toHaveBeenCalledWith('/ingestion/items/p');
  expect(mocks.put).toHaveBeenCalledWith('/ingestion/items/p', expect.objectContaining({ customfields: expect.objectContaining({ optimized: { gmc: { title: 'Nouveau titre' } }, collection: 'été' }), imageUrl: 'https://example.test/generated.jpg' }));
});
it('offers the supported image model by default instead of retired Imagen models', async () => {
  await render();
  await act(async () => button('Image').click());
  await act(async () => button('Options avancées').click());
  const model = [...document.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === 'gemini-2.5-flash-image'))!;
  expect(model).toBeDefined();
  expect(model.value).toBe('gemini-2.5-flash-image');
  expect([...model.options].some(o => o.value.startsWith('imagen-') || o.value.includes('preview'))).toBe(false);
});
