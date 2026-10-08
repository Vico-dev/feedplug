import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/lib/api', () => ({ apiClient: mocks }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next-intl', () => ({ useLocale: () => 'fr', useTranslations: () => (key: string) => key }));
vi.mock('@/components/analytics/GoogleAnalytics', () => ({ trackEvent: vi.fn() }));
import SourcesPage from './page';
let root: Root;
let container: HTMLDivElement;
const button = (text: string) => {
  const found = [...document.querySelectorAll('button')].find(b => b.textContent?.includes(text));
  expect(found, `Bouton ${text}`).toBeDefined();
  return found!;
};
beforeEach(async () => {
  vi.clearAllMocks();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mocks.get.mockResolvedValue({ data: [] });
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<SourcesPage />));
  await act(async () => button('Connecter une source').click());
  await act(async () => [...document.querySelectorAll('h3')].find(h => h.textContent?.trim() === 'Fichier CSV/XML')!.click());
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); });
it('opens the file picker from the upload button and drop area exactly once', async () => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  expect(input).not.toBeNull();
  const open = vi.spyOn(input, 'click');
  await act(async () => button('Uploader un fichier').click());
  expect(open).toHaveBeenCalledTimes(1);
  const label = [...document.querySelectorAll('p')].find(p => p.textContent?.includes('Glissez-déposez votre fichier ici'))!;
  await act(async () => label.click());
  expect(open).toHaveBeenCalledTimes(2);
});
it('opens the picker immediately when switching back from public URL', async () => {
  await act(async () => button('URL publique').click());
  expect(document.querySelector('input[type="url"]')).not.toBeNull();
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  expect(input).not.toBeNull();
  const open = vi.spyOn(input, 'click');
  await act(async () => button('Uploader un fichier').click());
  expect(open).toHaveBeenCalledTimes(1);
  expect(document.querySelector('input[type="url"]')).toBeNull();
});
