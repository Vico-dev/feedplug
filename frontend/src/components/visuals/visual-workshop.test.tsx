import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/lib/api', () => ({ apiClient: api }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('next-intl', () => ({ useLocale: () => 'fr' }));
import { VisualWorkshop } from './visual-workshop';
let root: Root; let container: HTMLDivElement;
const scene = { id: 'scene', name: 'Salle de bain', config: { name: 'Salle de bain', mode: 'ai', prompt: 'Pierre claire', asset: null, placement: { x: 25, y: 25, width: 50, height: 65 } }, preview: null };
const products = { items: [{ id: 'p1', title: 'Crème de jour', imageurl: '/cream.png', category: 'Soins' }], total: 1, categories: ['Soins'] };
const button = (text: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.includes(text))!;
const change = async (element: HTMLInputElement | HTMLSelectElement, value: string) => {
 await act(async () => { Object.getOwnPropertyDescriptor(element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(element, value); element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); });
};
beforeEach(async () => {
 vi.useFakeTimers(); vi.clearAllMocks(); Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
 api.get.mockImplementation(async (url: string) => ({ data: url.endsWith('/scenes') ? { scenes: [scene], quota: { remaining: 100, cap: 100, used: 0 } } : url.endsWith('/batches') ? [] : products }));
 container = document.createElement('div'); document.body.append(container); root = createRoot(container);
 await act(async () => root.render(<VisualWorkshop />));
 await act(async () => vi.advanceTimersByTime(300));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); });
it('requires cost confirmation and leaves generated images as drafts', async () => {
 expect(container.textContent).not.toContain('Quel décor');
 await act(async () => button('Sélectionner cette page').click());
 await act(async () => button('Choisir le décor').click());
 await change(container.querySelector('select')!, 'scene');
 await act(async () => button('Créer mon essai').click());
 expect(document.body.textContent).toContain('1 crédit(s) IA maximum');
 expect(api.post).not.toHaveBeenCalled();
 await act(async () => button('Annuler').click());
 expect(api.post).not.toHaveBeenCalled();
 api.post.mockImplementation(async (url: string) => ({ data: url.endsWith('/next') ? { done: true } : { id: 'batch' } }));
 api.get.mockImplementation(async (url: string) => ({ data: url.endsWith('/scenes') ? { scenes: [scene], quota: { remaining: 99, cap: 100, used: 1 } } : url.endsWith('/batches') ? [] : { id: 'batch', scene: scene.config, results: [{ id: 'result', itemid: 'p1', title: 'Crème de jour', sourceurl: '/cream.png', preview: '/result.png', status: 'generated' }] } }));
 await act(async () => button('Créer mon essai').click());
 await act(async () => button('Confirmer').click());
 expect(api.post.mock.calls.map(c => c[0])).toEqual(['/visual-workshop/batches', '/visual-workshop/batches/batch/next']);
 expect(button('Ajouter au produit')).toBeDefined();
 await act(async () => button('Image principale').click());
 expect(document.body.textContent).toContain('L’original sera conservé');
 expect(api.post).toHaveBeenCalledTimes(2);
});
it('ignores late results from a previous search', async () => {
 let oldResolve!: (value: unknown) => void;
 api.get.mockImplementation((url: string) => url.includes('search=ancien') ? new Promise(resolve => { oldResolve = resolve; }) : Promise.resolve({ data: { ...products, items: [{ ...products.items[0], title: 'Nouveau produit' }] } }));
 const search = container.querySelector<HTMLInputElement>('[aria-label="Rechercher des produits"]')!;
 await change(search, 'ancien'); await act(async () => vi.advanceTimersByTime(300));
 await change(search, 'nouveau'); await act(async () => vi.advanceTimersByTime(300));
 expect(container.textContent).toContain('Nouveau produit');
 await act(async () => oldResolve({ data: { ...products, items: [{ ...products.items[0], title: 'Ancien produit' }] } }));
 expect(container.textContent).toContain('Nouveau produit'); expect(container.textContent).not.toContain('Ancien produit');
});
it('automatically prepares the decor and excludes the successful trial from the series', async () => {
 let ids: string[] = []; let batchNumber = 0;
 api.get.mockImplementation(async (url: string) => ({ data: url.endsWith('/scenes') ? { scenes: [], quota: { remaining: 100, cap: 100, used: 0 } } : url.endsWith('/batches') ? [] : url.includes('/products') ? { ...products, items: [products.items[0], { ...products.items[0], id: 'p2', title: 'Sérum' }] } : { id: `b${batchNumber}`, scene: scene.config, results: ids.map(id => ({ id: `r-${id}`, itemid: id, title: id, sourceurl: '/cream.png', preview: '/result.png', status: 'generated' })) } }));
 api.post.mockImplementation(async (url: string, body: { itemIds?: string[] }) => {
  if(url.endsWith('/scenes')) return { data: scene };
  if(url.endsWith('/batches')) { ids = body.itemIds!; batchNumber++; return { data: { id: `b${batchNumber}` } }; }
  return { data: { done: true } };
 });
 await change(container.querySelector<HTMLInputElement>('[aria-label="Rechercher des produits"]')!, 'soins');
 await act(async () => vi.advanceTimersByTime(300));
 await act(async () => button('Sélectionner cette page').click());
 await act(async () => button('Choisir le décor').click());
 const textarea = container.querySelector('textarea')!;
 await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, 'Salle de bain'); textarea.dispatchEvent(new Event('input', { bubbles: true })); });
 await act(async () => button('Créer mon essai').click());
 expect(api.post).not.toHaveBeenCalled();
 await act(async () => button('Confirmer').click());
 expect(api.post.mock.calls.find(c => c[0].endsWith('/batches'))?.[1].itemIds).toEqual(['p1']);
 expect(container.textContent).toContain('Votre essai est prêt');
 await act(async () => button('Créer les visuels des 1 autres').click());
 await act(async () => button('Confirmer').click());
 expect(api.post.mock.calls.filter(c => c[0].endsWith('/batches')).map(c => c[1].itemIds)).toEqual([['p1'], ['p2']]);
 expect(container.querySelectorAll('article')).toHaveLength(2);
 expect(button('Créer les visuels des')).toBeUndefined();
});
it('opens the Decor step after selection and retains selection across category filters', async () => {
 const decor = button('2Décor');
 expect(decor.disabled).toBe(true);
 await act(async () => button('Sélectionner cette page').click());
 await change(container.querySelector<HTMLSelectElement>('[aria-label="Catégorie"]')!, 'Soins');
 await act(async () => vi.advanceTimersByTime(300));
 expect(container.textContent).toContain('1 produit(s) sélectionné(s)');
 expect(decor.disabled).toBe(false);
 await act(async () => decor.click());
 expect(container.textContent).toContain('Quel décor pour vos produits');
});

it('invalidates a previous result when the decor changes', async () => {
 await act(async () => button('Sélectionner cette page').click());
 await act(async () => button('Choisir le décor').click());
 await change(container.querySelector('select')!, 'scene');
 api.post.mockImplementation(async (url: string) => ({ data: url.endsWith('/next') ? { done: true } : { id: 'batch' } }));
 api.get.mockImplementation(async (url: string) => ({ data: url.endsWith('/scenes') ? { scenes: [scene], quota: { remaining: 99, cap: 100, used: 1 } } : url.endsWith('/batches') ? [] : { id: 'batch', scene: scene.config, results: [{ id: 'result', itemid: 'p1', title: 'Crème', sourceurl: '/cream.png', preview: '/result.png', status: 'generated' }] } }));
 await act(async () => button('Créer mon essai').click());
 await act(async () => button('Confirmer').click());
 expect(container.querySelector<HTMLButtonElement>('[aria-label="3 Résultat"]')!.disabled).toBe(false);
 await act(async () => button('2Décor').click());
 await change(container.querySelector('select')!, '');
 expect(container.querySelector<HTMLButtonElement>('[aria-label="3 Résultat"]')!.disabled).toBe(true);
 expect(container.textContent).not.toContain('Votre essai est prêt');
});
it('refreshes remaining credits even when a batch request fails', async () => {
 await act(async () => button('Sélectionner cette page').click());
 await act(async () => button('Choisir le décor').click());
 await change(container.querySelector('select')!, 'scene');
 api.post.mockImplementation(async (url: string) => {
  if(url.endsWith('/next')) throw new Error('Génération interrompue');
  return {data:{id:'batch'}};
 });
 api.get.mockImplementation(async (url: string) => ({data: url.endsWith('/scenes') ? {scenes:[scene],quota:{remaining:98,cap:100,used:2}} : url.endsWith('/batches') ? [] : {id:'batch',scene:scene.config,results:[]}}));
 api.get.mockClear();
 await act(async () => button('Créer mon essai').click());
 await act(async () => button('Confirmer').click());
 expect(container.textContent).toContain('Génération interrompue');
 expect(api.get).toHaveBeenCalledWith('/visual-workshop/scenes');
 await act(async () => button('2Décor').click());
 expect(container.textContent).toContain('98 crédits disponibles');
});
