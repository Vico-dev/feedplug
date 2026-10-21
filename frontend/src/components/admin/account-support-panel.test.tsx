import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }));
vi.mock('@/lib/api', () => ({ apiClient: mocks }));
import { AccountSupportPanel } from './account-support-panel';
let root: Root; let container: HTMLDivElement;
const account = { id: 'a', name: 'Client A' };
const data = { attempts: [], users: [{ id: 'u', email: 'client@example.test', lastLoginAt: null }], lastActiveAt: null, hasMore: false,
 events: [{ key: 'event:1', kind: 'api_error', summary: 'Erreur serveur', route: '/items/:id', httpstatus: 500, requestid: 'trace-1', userid: 'u', createdat: '2026-10-07T10:00:00Z', incident: true, resolution: 'open' }] };
beforeEach(() => { vi.clearAllMocks(); Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); container = document.createElement('div'); document.body.append(container); root = createRoot(container); mocks.get.mockResolvedValue({ data }); mocks.patch.mockResolvedValue({ data: {} }); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
const button = (name: string) => [...document.querySelectorAll('button')].find(b => b.textContent === name)!;
it('shows unknown activity honestly and persists incident resolution', async () => {
 await act(async () => root.render(<AccountSupportPanel account={account} onClose={() => {}} />));
 expect(document.body.textContent).toContain('Pas encore enregistrée');
 await act(async () => button('Marquer résolu').click());
 expect(mocks.patch).toHaveBeenCalledWith('/admin/accounts/a/incidents', { eventKey: 'event:1', status: 'resolved' });
 expect(button('Rouvrir')).toBeDefined();
});
it('does not claim resolution when the server rejects it', async () => {
 mocks.patch.mockRejectedValue(new Error('failed'));
 await act(async () => root.render(<AccountSupportPanel account={account} onClose={() => {}} />));
 await act(async () => button('Marquer résolu').click());
 expect(document.body.textContent).toContain('Le statut n’a pas pu être enregistré');
 expect(button('Marquer résolu')).toBeDefined();
});
it('ignores an old account response after switching accounts', async () => {
 let old!: (value: unknown) => void;
 mocks.get.mockReturnValueOnce(new Promise(resolve => { old = resolve; }));
 await act(async () => root.render(<AccountSupportPanel account={account} onClose={() => {}} />));
 mocks.get.mockResolvedValue({ data: { ...data, users: [], events: [] } });
 await act(async () => root.render(<AccountSupportPanel account={{ id: 'b', name: 'Client B' }} onClose={() => {}} />));
 await act(async () => old({ data }));
 expect(document.body.textContent).toContain('Client B');
 expect(document.body.textContent).not.toContain('Erreur serveur');
});
