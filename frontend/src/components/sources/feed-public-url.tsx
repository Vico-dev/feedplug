"use client";

import { useEffect, useState } from "react";
import { apiClient } from "@/lib/api";

/**
 * Section « URL de flux publique » d'un flux (page Sources).
 *
 * La modalité commerciale centrale : le marchand génère une URL opaque et la
 * colle dans Google Merchant Center / sa régie, qui pull le flux toute seule.
 * Composant AUTO-CONTENU (appelle POST/GET/DELETE /ingestion/feeds/:id/public-token)
 * pour ne rien risquer sur la page Sources (2700+ lignes).
 */

type PublicTokenResponse = { token: string | null; urls: Record<string, string>; enabled: boolean };

// Libellés lisibles par canal (les clés = plateformes servies par l'API).
const PLATFORM_LABELS: Record<string, string> = {
  gmc: "Google Shopping", meta: "Meta", cdiscount: "Cdiscount", rakuten: "Rakuten",
  tiktok: "TikTok", bing: "Microsoft / Bing", pinterest: "Pinterest", snapchat: "Snapchat",
  chatgpt: "ChatGPT", lia: "Google (magasin)", yandex: "Yandex", baidu: "Baidu",
  perplexity: "Perplexity", gemini: "Gemini",
};

export default function FeedPublicUrl({ feedId }: { feedId: string }) {
  const [state, setState] = useState<PublicTokenResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [platform, setPlatform] = useState("gmc");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiClient.get<PublicTokenResponse>(`/ingestion/feeds/${feedId}/public-token`);
        if (!cancelled) setState(res.data);
      } catch {
        if (!cancelled) setState({ token: null, urls: {}, enabled: false });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [feedId]);

  const generate = async () => {
    setBusy(true); setError(null);
    try {
      const res = await apiClient.post<PublicTokenResponse>(`/ingestion/feeds/${feedId}/public-token`, {});
      setState(res.data);
      if (res.data.urls && !res.data.urls[platform]) {
        setPlatform(Object.keys(res.data.urls)[0] || "gmc");
      }
    } catch {
      setError("Impossible de générer l'URL. Réessayez.");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    setBusy(true); setError(null);
    try {
      await apiClient.delete(`/ingestion/feeds/${feedId}/public-token`);
      setState({ token: null, urls: {}, enabled: false });
    } catch {
      setError("Impossible de révoquer l'URL. Réessayez.");
    } finally {
      setBusy(false);
    }
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
      setTimeout(() => setCopied((c) => (c === url ? null : c)), 1500);
    } catch { /* clipboard indisponible : l'utilisateur peut sélectionner à la main */ }
  };

  if (loading) return null;

  const enabled = Boolean(state?.enabled && state?.urls && Object.keys(state.urls).length > 0);
  const currentUrl = enabled ? state!.urls[platform] || "" : "";

  return (
    <div style={{ marginTop: "10px", padding: "12px", backgroundColor: "white", border: "1px solid var(--line)", borderRadius: "10px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
        <div style={{ fontSize: "13px", fontWeight: 600, color: "var(--ink)" }}>URL de flux publique</div>
        {enabled ? (
          <button type="button" onClick={revoke} disabled={busy}
            style={{ fontSize: "12px", color: "var(--danger)", background: "none", border: "none", cursor: busy ? "not-allowed" : "pointer", textDecoration: "underline" }}>
            Révoquer
          </button>
        ) : null}
      </div>
      <p style={{ margin: "4px 0 10px", fontSize: "12px", color: "var(--ink-3)", lineHeight: 1.5 }}>
        Collez cette URL dans Google Merchant Center ou votre régie : elle récupère votre flux automatiquement, à jour.
      </p>

      {!enabled ? (
        <button type="button" onClick={generate} disabled={busy}
          style={{ padding: "8px 14px", fontSize: "13px", fontWeight: 600, color: "white", backgroundColor: "var(--accent)", border: "none", borderRadius: "8px", cursor: busy ? "not-allowed" : "pointer" }}>
          {busy ? "Génération…" : "Générer l'URL publique"}
        </button>
      ) : (
        <div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <select value={platform} onChange={(e) => setPlatform(e.target.value)}
              style={{ padding: "8px", fontSize: "13px", border: "1px solid var(--line)", borderRadius: "8px", backgroundColor: "white", color: "var(--ink)" }}>
              {Object.keys(state!.urls).map((p) => (
                <option key={p} value={p}>{PLATFORM_LABELS[p] || p}</option>
              ))}
            </select>
            <input readOnly value={currentUrl} onFocus={(e) => e.target.select()}
              style={{ flex: 1, minWidth: "200px", padding: "8px 10px", fontSize: "12px", fontFamily: "var(--font-mono, monospace)", border: "1px solid var(--line)", borderRadius: "8px", backgroundColor: "var(--paper-2)", color: "var(--ink-2)" }} />
            <button type="button" onClick={() => copy(currentUrl)}
              style={{ padding: "8px 12px", fontSize: "13px", fontWeight: 600, color: "var(--ink)", backgroundColor: "var(--paper-2)", border: "1px solid var(--line)", borderRadius: "8px", cursor: "pointer", whiteSpace: "nowrap" }}>
              {copied === currentUrl ? "Copié ✓" : "Copier"}
            </button>
          </div>
          <p style={{ margin: "8px 0 0", fontSize: "11px", color: "var(--ink-4)" }}>
            ⚠️ Toute personne disposant de cette URL peut lire votre flux. Révoquez-la si elle fuite (une nouvelle URL sera générée).
          </p>
        </div>
      )}

      {error ? <p style={{ margin: "8px 0 0", fontSize: "12px", color: "var(--danger)" }}>{error}</p> : null}
    </div>
  );
}
