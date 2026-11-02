import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from '../api';
import { exportFeedForPlatform } from './flux.service';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it('downloads through the session-aware client with destination and filename preserved', async () => {
  const response = new Response('id,title\nVX631,QA — Coffret', { headers: { 'Content-Disposition': 'attachment; filename="google.csv"' } });
  const request = vi.spyOn(apiClient, 'getFile').mockResolvedValue(response);
  const create = vi.fn().mockReturnValue('blob:qa-export');
  const revoke = vi.fn();
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: revoke }));
  let downloadedName = '';
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloadedName = this.download; });
  await exportFeedForPlatform('qa/feed', 'gmc', 'csv', 'FR fr', undefined, 'dest&1');
  expect(request).toHaveBeenCalledWith('/ingestion/feeds/qa%2Ffeed/export?format=csv&platform=gmc&channel=FR%20fr&destinationId=dest%261');
  expect(downloadedName).toBe('google.csv');
  expect(await create.mock.calls[0][0].text()).toBe('id,title\nVX631,QA — Coffret');
  expect(revoke).toHaveBeenCalledWith('blob:qa-export');
});
