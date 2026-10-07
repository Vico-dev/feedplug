import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ post: vi.fn(), setUser: vi.fn(), setTag: vi.fn(), user: { id: 'u', accountId: 'a', isStaff: false } }));
vi.mock('@/lib/api', () => ({ apiClient: { post: mocks.post } }));
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock('next/navigation', () => ({ usePathname: () => '/fr/catalogue/private-product?token=SECRET' }));
vi.mock('@sentry/nextjs', () => ({ setUser: mocks.setUser, setTag: mocks.setTag }));
import { SupportTelemetry } from './support-telemetry';
let root: Root; let container: HTMLDivElement;
beforeEach(() => { vi.clearAllMocks(); mocks.user.isStaff = false; mocks.post.mockResolvedValue({}); Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); container = document.createElement('div'); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
it('reports safe incident metadata and throttles activity and errors', async () => {
 await act(async () => root.render(<SupportTelemetry />));
 await act(async () => {
   window.dispatchEvent(new Event('pointerdown'));
   window.dispatchEvent(new ErrorEvent('error', { message: 'SECRET' }));
   window.dispatchEvent(new ErrorEvent('error', { message: 'SECRET' }));
 });
 expect(mocks.post.mock.calls.filter(([url]) => url === '/accounts/activity')).toHaveLength(1);
 expect(mocks.post).toHaveBeenCalledWith('/accounts/client-incident', { kind: 'error', section: 'catalogue' });
 expect(mocks.post.mock.calls.filter(([url]) => url === '/accounts/client-incident')).toHaveLength(1);
 expect(JSON.stringify(mocks.post.mock.calls)).not.toContain('SECRET');
});
it('does not turn staff browsing into client activity', async () => {
 mocks.user.isStaff = true;
 await act(async () => root.render(<SupportTelemetry />));
 expect(mocks.post).not.toHaveBeenCalled();
});
