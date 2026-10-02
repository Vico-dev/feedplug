import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ get: vi.fn(), fetch: vi.fn(), t: (key: string) => key }));
vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard' }));
vi.mock('next-intl', () => ({ useTranslations: () => mocks.t }));
vi.mock('@/lib/api', () => ({ API_BASE_URL: '/api/v1', authFetch: mocks.fetch, apiClient: { get: mocks.get } }));
import DashboardPage from './page';

it('starts the score alongside the overview and displays the page without waiting for it', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  let resolveOverview!: (value: unknown) => void;
  let resolveScore!: (value: unknown) => void;
  mocks.fetch.mockReturnValue(new Promise(resolve => { resolveOverview = resolve; }));
  mocks.get.mockReturnValue(new Promise(resolve => { resolveScore = resolve; }));
  const container = document.createElement('div'); document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(<DashboardPage />); });
    expect(mocks.fetch).toHaveBeenCalledOnce();
    expect(mocks.get).toHaveBeenCalledWith('/ingestion/catalogue/score');
    await act(async () => resolveOverview({ ok: true, status: 200, json: async () => ({ sources: { total: 0, active: 0 }, totalProducts: 0, scoreEvolution: [] }) }));
    expect(container.textContent).not.toContain('dashboardPage.loading');
    expect(container.querySelector('h1')?.textContent).toBe('nav.dashboard');
    await act(async () => resolveScore({ data: null }));
  } finally {
    await act(async () => root.unmount()); container.remove();
  }
});
