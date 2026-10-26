import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks=vi.hoisted(()=>({get:vi.fn()}));vi.mock('@/lib/api',()=>({apiClient:mocks}));
import { GoogleCategoryPicker } from './google-category-picker';
let root:Root,container:HTMLDivElement;
beforeEach(()=>{vi.useFakeTimers();vi.clearAllMocks();Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});container=document.createElement('div');document.body.append(container);root=createRoot(container);});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();vi.useRealTimers();});
it('shows the official label without overwriting the stored value',async()=>{
 mocks.get.mockResolvedValue({data:{items:[],selected:{id:'2271',label:'Vêtements > Robes'}}});const change=vi.fn();
 await act(async()=>root.render(<GoogleCategoryPicker value="2271" onChange={change}/>));
 await act(async()=>vi.advanceTimersByTimeAsync(250));
 expect(container.textContent).toContain('Vêtements > Robes');expect(change).not.toHaveBeenCalled();
});
it('ignores a late response for the previous product and retains an unknown value',async()=>{
 let resolve!:(value:unknown)=>void;mocks.get.mockReturnValueOnce(new Promise(r=>{resolve=r;}));
 await act(async()=>root.render(<GoogleCategoryPicker value="old"/>));await act(async()=>vi.advanceTimersByTimeAsync(250));
 mocks.get.mockResolvedValueOnce({data:{items:[],selected:null}});
 await act(async()=>root.render(<GoogleCategoryPicker value="nouvelle valeur"/>));await act(async()=>vi.advanceTimersByTimeAsync(250));
 await act(async()=>resolve({data:{items:[],selected:{id:'old',label:'Ancien produit'}}}));
 expect(container.textContent).toContain('nouvelle valeur');expect(container.textContent).not.toContain('Ancien produit');
});
it('keeps the stored value visible when the search fails',async()=>{
 mocks.get.mockRejectedValue(new Error('offline'));
 await act(async()=>root.render(<GoogleCategoryPicker value="2271"/>));await act(async()=>vi.advanceTimersByTimeAsync(250));
 expect(container.textContent).toContain('2271');expect(container.textContent).toContain('Recherche indisponible');
});
it('selects an official ID explicitly without saving the product',async()=>{
 const change=vi.fn();mocks.get.mockResolvedValue({data:{items:[{id:'2271',label:'Vêtements > Robes'}],selected:null}});
 await act(async()=>root.render(<GoogleCategoryPicker value="" onChange={change}/>));await act(async()=>vi.advanceTimersByTimeAsync(250));
 expect(change).not.toHaveBeenCalled();
 await act(async()=>container.querySelector('button')!.click());
 expect(change).toHaveBeenCalledWith('2271');
});
