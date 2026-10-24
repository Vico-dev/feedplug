/** Retry a closed connection once, only for reads. Never replay a mutation. */
export async function fetchWithSocketRetry(url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    const method = (init.method || 'GET').toUpperCase();
    const code = error instanceof Error ? (error.cause as { code?: string } | undefined)?.code : undefined;
    if (!['GET', 'HEAD'].includes(method) || code !== 'UND_ERR_SOCKET' || init.signal?.aborted) throw error;
    // No URL, query string or credentials in logs.
    console.warn('[backend-read] Closed socket; retrying once');
    return fetch(url, init);
  }
}
