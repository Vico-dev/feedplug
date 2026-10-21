import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/api', () => ({ apiClient: mocks }));
import { ImportAttempts } from './import-attempts';
let root: Root; let container: HTMLDivElement;
const attempt = { id:'rejected-1',filename:'catalogue.csv',status:'rejected',errorline:24,requestid:'trace-1',createdat:'2026-10-21T10:00:00Z',expiresat:null,downloadable:false,recoveredat:null };
beforeEach(()=>{vi.clearAllMocks();Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});container=document.createElement('div');document.body.append(container);root=createRoot(container);});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();});
it('shows actionable error and private download without claiming completed import',async()=>{
 mocks.get.mockResolvedValue({data:{attempts:[{...attempt,downloadable:true,recoveredat:'2026-10-21T11:00:00Z'}]}});
 await act(async()=>root.render(<ImportAttempts accountId="client-a"/>));
 expect(container.textContent).toContain('ligne 24');
 expect(container.textContent).toContain('ne confirme pas l’import');
 expect(container.textContent).toContain('du même nom');
 expect(container.querySelector('a')?.getAttribute('href')).toBe('/feedplug-api/admin/accounts/client-a/import-attempts/rejected-1/file');
});
it('does not offer a download for an expired file',async()=>{
 mocks.get.mockResolvedValue({data:{attempts:[attempt]}});
 await act(async()=>root.render(<ImportAttempts accountId="a"/>));
 expect(container.querySelector('a')).toBeNull();expect(container.textContent).toContain('expiré ou non conservé');
});
it('discards late responses for the previous client',async()=>{
 let resolveOld!:(value:unknown)=>void;
 mocks.get.mockReturnValueOnce(new Promise(resolve=>{resolveOld=resolve;}));
 await act(async()=>root.render(<ImportAttempts accountId="a"/>));
 mocks.get.mockResolvedValue({data:{attempts:[]}});
 await act(async()=>root.render(<ImportAttempts accountId="b"/>));
 await act(async()=>resolveOld({data:{attempts:[attempt]}}));
 expect(container.textContent).not.toContain('catalogue.csv');
 expect(container.textContent).toContain('Aucune tentative');
});
