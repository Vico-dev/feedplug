import React, { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '@/lib/auth';

const mocks = vi.hoisted(() => ({ path:'/flux', me:vi.fn(), cached:vi.fn(), on401:vi.fn(), refresh:vi.fn(), logout:vi.fn(), mount:vi.fn(), unmount:vi.fn() }));
vi.mock('next/navigation', () => ({usePathname:() => mocks.path}));
vi.mock('@/lib/api', () => ({apiClient:{setOn401:mocks.on401}}));
vi.mock('@/lib/auth', () => ({authService:{getCurrentUser:mocks.me,getCurrentUserSync:mocks.cached,refreshToken:mocks.refresh,logout:mocks.logout}}));
import { AuthProvider, useAuth } from './use-auth';
const user = {id:'user',accountId:'account',email:'test@example.com'} as User;
let root:Root;
let container:HTMLDivElement;
function Workspace() {
  useEffect(() => { mocks.mount(); return () => {mocks.unmount();}; }, []);
  return <span>Workspace</span>;
}
function Gate() {
  const auth=useAuth();
  return auth.isLoading ? <span>Verification</span> : auth.isAuthenticated ? <><Workspace/><button onClick={() => void auth.logout()}>Logout</button></> : <span>Signed out</span>;
}
async function render() { await act(async () => {root.render(<AuthProvider><Gate/></AuthProvider>);}); }
function pendingUser() {
  let resolve!: (value:User|null) => void;
  const promise=new Promise<User|null>((done) => {resolve=done;});
  return {promise,resolve};
}
beforeEach(() => {
  vi.clearAllMocks(); mocks.path='/flux';
  mocks.me.mockResolvedValue(user); mocks.cached.mockReturnValue(user); mocks.logout.mockResolvedValue(undefined);
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  container=document.createElement('div'); document.body.append(container); root=createRoot(container);
});
afterEach(async () => {await act(async () => root.unmount()); container.remove();});
describe('dashboard session validation', () => {
  it('requires server validation on initial load even with a cached user', async () => {
    const check=pendingUser(); mocks.me.mockReturnValue(check.promise);
    await render(); expect(container.textContent).toBe('Verification');
    expect(mocks.me).toHaveBeenCalledWith(true);
    await act(async () => check.resolve(null));
    expect(container.textContent).toBe('Signed out');
    expect(mocks.mount).not.toHaveBeenCalled();
  });
  it('keeps the workspace mounted while revalidating navigation', async () => {
    await render();
    const check=pendingUser(); mocks.me.mockReturnValue(check.promise); mocks.path='/markets';
    await render();
    expect(mocks.me).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('Workspace');
    expect(mocks.mount).toHaveBeenCalledTimes(1);
    expect(mocks.unmount).not.toHaveBeenCalled();
    await act(async () => check.resolve(user));
    expect(mocks.mount).toHaveBeenCalledTimes(1);
  });
  it('removes protected content if background validation rejects the session', async () => {
    await render(); mocks.me.mockResolvedValue(null); mocks.path='/channels';
    await render();
    expect(container.textContent).toBe('Signed out');
    expect(mocks.unmount).toHaveBeenCalledTimes(1);
  });
  it('ignores an older route validation finishing after the current one', async () => {
    await render(); const old=pendingUser(); mocks.me.mockReturnValueOnce(old.promise); mocks.path='/markets';
    await render(); mocks.path='/channels'; await render();
    await act(async () => old.resolve(null));
    expect(container.textContent).toContain('Workspace');
  });
  it('does not restore a session after logout when a navigation check completes late', async () => {
    await render(); const old=pendingUser(); mocks.me.mockReturnValueOnce(old.promise); mocks.path='/markets'; await render();
    await act(async () => container.querySelector('button')!.click());
    await act(async () => old.resolve(user));
    expect(container.textContent).toBe('Signed out');
  });
  it('validates on entry from a public page instead of trusting cached storage', async () => {
    mocks.path='/login'; await render(); expect(mocks.me).not.toHaveBeenCalled();
    const check=pendingUser(); mocks.me.mockReturnValue(check.promise); mocks.path='/channels';
    await render(); expect(container.textContent).toBe('Verification');
    await act(async () => check.resolve(null));
    expect(container.textContent).toBe('Signed out');
  });
});
