import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from './api';
import { runAndTrackIngestion } from './ingestion-run';
import { getIngestionSyncToastMessage } from './ingestion-sync-message';

vi.mock('./api', () => ({ apiClient: { post: vi.fn(), get: vi.fn() } }));

describe('tracking an import', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('returns synchronous counters without polling', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ status: 201, data: { totalFetched: 20, totalInserted: 20 } });
    const pending = vi.fn();
    const result = await runAndTrackIngestion('feed', pending);
    expect(result.totalInserted).toBe(20);
    expect(pending).not.toHaveBeenCalled();
    expect(apiClient.get).not.toHaveBeenCalled();
  });

  it('waits beyond two seconds for the exact accepted run, ignoring a previous success', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ status: 202, data: { ingestionRunId: 'new', status: 'PENDING' } });
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce({ status: 200, data: { runs: [{ id: 'old', status: 'SUCCESS', totalInserted: 900 }] } })
      .mockResolvedValueOnce({ status: 200, data: { runs: [{ id: 'new', status: 'RUNNING' }] } })
      .mockResolvedValueOnce({ status: 200, data: { runs: [{ id: 'new', status: 'SUCCESS', totalFetched: 12, totalInserted: 12 }] } });
    const pending = vi.fn();
    const promise = runAndTrackIngestion('feed', pending);
    await vi.advanceTimersByTimeAsync(6000);
    const result = await promise;
    expect(pending).toHaveBeenCalledOnce();
    expect(result.totalInserted).toBe(12);
    expect(apiClient.get).toHaveBeenCalledTimes(3);
    expect(getIngestionSyncToastMessage(result, 'sources')).toEqual({ message: '12 produit(s) importé(s).', type: 'success' });
  });

  it('surfaces the worker failure with its explanation', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ status: 202, data: { ingestionRunId: 'new', status: 'PENDING' } });
    vi.mocked(apiClient.get).mockResolvedValue({ status: 200, data: { runs: [{ id: 'new', status: 'FAILED', errorMessage: 'Clé API invalide' }] } });
    const assertion = expect(runAndTrackIngestion('feed', vi.fn())).rejects.toThrow('Clé API invalide');
    await vi.runAllTimersAsync();
    await assertion;
  });

  it('keeps a long-running job pending instead of calling the file empty', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ status: 202, data: { ingestionRunId: 'new', status: 'PENDING' } });
    vi.mocked(apiClient.get).mockResolvedValue({ status: 200, data: { runs: [{ id: 'new', status: 'RUNNING' }] } });
    const promise = runAndTrackIngestion('feed', vi.fn(), { maxPolls: 2 });
    await vi.runAllTimersAsync();
    const toast = getIngestionSyncToastMessage(await promise, 'catalogue');
    expect(toast.type).toBe('info');
    expect(toast.message).toContain('arrière-plan');
    expect(toast.message).not.toContain('vide');
  });

  it('does not report a false failure if status reads temporarily fail', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ status: 202, data: { ingestionRunId: 'new', status: 'PENDING' } });
    vi.mocked(apiClient.get).mockRejectedValue(new Error('Network unavailable'));
    const promise = runAndTrackIngestion('feed', vi.fn());
    await vi.runAllTimersAsync();
    expect(getIngestionSyncToastMessage(await promise, 'sources').type).toBe('info');
    expect(apiClient.get).toHaveBeenCalledTimes(3);
  });

  it('only reports an empty file after completed counters are empty', () => {
    expect(getIngestionSyncToastMessage({ totalFetched: 0 }, 'sources').message).toContain('Aucune ligne lue');
    expect(getIngestionSyncToastMessage({ status: 'PENDING' }, 'sources').type).toBe('info');
  });

  it('résume les produits archivés et réactivés', () => {
    const result = getIngestionSyncToastMessage({
      totalFetched: 18,
      totalInserted: 1,
      totalArchived: 3,
      totalReactivated: 2,
    }, 'sources');
    expect(result.type).toBe('success');
    expect(result.message).toContain('3 produit(s) absent(s) archivé(s)');
    expect(result.message).toContain('2 produit(s) réactivé(s)');
  });

  it('explique pourquoi une chute suspecte ne désactive rien', () => {
    const result = getIngestionSyncToastMessage({
      totalFetched: 10,
      totalSkipped: 10,
      reconciliationStatus: 'SKIPPED_SUSPICIOUS',
      reconciliationMessage: 'Flux potentiellement incomplet : aucun produit existant n’a été archivé.',
    }, 'sources');
    expect(result.type).toBe('info');
    expect(result.message).toContain('aucun produit existant n’a été archivé');
  });
});
