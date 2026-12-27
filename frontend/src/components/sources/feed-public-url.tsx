"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Copy, Link2 } from "lucide-react";
import { PageButtonPrimary, PageButtonSecondary } from "@/components/layout";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { apiClient } from "@/lib/api";

type PublicTokenResponse = { token: string | null; urls: Record<string, string> | null };

const PLATFORM_LABELS: Record<string, string> = {
  gmc: "Google Shopping", meta: "Meta", cdiscount: "Cdiscount", rakuten: "Rakuten",
  tiktok: "TikTok", bing: "Microsoft / Bing", pinterest: "Pinterest", snapchat: "Snapchat",
  chatgpt: "ChatGPT", lia: "Google (magasin)", yandex: "Yandex", baidu: "Baidu",
  perplexity: "Perplexity", gemini: "Gemini",
};

export default function FeedPublicUrl({ feedId }: { feedId: string }) {
  const titleId = useId();
  const urlInput = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<PublicTokenResponse | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [platform, setPlatform] = useState("gmc");
  const [revokeOpen, setRevokeOpen] = useState(false);
  const path = `/ingestion/feeds/${feedId}/public-token`;

  useEffect(() => {
    let cancelled = false;
    apiClient.get<PublicTokenResponse>(path)
      .then(({ data }) => { if (!cancelled) setState(data); })
      .catch(() => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; };
  }, [path, loadAttempt]);

  const urls = state?.token ? state.urls : null;
  const availablePlatforms = Object.keys(urls ?? {});
  const selectedPlatform = urls?.[platform] ? platform : availablePlatforms[0];
  const currentUrl = selectedPlatform ? urls?.[selectedPlatform] : undefined;

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await apiClient.post<PublicTokenResponse>(path, {});
      setState(data);
      setCopied(false);
    } catch {
      setError("Impossible de générer l’URL. Réessayez.");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiClient.delete(path);
      setState({ token: null, urls: null });
    } catch {
      setError("Impossible de révoquer l’URL. Réessayez.");
    } finally {
      setRevokeOpen(false);
      setBusy(false);
    }
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      urlInput.current?.focus();
      urlInput.current?.select();
    }
  };

  return (
    <section aria-labelledby={titleId} className="mt-3 space-y-3 rounded-xl border border-[var(--line)] bg-white p-3 sm:p-4">
      <div>
        <h4 id={titleId} className="text-sm font-semibold tracking-normal text-[var(--ink)]">URL de flux publique</h4>
        <p className="mt-1 text-xs text-[var(--ink-3)]">Utilisez cette URL dans votre canal pour qu’il récupère automatiquement le flux à jour.</p>
      </div>
      {loadError ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-[var(--danger)]">Impossible de charger l’URL publique.</p>
          <PageButtonSecondary onClick={() => { setLoadError(false); setLoadAttempt(value => value + 1); }}>Réessayer</PageButtonSecondary>
        </div>
      ) : state === null ? (
        <p role="status" className="text-sm text-[var(--ink-3)]">Chargement de l’URL publique…</p>
      ) : currentUrl ? (
        <>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Format du flux public"
              value={selectedPlatform}
              onChange={(event) => { setPlatform(event.target.value); setCopied(false); }}
              className="min-h-11 max-w-full rounded-lg border border-[var(--line)] bg-white px-2.5 text-sm focus-visible:ring-2 focus-visible:ring-[var(--accent-2)]"
            >
              {availablePlatforms.map((item) => <option key={item} value={item}>{PLATFORM_LABELS[item] || item}</option>)}
            </select>
            <input ref={urlInput} aria-label="Adresse publique du flux" readOnly value={currentUrl} onFocus={(event) => event.target.select()} className="min-h-11 min-w-0 flex-1 basis-36 rounded-lg border border-[var(--line)] bg-[var(--paper-2)] px-2.5 font-mono text-xs focus-visible:ring-2 focus-visible:ring-[var(--accent-2)]" />
            <PageButtonSecondary onClick={() => void copy(currentUrl)}><Copy size={15} /> {copied ? "Copiée" : "Copier"}</PageButtonSecondary>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[var(--ink-3)]">Toute personne disposant de cette URL peut lire le flux.</p>
            <button type="button" disabled={busy} onClick={() => setRevokeOpen(true)} className="min-h-10 rounded px-1 text-sm font-medium text-[var(--danger)] hover:underline focus-visible:ring-2 focus-visible:ring-[var(--danger)]">Révoquer</button>
          </div>
        </>
      ) : (
        <PageButtonPrimary onClick={generate} disabled={busy}><Link2 size={16} /> {busy ? "Génération…" : "Générer l’URL publique"}</PageButtonPrimary>
      )}
      {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
      <ConfirmDialog
        open={revokeOpen}
        onOpenChange={(open) => { if (!busy) setRevokeOpen(open); }}
        title="Révoquer l’URL du flux ?"
        description="Les canaux qui utilisent cette URL ne pourront plus récupérer le flux. Vous pourrez générer une nouvelle URL."
        confirmLabel="Révoquer l’URL"
        destructive
        confirming={busy}
        onConfirm={revoke}
      />
    </section>
  );
}
