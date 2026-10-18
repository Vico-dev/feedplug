import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
vi.mock('@/config/api', () => ({ FEEDPLUG_PROXY_PATH: '/feedplug-api', getBackendApiBaseUrl: () => 'https://backend.example.test/api/v1' }));
import { GET, POST } from './route';
afterEach(() => vi.unstubAllGlobals());
it('preserves binary export bytes and download headers through the dynamic route', async () => {
 const bytes=new Uint8Array([0,255,195,169,10]);
 const fetcher=vi.fn().mockResolvedValue(new Response(bytes,{headers:{'content-type':'application/pdf','content-disposition':'attachment; filename="audit.pdf"'}}));
 vi.stubGlobal('fetch',fetcher);
 const response=await GET(new NextRequest('https://app.feedplug.com/feedplug-api/exports/report?feed=test'),{params:Promise.resolve({path:['exports','report']})});
 expect(fetcher.mock.calls[0][0]).toBe('https://backend.example.test/api/v1/exports/report?feed=test');
 expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
 expect(response.headers.get('content-disposition')).toContain('audit.pdf');
 expect(response.headers.get('cache-control')).toContain('no-store');
});
it('blocks cross-origin cookie-authenticated writes before calling the backend', async () => {
 const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
 const response=await POST(new NextRequest('https://app.feedplug.com/feedplug-api/ingestion/items/p',{method:'POST',headers:{cookie:'fp_access_token=test',origin:'https://foreign.example.test',host:'app.feedplug.com'},body:'{}'}),{params:Promise.resolve({path:['ingestion','items','p']})});
 expect(response.status).toBe(403);expect(fetcher).not.toHaveBeenCalled();
});
