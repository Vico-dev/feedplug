import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ patch: vi.fn(), put: vi.fn(), get: vi.fn(), fetch: vi.fn(), close: vi.fn() }));
vi.mock('@/lib/api', () => ({ API_BASE_URL: '/api', apiClient: { patch: mocks.patch, put: mocks.put, get: mocks.get }, authFetch: mocks.fetch }));
vi.mock('@/hooks/use-plan-capabilities', () => ({ usePlanCapabilities: () => ({ canUseAddonIA: true }) }));
vi.mock('next-intl', () => ({ useLocale: () => 'fr' }));
vi.mock('next/link', () => ({ default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a> }));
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
  expect(mocks.patch).toHaveBeenCalledWith('/ingestion/items/p/optimized', expect.objectContaining({ applyToProduct: true, imageUrl: 'https://example.test/generated.jpg' }));
  expect(mocks.get).not.toHaveBeenCalledWith('/ingestion/items/p');
  expect(mocks.put).not.toHaveBeenCalled();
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
it('combines an outdoor decor with a worn presentation and visible free instructions', async () => {
 await render(); await act(async () => button('Image').click());
 const presentation=document.querySelector<HTMLSelectElement>('[aria-label="Présentation du produit"]')!;
 const decor=document.querySelector<HTMLSelectElement>('[aria-label="Décor"]')!;
 await act(async () => {presentation.value='worn';presentation.dispatchEvent(new Event('change',{bubbles:true}));decor.value='outdoor';decor.dispatchEvent(new Event('change',{bubbles:true}));});
 const notes=document.querySelector<HTMLTextAreaElement>('[aria-label="Vos précisions"]')!;
 expect(notes).not.toBeNull();expect(button('Options avancées').getAttribute('aria-expanded')).toBe('false');
 await act(async () => {Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(notes,'Debout de face, bras détendus');notes.dispatchEvent(new Event('input',{bubbles:true}));});
 const generate=[...document.querySelectorAll('button')].find(b=>/Générer/.test(b.textContent||'')&&b.textContent?.trim()!=='Tout générer')!;
 await act(async()=>generate.click());
 const request=mocks.fetch.mock.calls.find(c=>c[0].includes('generate-lifestyle-image'))!;
 expect(JSON.parse(request[1].body)).toMatchObject({presentation:'worn',scenePreset:'outdoor',customScene:'Debout de face, bras détendus'});
 expect(mocks.put).not.toHaveBeenCalled();
});

it('opens bulk creation from the image editor without discarding the current draft', async () => {
 await render();
 expect(document.querySelector('a[href*="optimiser/visuels"]')).toBeNull();
 await act(async () => button('Image').click());
 const link=document.querySelector<HTMLAnchorElement>('a[href*="optimiser/visuels"]')!;
 expect(link.textContent).toContain('Créer des visuels pour plusieurs produits');
 expect(link.getAttribute('href')).toContain('products=p&step=products');
 expect(link.target).toBe('_blank');
 expect(mocks.close).not.toHaveBeenCalled();
});
it('locks image settings while a generation is pending', async () => {
 await render(); await act(async () => button('Image').click());
 let resolve!: (value: unknown) => void;
 mocks.fetch.mockReturnValue(new Promise(r => { resolve=r; }));
 const generate=[...document.querySelectorAll('button')].find(b=>/Générer/.test(b.textContent||'')&&b.textContent?.trim()!=='Tout générer')!;
 await act(async () => generate.click());
 expect(document.querySelector('[aria-label="Présentation du produit"]')!.matches(':disabled')).toBe(true);
 expect(document.querySelector('[aria-label="Décor"]')!.matches(':disabled')).toBe(true);
 expect(document.querySelector('[aria-label="Vos précisions"]')!.matches(':disabled')).toBe(true);
 await act(async () => resolve({ok:true,json:async()=>({url:'https://example.test/generated.jpg'})}));
 expect(document.querySelector('[aria-label="Décor"]')!.matches(':disabled')).toBe(false);
});
it('warns before reload while a generation is running and blocks modal closure', async () => {
 await render();let resolve!: (value: unknown) => void;
 mocks.fetch.mockReturnValueOnce(new Promise(r=>{resolve=r;}));
 const generate=[...document.querySelectorAll('button')].find(b=>b.textContent?.trim()==='Générer')!;
 await act(async()=>generate.click());
 const event=new Event('beforeunload',{cancelable:true});window.dispatchEvent(event);expect(event.defaultPrevented).toBe(true);
 await act(async()=>button('Annuler').click());expect(mocks.close).not.toHaveBeenCalled();
 await act(async()=>resolve({ok:true,json:async()=>({optimizedTitle:'New title',draftSaved:false})}));
 expect(document.body.textContent).toContain('copie de récupération');
});
it('restores saved proposals without automatically applying them',async()=>{
 mocks.get.mockResolvedValue({data:{drafts:[{field:'title',value:'Titre récupéré',updatedat:'2026-10-23T09:00:00Z'}]}});
 await render();await act(async()=>button('Reprendre ces propositions').click());
 expect([...document.querySelectorAll('textarea')].some(t=>t.value==='Titre récupéré')).toBe(true);
 expect(mocks.put).not.toHaveBeenCalled();expect(mocks.patch).not.toHaveBeenCalled();
});
it('confirms a successful image URL copy and handles clipboard failure',async()=>{
 const writeText=vi.fn().mockResolvedValue(undefined);Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText}});
 await render();await act(async()=>button('Image').click());
 const generate=[...document.querySelectorAll('button')].find(b=>b.textContent?.trim()==='Générer l’image') || [...document.querySelectorAll('button')].find(b=>/Générer/.test(b.textContent||'')&&b.textContent?.trim()!=='Tout générer')!;
 await act(async()=>generate.click());await act(async()=>button('Copier l’URL').click());expect(writeText).toHaveBeenCalled();expect(document.body.textContent).toContain('URL copiée');
 writeText.mockRejectedValue(new Error('denied'));await act(async()=>button('URL copiée').click());expect(document.body.textContent).toContain('Copie impossible');
});

it('does not erase an unapplied result when the parent refreshes product data',async()=>{
 await render();const generate=[...document.querySelectorAll('button')].find(b=>b.textContent?.trim()==='Générer')!;
 await act(async()=>generate.click());
 await act(async()=>root.render(<ProductAiOptimizationModal product={{...product,customfields:{...product.customfields,refreshed:true}}} isOpen onClose={mocks.close} destinations={[{id:'fr',label:'France',platformKey:'gmc'},{id:'meta',label:'Meta France',platformKey:'meta'}]}/>));
 expect([...document.querySelectorAll('textarea')].some(t=>t.value==='Nouveau titre')).toBe(true);
});

it('keeps the editor open and proposals available when atomic saving fails', async () => {
  await render();
  mocks.patch.mockRejectedValueOnce(new Error('Sauvegarde indisponible'));
  await act(async () => button('Appliquer').click());
  expect(mocks.close).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain('Sauvegarde indisponible');
  expect(button('Appliquer').disabled).toBe(false);
  expect(mocks.put).not.toHaveBeenCalled();
});
