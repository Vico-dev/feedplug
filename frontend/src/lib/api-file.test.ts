import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from './api';
const expired = () => new Response(JSON.stringify({ message: 'Token invalide ou expiré' }), { status: 401 });
afterEach(() => vi.unstubAllGlobals());
describe('file download session renewal', () => {
  it('retries after renewal and preserves bytes and filename', async () => {
    const refresh = vi.fn().mockResolvedValue(true);
    apiClient.setOn401(refresh);
    const body = 'id,title\nVX631,QA — Coffret\n';
    const fetchMock = vi.fn().mockResolvedValueOnce(expired()).mockResolvedValueOnce(new Response(body, { headers: { 'Content-Disposition': 'attachment; filename="test.csv"' } }));
    vi.stubGlobal('fetch', fetchMock);
    const response = await apiClient.getFile('/ingestion/feeds/qa/export?format=csv');
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]).toEqual(fetchMock.mock.calls[0]);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: 'include', method: 'GET' });
    expect(response.headers.get('Content-Disposition')).toContain('test.csv');
    expect(await response.text()).toBe(body);
  });
  it('stops after one retry if authentication still fails', async () => {
    const refresh = vi.fn().mockResolvedValue(true);
    apiClient.setOn401(refresh);
    const fetchMock = vi.fn().mockImplementation(async () => expired());
    vi.stubGlobal('fetch', fetchMock);
    await expect(apiClient.getFile('/export')).rejects.toMatchObject({ status: 401 });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('does not retry when renewal fails', async () => {
    apiClient.setOn401(vi.fn().mockResolvedValue(false));
    const fetchMock = vi.fn().mockResolvedValueOnce(expired());
    vi.stubGlobal('fetch', fetchMock);
    await expect(apiClient.getFile('/export')).rejects.toThrow('Token invalide');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('does not renew for ordinary permission failures', async () => {
    const refresh = vi.fn();
    apiClient.setOn401(refresh);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"message":"Accès refusé"}', { status: 403 })));
    await expect(apiClient.getFile('/export')).rejects.toThrow('Accès refusé');
    expect(refresh).not.toHaveBeenCalled();
  });
});
