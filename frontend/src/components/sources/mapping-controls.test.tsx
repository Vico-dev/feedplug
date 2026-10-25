import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { MappingColumnPicker, MappingReview, CostBasisFields } from './mapping-controls';
let root:Root, container:HTMLDivElement;
beforeEach(()=>{Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});container=document.createElement('div');document.body.append(container);root=createRoot(container);});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();});
it('clears an association explicitly and keeps the source options',async()=>{
 const change=vi.fn();
 await act(async()=>root.render(<MappingColumnPicker label="Prix" columns={['Prix','Coût']} value="Prix" onChange={change}/>));
 await act(async()=>container.querySelector('button')!.click());
 expect(change).toHaveBeenCalledWith('');
 expect(container.querySelectorAll('option')).toHaveLength(3);
});
it('updates the sample when remapped and makes its limits visible',async()=>{
 const rows=[{original:'A',new:'B',price:'NaN'}];
 await act(async()=>root.render(<MappingReview rows={rows} mapping={{title:'original',price:'price'}}/>));
 expect(container.textContent).toContain('montant illisible');
 await act(async()=>root.render(<MappingReview rows={rows} mapping={{title:'new'}}/>));
 expect(container.querySelector('strong')?.textContent).toBe('B');
 expect(container.textContent).not.toContain('montant illisible');
 expect(container.textContent).toContain('ne valide pas le catalogue entier');
});
it('does not invent a tax basis and restores the saved selection',async()=>{
 const change=vi.fn();
 await act(async()=>root.render(<CostBasisFields mapping={{shipping:'Port'}} value={{}} onChange={change}/>));
 expect(container.querySelector('select')?.value).toBe('unknown');
 await act(async()=>root.render(<CostBasisFields mapping={{shipping:'Port'}} value={{shipping:'TTC'}} onChange={change}/>));
 expect(container.querySelector('select')?.value).toBe('TTC');
 expect(container.textContent).toContain('sans conversion');
});
