import { afterEach, expect, it, vi } from 'vitest';
import { fetchWithSocketRetry } from './fetch-with-socket-retry';
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const closed = () => new TypeError('fetch failed', { cause: { code: 'UND_ERR_SOCKET' } });
it('retries a read once and preserves cache options', async () => {
  const response = new Response('ok');
  const fetcher = vi.fn().mockRejectedValueOnce(closed()).mockResolvedValueOnce(response);
  vi.stubGlobal('fetch', fetcher);vi.spyOn(console,'warn').mockImplementation(()=>{});
  const init = { method: 'GET', cache: 'no-store' as const };
  expect(await fetchWithSocketRetry('https://example.test',init)).toBe(response);
  expect(fetcher).toHaveBeenCalledTimes(2);expect(fetcher).toHaveBeenLastCalledWith('https://example.test',init);
});
it('does not retry writes, cancellation or unrelated errors', async () => {
  for(const [init,error] of [[{method:'POST'},closed()],[{signal:AbortSignal.abort()},closed()],[{},new Error('DNS')]] as const){
    const fetcher=vi.fn().mockRejectedValue(error);vi.stubGlobal('fetch',fetcher);
    await expect(fetchWithSocketRetry('https://example.test',init)).rejects.toBe(error);
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
});
it('stops after a second failure rather than looping', async () => {
  const error=closed();const fetcher=vi.fn().mockRejectedValue(error);vi.stubGlobal('fetch',fetcher);
  vi.spyOn(console,'warn').mockImplementation(()=>{});
  await expect(fetchWithSocketRetry('https://example.test')).rejects.toBe(error);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
