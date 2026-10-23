import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({get:vi.fn(),replace:vi.fn(),staff:true}));
vi.mock('@/lib/api',()=>({apiClient:{get:m.get}}));
vi.mock('next/navigation',()=>({useRouter:()=>({replace:m.replace})}));
vi.mock('@/hooks/use-auth',()=>({useAuth:()=>({user:{isStaff:m.staff},isLoading:false})}));
vi.mock('@/components/admin/account-support-panel',()=>({AccountSupportPanel:()=>null}));
vi.mock('@/components/layout',()=>({PageLayout:({children}:{children:React.ReactNode})=><div>{children}</div>,PageHeader:({title}:{title:string})=><h1>{title}</h1>}));
import Page from './page';
let root:Root;let container:HTMLDivElement;
const issue={key:'a'.repeat(32),title:'Fichier CSV refusé',area:'Imports',source:'csv',accounts:2,occurrences:12,previousaccounts:1,analyzedaccounts:1,nextStep:'Examiner le fichier',route:'/upload',code:'INVALID_CSV',firstseen:'2026-10-01',lastseen:'2026-10-02'};
beforeEach(()=>{m.staff=true;vi.clearAllMocks();Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});container=document.createElement('div');document.body.append(container);root=createRoot(container);});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();});
it('compares distinct accounts and opens affected accounts',async()=>{
 m.get.mockResolvedValueOnce({data:{issues:[issue]}}).mockResolvedValueOnce({data:{accounts:[{id:'a',name:'Client test',occurrences:12}]}});
 await act(async()=>root.render(<Page/>));expect(container.textContent).toContain('2 comptes touchés');expect(container.textContent).toContain('12 occurrences');expect(container.textContent).toContain('pas une confirmation');
 await act(async()=>{[...container.querySelectorAll('button')].find(b=>b.textContent?.includes('Voir les'))!.click();});expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Client test');
});
it('does not request cross-account data for a non staff user',async()=>{m.staff=false;await act(async()=>root.render(<Page/>));expect(m.get).not.toHaveBeenCalled();expect(m.replace).toHaveBeenCalledWith('/dashboard');});
it('reports an unavailable service rather than an empty success',async()=>{m.get.mockRejectedValue(new Error('offline'));await act(async()=>root.render(<Page/>));expect(container.querySelector('[role="alert"]')?.textContent).toContain('Impossible');expect(container.textContent).not.toContain('Aucun problème enregistré');});

it('opens a visible dialog immediately while accounts load',async()=>{
 m.get.mockResolvedValueOnce({data:{issues:[issue]}}).mockReturnValueOnce(new Promise(()=>{}));
 await act(async()=>root.render(<Page/>));
 await act(async()=>{[...container.querySelectorAll('button')].find(b=>b.textContent?.includes('Voir les'))!.click();});
 const dialog=document.querySelector('[role="dialog"]');
 expect(dialog).not.toBeNull();expect(dialog?.textContent).toContain('Chargement des comptes');
 expect(dialog?.contains(document.activeElement)).toBe(true);
});
it('shows a failed account request inside the dialog and supports retry',async()=>{
 m.get.mockResolvedValueOnce({data:{issues:[issue]}}).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({data:{accounts:[{id:'b',name:'Recovered client',occurrences:1}]}});
 await act(async()=>root.render(<Page/>));
 await act(async()=>{[...container.querySelectorAll('button')].find(b=>b.textContent?.includes('Voir les'))!.click();});
 expect(document.querySelector('[role="dialog"] [role="alert"]')?.textContent).toContain('Impossible');
 await act(async()=>{[...document.querySelectorAll('button')].find(b=>b.textContent==='Réessayer')!.click();});
 expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Recovered client');
});
