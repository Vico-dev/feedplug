import { apiClient } from '@/lib/api';
import type { IngestionRunResponse } from '@/lib/ingestion-sync-message';

export interface TrackedIngestionRun extends IngestionRunResponse {
  id?: string;
  ingestionRunId?: string;
  status?: string;
  errorMessage?: string | null;
}

export function isIngestionPending(run: TrackedIngestionRun): boolean {
  return run.status === 'PENDING' || run.status === 'RUNNING';
}

/** Attend le résultat du traitement demandé, jamais celui d'une ancienne synchro. */
export async function runAndTrackIngestion(
  feedId: string,
  onPending: () => void,
  options: { intervalMs?: number; maxPolls?: number } = {},
): Promise<TrackedIngestionRun> {
  const response = await apiClient.post<TrackedIngestionRun>(`/ingestion/feeds/${feedId}/runs`, {});
  const accepted = response.data ?? {};
  if (response.status !== 202 && !isIngestionPending(accepted)) return accepted;
  onPending();
  const pending = { ...accepted, status: accepted.status || 'PENDING' };
  // Ne jamais interpréter un accusé de réception sans compteurs comme un fichier vide.
  if (!accepted.ingestionRunId) return pending;
  let consecutiveErrors = 0;
  for (let attempt = 0; attempt < (options.maxPolls ?? 300); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, options.intervalMs ?? 2000));
    let run: TrackedIngestionRun | undefined;
    try {
      const result = await apiClient.get<{ runs: TrackedIngestionRun[] }>(
        `/ingestion/feeds/${feedId}/runs?limit=50`,
      );
      run = result.data?.runs?.find((item) => item.id === accepted.ingestionRunId);
      consecutiveErrors = 0;
    } catch {
      if (++consecutiveErrors >= 3) return pending;
      continue;
    }
    if (run?.status === 'FAILED') {
      throw new Error(run.errorMessage || 'L’import a échoué. Vérifiez la source et réessayez la synchronisation.');
    }
    if (run?.status === 'SUCCESS') return run;
  }
  return pending;
}
