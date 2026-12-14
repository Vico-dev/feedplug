"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { ArrowRight, BarChart3, CheckCircle2, Copy, Download, ExternalLink, Link2, Loader2, Share2 } from "lucide-react";
import MarketingHeader from "@/components/marketing/MarketingHeader";
import { auditChannelLabel, auditErrorMessage, auditTranslator, type AuditTranslate } from "@/lib/marketing-audit-locale";
import {
  connectMarketingAuditFile,
  connectMarketingAuditPrestashop,
  getMarketingAudit,
  getMarketingAuditGmcAuthUrl,
  getMarketingAuditPdfUrl,
  getMarketingAuditShopifyAuthUrl,
  type MarketingAudit,
  type MarketingAuditIssue,
} from "@/lib/services/marketing-audit.service";

function getIssueStyle(severity: MarketingAuditIssue["severity"], t: AuditTranslate) {
  if (severity === "high") return { border: "#fecaca", bg: "var(--danger-bg)", text: "var(--danger)", label: t("Priorite haute", "High priority") };
  if (severity === "medium") return { border: "#FDE68A", bg: "var(--warning-bg)", text: "var(--warning)", label: t("Priorite moyenne", "Medium priority") };
  return { border: "var(--line-strong)", bg: "var(--paper-2)", text: "var(--ink-2)", label: t("Priorite basse", "Low priority") };
}

function getAuditStageLabel(status: string | undefined, t: AuditTranslate) {
  if (status === "source_connected") return t("Source connectee", "Source connected");
  if (status === "analyzing") return t("Analyse en cours", "Analysis in progress");
  if (status === "ready") return t("Audit disponible", "Audit ready");
  return t("Connexion source requise", "Source connection required");
}

export default function MarketingAuditReportPage() {
  const params = useParams<{ shareToken: string }>();
  const searchParams = useSearchParams();
  const locale = useLocale();
  const localePrefix = locale === "fr" ? "" : `/${locale}`;
  const appOrigin = (process.env.NEXT_PUBLIC_APP_URL || "https://app.feedplug.com").replace(/\/+$/, "");
  const t = auditTranslator(locale);
  const [audit, setAudit] = useState<MarketingAudit | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [connecting, setConnecting] = useState<"" | "shopify" | "gmc" | "prestashop" | "file">("");
  const [prestashopCredentials, setPrestashopCredentials] = useState({ shopUrl: "", apiKey: "" });
  const [fileConnection, setFileConnection] = useState({ feedUrl: "" });

  useEffect(() => {
    const shareToken = params?.shareToken;
    if (!shareToken) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const result = await getMarketingAudit(shareToken);
        if (!cancelled) setAudit(result);
      } catch (reportError) {
        if (!cancelled) {
          setError(auditErrorMessage(reportError, locale, t("Impossible de charger l’audit. Réessayez.", "Could not load the audit. Try again.")));
          setAudit(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [params, locale, t]);

  const isNew = searchParams.get("new") === "1";
  const targetChannels = audit?.targetChannels.map((channel) => auditChannelLabel(channel, t)).join(", ");
  const isReady = Boolean(audit?.report) && audit?.status === "ready";
  const shopifyConnected = Boolean(audit?.input?.shopifyConnection?.connectedAt);
  const gmcConnected = Boolean(audit?.input?.gmcConnection?.connectedAt);
  const prestashopConnected = Boolean((audit?.input as { prestashopConnection?: { connectedAt?: string } } | undefined)?.prestashopConnection?.connectedAt);
  const fileConnected = Boolean((audit?.input as { csvConnection?: { connectedAt?: string } } | undefined)?.csvConnection?.connectedAt);

  const handleCopy = async () => {
    if (!audit?.shareUrl) return;
    try {
      await navigator.clipboard.writeText(audit.shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleShopifyConnect = async () => {
    if (!audit?.shareToken) return;
    // Le shopUrl a été collecté au step 2 du formulaire d'audit. On le réutilise
    // pour éviter un window.prompt redondant. Fallback prompt si l'utilisateur
    // a sauté ce champ (legacy audits avant la collecte systématique).
    let shopRaw = (audit.shopUrl || "").trim();
    if (!shopRaw) {
      const fromPrompt = window.prompt(t("Nom de boutique Shopify (ex: ma-boutique ou ma-boutique.myshopify.com)", "Shopify store name (for example, my-store or my-store.myshopify.com)"));
      if (!fromPrompt) return;
      shopRaw = fromPrompt.trim();
      if (!shopRaw) return;
    }
    try {
      setConnecting("shopify");
      const url = await getMarketingAuditShopifyAuthUrl(audit.shareToken, shopRaw);
      window.location.href = url;
    } catch (connectError) {
      setError(auditErrorMessage(connectError, locale, t("Connexion Shopify indisponible", "Could not connect Shopify. Try again.")));
      setConnecting("");
    }
  };

  const handleGmcConnect = async () => {
    if (!audit?.shareToken) return;
    try {
      setConnecting("gmc");
      const url = await getMarketingAuditGmcAuthUrl(audit.shareToken);
      window.location.href = url;
    } catch (connectError) {
      setError(auditErrorMessage(connectError, locale, t("Connexion GMC indisponible", "Could not connect Google Merchant Center. Try again.")));
      setConnecting("");
    }
  };

  const handlePrestashopConnect = async () => {
    if (!audit?.shareToken) return;
    try {
      setConnecting("prestashop");
      await connectMarketingAuditPrestashop(audit.shareToken, {
        shopUrl: prestashopCredentials.shopUrl.trim(),
        apiKey: prestashopCredentials.apiKey.trim(),
      });
      const refreshed = await getMarketingAudit(audit.shareToken);
      setAudit(refreshed);
      setPrestashopCredentials({ shopUrl: "", apiKey: "" });
      setConnecting("");
    } catch (connectError) {
      setError(auditErrorMessage(connectError, locale, t("Connexion PrestaShop indisponible", "Could not connect PrestaShop. Try again.")));
      setConnecting("");
    }
  };

  const handleFileConnect = async () => {
    if (!audit?.shareToken) return;
    try {
      setConnecting("file");
      await connectMarketingAuditFile(audit.shareToken, {
        feedUrl: fileConnection.feedUrl.trim(),
      });
      const refreshed = await getMarketingAudit(audit.shareToken);
      setAudit(refreshed);
      setFileConnection({ feedUrl: "" });
      setConnecting("");
    } catch (connectError) {
      setError(auditErrorMessage(connectError, locale, t("Connexion flux indisponible", "Could not connect your feed. Try again.")));
      setConnecting("");
    }
  };

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: `
        @media print {
          header, .audit-actions, .audit-cta, .audit-banner { display: none !important; }
          main { background: white !important; }
          .audit-shell, .audit-card { box-shadow: none !important; border-color: var(--line-strong) !important; }
        }
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes audit-shimmer {
          0% { background-position: -480px 0; }
          100% { background-position: 480px 0; }
        }
        @keyframes audit-pulse-dot {
          0%, 80%, 100% { opacity: 0.25; transform: scale(0.85); }
          40% { opacity: 1; transform: scale(1); }
        }
        .audit-skel {
          background: linear-gradient(90deg, #EFF2F7 0%, #F6F8FB 50%, #EFF2F7 100%);
          background-size: 960px 100%;
          animation: audit-shimmer 1.6s linear infinite;
          border-radius: 10px;
        }
        .audit-dot {
          display: inline-block; width: 7px; height: 7px; margin-right: 4px;
          background: #2A6FE8; border-radius: 50%;
          animation: audit-pulse-dot 1.3s ease-in-out infinite both;
        }
        .audit-dot:nth-child(2) { animation-delay: 0.18s; }
        .audit-dot:nth-child(3) { animation-delay: 0.36s; }
      ` }} />
      <MarketingHeader />
      <main style={{ background: "linear-gradient(180deg, var(--paper-2) 0%, #ffffff 100%)", minHeight: "100vh", padding: "124px 24px 48px" }}>
        <div style={{ maxWidth: 1180, margin: "0 auto" }}>
          {loading ? (
            <>
              <section className="audit-shell" style={{ background: "#fff", border: "1px solid var(--line)", borderRadius: 28, padding: 28, boxShadow: "0 20px 48px rgba(15,23,42,0.06)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 20, alignItems: "center", flexWrap: "wrap" }}>
                  <div style={{ flex: "1 1 360px", minWidth: 280 }}>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "6px 12px", borderRadius: 999, background: "#E8EFFB", color: "#2A6FE8", fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 16 }}>
                      <span className="audit-dot"></span>
                      <span className="audit-dot"></span>
                      <span className="audit-dot"></span>
                      {t("Préparation", "Preparing")}
                    </div>
                    <div className="audit-skel" style={{ height: 48, width: "78%", marginBottom: 12 }} />
                    <div className="audit-skel" style={{ height: 18, width: "62%", marginBottom: 8 }} />
                    <div className="audit-skel" style={{ height: 18, width: "44%" }} />
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10, alignItems: "flex-end" }}>
                    <div className="audit-skel" style={{ height: 44, width: 140, borderRadius: 14 }} />
                    <div className="audit-skel" style={{ height: 44, width: 168, borderRadius: 14 }} />
                  </div>
                </div>
              </section>

              <section style={{ marginTop: 22, padding: "20px 24px", borderRadius: 22, border: "1px solid var(--line)", background: "#F8FAFD", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
                <div style={{ width: 44, height: 44, borderRadius: 14, background: "#E8EFFB", color: "#2A6FE8", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <Loader2 size={20} style={{ animation: "spin 1.1s linear infinite" }} />
                </div>
                <div style={{ flex: "1 1 320px", minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)", marginBottom: 4 }}>
                    {t("Nous préparons votre rapport", "We’re preparing your report")}
                  </div>
                  <div style={{ fontSize: 13, color: "var(--ink-2)", lineHeight: 1.55 }}>
                    {t("Analyse du flux • génération des aperçus produits • optimisation des images. Cela prend généralement", "We’re analyzing the feed, generating product previews and optimizing images. This usually takes")} <strong style={{ color: "var(--ink)" }}>{t("15 à 30 secondes", "15 to 30 seconds")}</strong>.
                  </div>
                </div>
              </section>

              <div style={{ marginTop: 22, display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} style={{ padding: 22, borderRadius: 22, border: "1px solid var(--line)", background: "#fff" }}>
                    <div className="audit-skel" style={{ height: 12, width: "55%", marginBottom: 14 }} />
                    <div className="audit-skel" style={{ height: 32, width: "70%", marginBottom: 10 }} />
                    <div className="audit-skel" style={{ height: 12, width: "85%" }} />
                  </div>
                ))}
              </div>

              <section style={{ marginTop: 22, padding: 28, borderRadius: 28, border: "1px solid var(--line)", background: "#fff" }}>
                <div className="audit-skel" style={{ height: 22, width: 240, marginBottom: 20 }} />
                <div className="audit-skel" style={{ height: 16, width: "100%", marginBottom: 10 }} />
                <div className="audit-skel" style={{ height: 16, width: "92%", marginBottom: 10 }} />
                <div className="audit-skel" style={{ height: 16, width: "78%" }} />
              </section>
            </>
          ) : error || !audit ? (
            <div role="alert" className="audit-shell" style={{ background: "#fff", border: "1px solid #fecaca", borderRadius: 28, padding: 32, color: "var(--danger)" }}>{error || t("Audit introuvable", "Audit not found")}</div>
          ) : (
            <>
              {isNew ? (
                <div className="audit-banner" style={{ marginBottom: 20, padding: "14px 18px", borderRadius: 18, background: "var(--success-bg)", border: "1px solid #BBF7D0", color: "var(--success)", fontSize: 14, fontWeight: 600 }}>
                  {t("Votre demande d’audit est confirmée. Votre score s’affichera après la connexion de votre catalogue.", "Your audit request is confirmed. Your score will appear once you connect your catalog source.")}
                </div>
              ) : null}

              <section className="audit-shell" style={{ background: "#fff", border: "1px solid var(--line)", borderRadius: 28, padding: 28, boxShadow: "0 20px 48px rgba(15,23,42,0.06)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 20, flexWrap: "wrap" }}>
                  <div style={{ maxWidth: 720 }}>
                    <p style={{ margin: "0 0 12px", fontSize: 12, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: "#2A6FE8" }}>{t("Audit de flux", "Feed audit")}</p>
                    <h1 style={{ margin: "0 0 12px", fontSize: "clamp(34px, 5vw, 54px)", lineHeight: 1.02, letterSpacing: "-0.05em", color: "var(--ink)" }}>
                      {audit.company || t("Votre audit de flux", "Your feed audit")}
                    </h1>
                    <p style={{ margin: 0, fontSize: 18, lineHeight: 1.7, color: "var(--ink-2)" }}>
                      Source {audit.cmsUsed || audit.connectorType} · {new Intl.NumberFormat(locale).format(audit.catalogSize)} {t("produits · canaux cibles", "products · target channels")} {targetChannels}
                    </p>
                  </div>

                  <div className="audit-actions" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-start" }}>
                    <button type="button" onClick={handleCopy} style={{ minHeight: 46, padding: "0 16px", borderRadius: 14, border: "1px solid var(--line-strong)", background: "#fff", color: "var(--ink)", fontSize: 14, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                      <Copy size={15} />
                      {copied ? t("Lien copie", "Link copied") : t("Copier le lien", "Copy link")}
                    </button>
                    <a href={getMarketingAuditPdfUrl(audit.shareToken)} target="_blank" rel="noreferrer" style={{ minHeight: 46, padding: "0 16px", borderRadius: 14, border: "1px solid var(--ink)", background: "var(--ink)", color: "#fff", fontSize: 14, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer", textDecoration: "none" }}>
                      <Download size={15} />
                      {t("Exporter en PDF", "Download PDF")}
                    </a>
                  </div>
                </div>

                {!isReady ? (
                  <>
                    <div style={{ marginTop: 28, display: "grid", gap: 18, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
                      {[
                        { label: t("Statut", "Status"), value: getAuditStageLabel(audit.status, t), hint: t("Le score gratuit apparait uniquement apres connexion de la vraie source.", "Your free score appears once you connect your catalog source."), accent: "#2A6FE8" },
                        { label: t("Source attendue", "Catalog source"), value: audit.cmsUsed || audit.connectorType, hint: t("Source que FeedPlug doit connecter pour lancer l analyse.", "Connect this source so FeedPlug can start the audit."), accent: "var(--accent)" },
                        { label: t("Canaux cibles", "Target channels"), value: audit.targetChannels.length, hint: targetChannels, accent: "var(--success)" },
                        { label: t("Catalogue declare", "Estimated catalog size"), value: audit.catalogSize, hint: t("Volume annonce pour preparer l audit.", "The catalog size you entered when requesting the audit."), accent: "var(--accent)" },
                      ].map((card) => (
                        <div key={card.label} className="audit-card" style={{ border: "1px solid var(--line)", borderRadius: 22, padding: 22, background: "#fff" }}>
                          <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "var(--ink-3)" }}>{card.label}</p>
                          <p style={{ margin: "12px 0 8px", fontSize: 30, lineHeight: 1, fontWeight: 700, letterSpacing: "-0.05em", color: card.accent }}>{card.value}</p>
                          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--ink-2)" }}>{card.hint}</p>
                        </div>
                      ))}
                    </div>

                    <div className="audit-cta" style={{ marginTop: 28, padding: 24, borderRadius: 24, background: "var(--paper-2)", border: "1px solid var(--line)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 18, flexWrap: "wrap", alignItems: "center" }}>
                        <div style={{ maxWidth: 760 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                            <CheckCircle2 size={18} color="#2A6FE8" />
                            <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#2A6FE8" }}>{t("Prochaine etape", "Next step")}</span>
                          </div>
                          <h2 style={{ margin: "0 0 8px", fontSize: 22, color: "var(--ink)" }}>{t("Connectez une vraie source pour declencher l audit technique gratuit.", "Connect your catalog source to start the free audit.")}</h2>
                          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7, color: "var(--ink-2)" }}>
                            {t("Tant que FeedPlug n’a pas acces a Shopify, Google Merchant Center ou au flux reel, aucun score n’est affiche. C’est volontaire pour garder un audit credible.", "FeedPlug needs access to Shopify, Google Merchant Center or your feed to calculate a score from your catalog data.")}
                          </p>
                        </div>
                        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                          <button type="button" onClick={handleShopifyConnect} disabled={connecting !== "" || shopifyConnected} style={{ minHeight: 48, padding: "0 18px", borderRadius: 14, background: "#fff", border: "1px solid var(--line-strong)", color: "var(--ink)", display: "inline-flex", alignItems: "center", gap: 8, textDecoration: "none", fontSize: 14, fontWeight: 700, cursor: connecting ? "wait" : "pointer", opacity: shopifyConnected ? 0.6 : 1 }}>
                            {shopifyConnected ? t("Shopify connecte", "Shopify connected") : connecting === "shopify" ? t("Connexion...", "Connecting…") : t("Connecter Shopify", "Connect Shopify")}
                          </button>
                          <button type="button" onClick={handleGmcConnect} disabled={connecting !== "" || gmcConnected} style={{ minHeight: 48, padding: "0 18px", borderRadius: 14, background: "#fff", border: "1px solid var(--line-strong)", color: "var(--ink)", display: "inline-flex", alignItems: "center", gap: 8, textDecoration: "none", fontSize: 14, fontWeight: 700, cursor: connecting ? "wait" : "pointer", opacity: gmcConnected ? 0.6 : 1 }}>
                            {gmcConnected ? t("GMC connecte", "Google Merchant Center connected") : connecting === "gmc" ? t("Connexion...", "Connecting…") : t("Connecter GMC", "Connect Google Merchant Center")}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div style={{ marginTop: 18, display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr) minmax(300px, 0.9fr)" }}>
                      <div className="audit-card" style={{ border: "1px solid var(--line)", borderRadius: 22, padding: 24, background: "#fff" }}>
                        <h2 style={{ margin: "0 0 16px", fontSize: 20, color: "var(--ink)" }}>{t("Ce qui est inclus gratuitement", "What’s included for free")}</h2>
                        <div style={{ display: "grid", gap: 12 }}>
                          {[
                            t("Score de qualite du flux sur 100", "Feed quality score out of 100"),
                            t("Couverture attributaire et diffusabilite", "Attribute coverage and listing eligibility"),
                            t("Problemes bloquants prioritaires", "Blocking issues to fix first"),
                            t("Potentiel structurel du catalogue", "Opportunities to improve your catalog"),
                          ].map((item) => (
                            <div key={item} style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--ink-2)", fontSize: 14 }}>
                              <CheckCircle2 size={16} color="#2A6FE8" />
                              <span>{item}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="audit-card" style={{ border: "1px solid var(--line)", borderRadius: 22, padding: 24, background: "var(--ink)", color: "#fff" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
                          <BarChart3 size={18} />
                          <h2 style={{ margin: 0, fontSize: 20, color: "#fff" }}>{t("Ce qui reste payant", "Paid features")}</h2>
                        </div>
                        <p style={{ margin: "0 0 10px", fontSize: 14, lineHeight: 1.7, color: "rgba(255,255,255,0.76)" }}>
                          {t("Le scoring performance n’est pas dans l’audit gratuit.", "Performance scoring is available on paid plans.")}
                        </p>
                        <div style={{ display: "grid", gap: 10, fontSize: 13, color: "rgba(255,255,255,0.72)" }}>
                          <span>{t("Impressions, clics, CTR et conversion par produit", "Impressions, clicks, CTR and conversions per product")}</span>
                          <span>{t("Scoring rentabilite et priorisation business", "Profitability scoring and business priorities")}</span>
                          <span>{t("Lecture ROAS / CPA / produits sous-performants", "ROAS, CPA and underperforming products")}</span>
                        </div>
                      </div>
                    </div>

                    {(audit.connectorType === "PRESTASHOP" || (audit.cmsUsed || "").toLowerCase().includes("presta")) ? (
                      <div style={{ marginTop: 18 }} className="audit-card">
                        <div style={{ border: "1px solid var(--line)", borderRadius: 22, padding: 24, background: "#fff" }}>
                          <h2 style={{ margin: "0 0 12px", fontSize: 20, color: "var(--ink)" }}>{t("Connecter PrestaShop", "Connect PrestaShop")}</h2>
                          <p style={{ margin: "0 0 16px", fontSize: 14, lineHeight: 1.7, color: "var(--ink-2)" }}>
                            {t("Renseignez l URL de la boutique et la cle API webservice pour lancer l analyse technique reelle.", "Enter your store URL and webservice API key to start the audit.")}
                          </p>
                          <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
                            <input
                              type="text"
                              value={prestashopCredentials.shopUrl}
                              onChange={(event) => setPrestashopCredentials((current) => ({ ...current, shopUrl: event.target.value }))}
                              placeholder={t("https://ma-boutique.com", "https://your-store.example")}
                              style={{ minHeight: 48, borderRadius: 14, border: "1px solid var(--line-strong)", padding: "0 14px", fontSize: 14, color: "var(--ink)" }}
                            />
                            <input
                              type="password"
                              value={prestashopCredentials.apiKey}
                              onChange={(event) => setPrestashopCredentials((current) => ({ ...current, apiKey: event.target.value }))}
                              placeholder={t("Cle API webservice", "Webservice API key")}
                              style={{ minHeight: 48, borderRadius: 14, border: "1px solid var(--line-strong)", padding: "0 14px", fontSize: 14, color: "var(--ink)" }}
                            />
                          </div>
                          <div style={{ marginTop: 14, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                            <button
                              type="button"
                              onClick={handlePrestashopConnect}
                              disabled={connecting !== "" || prestashopConnected || !prestashopCredentials.shopUrl.trim() || !prestashopCredentials.apiKey.trim()}
                              style={{ minHeight: 48, padding: "0 18px", borderRadius: 14, background: "var(--ink)", border: "1px solid var(--ink)", color: "#fff", display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 700, cursor: connecting ? "wait" : "pointer", opacity: prestashopConnected ? 0.6 : 1 }}
                            >
                              {prestashopConnected ? t("PrestaShop connecte", "PrestaShop connected") : connecting === "prestashop" ? t("Connexion...", "Connecting…") : t("Connecter PrestaShop", "Connect PrestaShop")}
                            </button>
                            <span style={{ fontSize: 13, color: "var(--ink-3)" }}>
                              {t("Webservice PrestaShop requis avec lecture des produits.", "The PrestaShop webservice needs permission to read products.")}
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : null}

                    {(audit.connectorType === "CSV" || (audit.cmsUsed || "").toLowerCase().includes("csv") || (audit.cmsUsed || "").toLowerCase().includes("xml")) ? (
                      <div style={{ marginTop: 18 }} className="audit-card">
                        <div style={{ border: "1px solid var(--line)", borderRadius: 22, padding: 24, background: "#fff" }}>
                          <h2 style={{ margin: "0 0 12px", fontSize: 20, color: "var(--ink)" }}>{t("Connecter un flux CSV / XML", "Connect a CSV / XML feed")}</h2>
                          <p style={{ margin: "0 0 16px", fontSize: 14, lineHeight: 1.7, color: "var(--ink-2)" }}>
                            {t("Renseignez l URL publique du flux pour lancer l analyse technique reelle du catalogue.", "Enter the public URL of your feed to start the catalog audit.")}
                          </p>
                          <input
                            type="text"
                            value={fileConnection.feedUrl}
                            onChange={(event) => setFileConnection({ feedUrl: event.target.value })}
                            placeholder={t("https://ma-boutique.com/feed.xml", "https://your-store.example/feed.xml")}
                            style={{ width: "100%", minHeight: 48, borderRadius: 14, border: "1px solid var(--line-strong)", padding: "0 14px", fontSize: 14, color: "var(--ink)" }}
                          />
                          <div style={{ marginTop: 14, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                            <button
                              type="button"
                              onClick={handleFileConnect}
                              disabled={connecting !== "" || fileConnected || !fileConnection.feedUrl.trim()}
                              style={{ minHeight: 48, padding: "0 18px", borderRadius: 14, background: "var(--ink)", border: "1px solid var(--ink)", color: "#fff", display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 700, cursor: connecting ? "wait" : "pointer", opacity: fileConnected ? 0.6 : 1 }}
                            >
                              {fileConnected ? t("Flux connecte", "Feed connected") : connecting === "file" ? t("Connexion...", "Connecting…") : t("Connecter le flux", "Connect feed")}
                            </button>
                            <span style={{ fontSize: 13, color: "var(--ink-3)" }}>
                              {t("Formats supportes: CSV, TSV, XML type Google Merchant.", "Supported formats: CSV, TSV and Google Merchant XML.")}
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <>
                    <div style={{ marginTop: 28, display: "grid", gap: 18, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
                      {[
                        { label: "Score actuel", value: `${audit.report?.score}/100`, hint: "Etat technique du flux aujourd hui", accent: "#2A6FE8" },
                        { label: "Potentiel avec FeedPlug", value: `${audit.report?.potentialScore}/100`, hint: "Score projetable apres correction des points critiques", accent: "var(--accent)" },
                        { label: "Produits recuperables", value: audit.report?.estimatedAdditionalApprovedProducts ?? 0, hint: "Produits additionnels potentiellement diffusables", accent: "var(--success)" },
                        { label: "Gain de visibilite estime", value: `${audit.report?.estimatedVisibilityLiftPct ?? 0}%`, hint: "Projection basee sur l analyse technique reelle", accent: "var(--accent)" },
                      ].map((card) => (
                        <div key={card.label} className="audit-card" style={{ border: "1px solid var(--line)", borderRadius: 22, padding: 22, background: "#fff" }}>
                          <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "var(--ink-3)" }}>{card.label}</p>
                          <p style={{ margin: "12px 0 8px", fontSize: 34, lineHeight: 1, fontWeight: 700, letterSpacing: "-0.05em", color: card.accent }}>{card.value}</p>
                          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--ink-2)" }}>{card.hint}</p>
                        </div>
                      ))}
                    </div>

                    {(() => {
                      const score = audit.report?.score ?? 0;
                      const potentialScore = audit.report?.potentialScore ?? 0;
                      const scoreDelta = Math.max(0, potentialScore - score);
                      if (scoreDelta <= 0) return null;
                      // Projections cohérentes basées sur le delta de score :
                      // - impressions : utilise le gain de visibilité déjà calculé backend
                      // - CTR : corrections titre/description/image améliorent direct le clic
                      // - Quality Score : feed propre = +1 à +3 points (fourchette Google Ads)
                      // - ROAS : combiné impressions × CTR (effet multiplicatif)
                      const impressionsLift = Math.max(audit.report?.estimatedVisibilityLiftPct ?? 0, Math.round(scoreDelta * 1.1));
                      const ctrLift = Math.max(8, Math.round(scoreDelta * 0.55));
                      const qsLift = Math.max(1, Math.min(3, Math.round(scoreDelta / 18)));
                      const roasLift = Math.round((impressionsLift * 0.5) + (ctrLift * 0.55));
                      const kpis = [
                        { label: "Impressions", value: `+${impressionsLift}%`, accent: "#2A6FE8", bg: "#E8EFFB", hint: "Plus de produits diffusables = plus de requêtes captées sur Google Shopping et les marketplaces." },
                        { label: "Taux de clic (CTR)", value: `+${ctrLift}%`, accent: "#15803D", bg: "#ECFDF3", hint: "Titres clairs, images Shopping-ready et attributs alignés sur l'intention d'achat améliorent mécaniquement le clic." },
                        { label: "Quality Score", value: `+${qsLift} pts`, accent: "#7C3AED", bg: "#F3E8FF", hint: "Google Ads pénalise les fiches incomplètes. Un QS plus haut = enchères mieux placées et coût-par-clic plus bas." },
                        { label: "ROAS estimé", value: `+${roasLift}%`, accent: "#EA580C", bg: "#FFF1E8", hint: "Plus d'impressions × CTR amélioré × CPC plus bas → retour sur dépense publicitaire en hausse." },
                      ];
                      return (
                        <div style={{ marginTop: 22, padding: 26, borderRadius: 24, border: "1px solid var(--line)", background: "linear-gradient(180deg, #FAFBFE 0%, #ffffff 100%)" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 16, flexWrap: "wrap", marginBottom: 6 }}>
                            <h2 style={{ margin: 0, fontSize: 22, color: "var(--ink)" }}>Impact projeté sur vos performances payantes</h2>
                            <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--accent)" }}>
                              Score {score} → {potentialScore}
                            </span>
                          </div>
                          <p style={{ margin: "0 0 18px", fontSize: 14, color: "var(--ink-2)", lineHeight: 1.6 }}>
                            Corriger les blocages identifiés, c’est mécaniquement plus d’impressions, un CTR plus haut et un Quality Score qui monte — donc des clics moins chers et un ROAS amélioré. Voici la projection sur votre flux.
                          </p>
                          <div style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
                            {kpis.map((k) => (
                              <div key={k.label} style={{ border: "1px solid var(--line)", borderRadius: 18, padding: 18, background: "#fff" }}>
                                <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--ink-3)", marginBottom: 6 }}>{k.label}</div>
                                <div style={{ display: "inline-flex", alignItems: "center", padding: "6px 12px", borderRadius: 999, background: k.bg, color: k.accent, fontSize: 20, fontWeight: 700, letterSpacing: "-0.02em", marginBottom: 12 }}>
                                  {k.value}
                                </div>
                                <p style={{ margin: 0, fontSize: 13, color: "var(--ink-2)", lineHeight: 1.55 }}>{k.hint}</p>
                              </div>
                            ))}
                          </div>
                          <p style={{ margin: "16px 0 0", fontSize: 12, color: "var(--ink-3)", lineHeight: 1.55 }}>
                            Projection basée sur le delta entre votre score actuel et votre potentiel. Les résultats réels dépendent de votre catégorie produit, vos prix et la concurrence sur vos requêtes cibles.
                          </p>
                        </div>
                      );
                    })()}

                    {audit.report?.scoreBand ? (
                      <div style={{ marginTop: 18, padding: 22, borderRadius: 22, border: "1px solid var(--accent-bg)", background: "#f8fbff" }}>
                        <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--accent)", marginBottom: 8 }}>
                          Niveau de maturite
                        </div>
                        <h2 style={{ margin: "0 0 8px", fontSize: 22, color: "var(--ink)" }}>{audit.report.scoreBand.label}</h2>
                        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7, color: "var(--ink-2)" }}>{audit.report.scoreBand.description}</p>
                      </div>
                    ) : null}

                    {audit.report?.auditPillars?.length ? (
                      <div style={{ marginTop: 18 }}>
                        <h2 style={{ margin: "0 0 16px", fontSize: 22, color: "var(--ink)" }}>4 leviers de valeur</h2>
                        <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
                          {audit.report.auditPillars.map((pillar) => (
                            <div key={pillar.key} className="audit-card" style={{ border: "1px solid var(--line)", borderRadius: 22, padding: 22, background: "#fff" }}>
                              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", marginBottom: 10 }}>
                                <span style={{ fontSize: 15, fontWeight: 700, color: "var(--ink)" }}>{pillar.label}</span>
                                <span style={{ fontSize: 18, fontWeight: 700, color: "#2A6FE8" }}>{pillar.score}/100</span>
                              </div>
                              <div style={{ height: 10, borderRadius: 999, background: "var(--line)", overflow: "hidden", marginBottom: 10 }}>
                                <div style={{ width: `${Math.max(4, Math.min(pillar.score, 100))}%`, height: "100%", borderRadius: 999, background: "#2A6FE8" }} />
                              </div>
                              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.7, color: "var(--ink-2)" }}>{pillar.detail}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    <div style={{ marginTop: 28, display: "grid", gap: 18, gridTemplateColumns: "minmax(0, 1fr) minmax(300px, 0.9fr)" }}>
                      <div className="audit-card" style={{ border: "1px solid var(--line)", borderRadius: 22, padding: 24, background: "#fff" }}>
                        <h2 style={{ margin: "0 0 16px", fontSize: 20, color: "var(--ink)" }}>Breakdown du score</h2>
                        {[
                          { label: "Couverture des donnees", value: audit.report?.scoreBreakdown.dataCoverage ?? 0, accent: "#2A6FE8" },
                          { label: "Qualite produit moyenne", value: audit.report?.scoreBreakdown.productQuality ?? 0, accent: "var(--accent)" },
                          { label: "Readiness canal", value: audit.report?.scoreBreakdown.channelReadiness ?? 0, accent: "var(--accent)" },
                          { label: "Produits deja prets", value: audit.report?.summary.approvalReadyRate ?? 0, accent: "var(--success)", suffix: "%" },
                        ].map((item) => (
                          <div key={item.label} style={{ marginBottom: 16 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 8 }}>
                              <span style={{ fontSize: 14, fontWeight: 600, color: "var(--ink-2)" }}>{item.label}</span>
                              <span style={{ fontSize: 14, fontWeight: 700, color: item.accent }}>{item.value}{item.suffix || "/100"}</span>
                            </div>
                            <div style={{ height: 10, borderRadius: 999, background: "var(--line)", overflow: "hidden" }}>
                              <div style={{ width: `${Math.max(4, Math.min(item.value, 100))}%`, height: "100%", borderRadius: 999, background: item.accent }} />
                            </div>
                          </div>
                        ))}
                        <p style={{ margin: "18px 0 0", fontSize: 13, lineHeight: 1.7, color: "var(--ink-3)" }}>{audit.report?.methodology.estimation}</p>
                      </div>

                      <div className="audit-card" style={{ border: "1px solid var(--line)", borderRadius: 22, padding: 24, background: "var(--ink)", color: "#fff" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
                          <BarChart3 size={18} />
                          <h2 style={{ margin: 0, fontSize: 20, color: "#fff" }}>Synthese commerciale</h2>
                        </div>
                        {(audit.report?.opportunities || []).map((opportunity) => (
                          <div key={opportunity.label} style={{ padding: "14px 0", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
                            <div style={{ fontSize: 13, color: "rgba(255,255,255,0.64)", marginBottom: 6 }}>{opportunity.label}</div>
                            <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: "-0.04em", marginBottom: 6 }}>{opportunity.value}</div>
                            <div style={{ fontSize: 13, lineHeight: 1.7, color: "rgba(255,255,255,0.72)" }}>{opportunity.detail}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div style={{ marginTop: 28 }}>
                      <h2 style={{ margin: "0 0 16px", fontSize: 22, color: "var(--ink)" }}>5 priorites a traiter</h2>
                      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
                        {(audit.report?.topIssues || []).map((issue) => {
                          const style = getIssueStyle(issue.severity, t);
                          return (
                            <div key={issue.key} className="audit-card" style={{ border: `1px solid ${style.border}`, borderRadius: 22, padding: 22, background: style.bg }}>
                              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
                                <div>
                                  <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: style.text }}>{style.label}</div>
                                  <h3 style={{ margin: "10px 0 0", fontSize: 18, color: "var(--ink)" }}>{issue.label}</h3>
                                </div>
                                <div style={{ padding: "8px 10px", borderRadius: 999, background: "#fff", border: `1px solid ${style.border}`, color: style.text, fontSize: 12, fontWeight: 700 }}>{issue.affectedRate}%</div>
                              </div>
                              <p style={{ margin: "0 0 8px", fontSize: 14, lineHeight: 1.7, color: "var(--ink-2)" }}>{issue.affectedProducts} produits concernes. {issue.impact}</p>
                              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.7, color: "var(--ink-2)" }}>Action recommandee: {issue.recommendation}</p>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {(() => {
                      const samples = audit.report?.sampleProducts || [];
                      const hero = samples.find((s) => s?.before?.imageUrl && s?.after?.imageUrl) || samples.find((s) => s?.after);
                      if (!hero) return null;
                      const issueLabels: Record<string, string> = {
                        title: "Titre",
                        description: "Description",
                        image: "Image",
                        brand: "Marque",
                        category: "Catégorie",
                        identifier: "Identifiant (GTIN/MPN)",
                      };
                      const showImages = !!(hero.before?.imageUrl && hero.after?.imageUrl);
                      return (
                        <div style={{ marginTop: 28 }}>
                          <h2 style={{ margin: "0 0 6px", fontSize: 22, color: "var(--ink)" }}>Aperçu produit optimisé</h2>
                          <p style={{ margin: "0 0 16px", fontSize: 14, color: "var(--ink-3)", lineHeight: 1.6 }}>
                            Une fiche de votre catalogue, retravaillée par FeedPlug — visuel reposé, titre clair, attributs structurés pour la diffusion Shopping.
                          </p>
                          <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
                            <div style={{ borderRadius: 22, padding: 22, background: "#FEF1F1", border: "1px solid #FECACA" }}>
                              {showImages ? (
                                <div style={{ width: "100%", height: 200, borderRadius: 14, background: "#fff", overflow: "hidden", marginBottom: 14, display: "flex", alignItems: "center", justifyContent: "center" }}>
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={hero.before!.imageUrl!} alt="Image actuelle du produit" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
                                </div>
                              ) : null}
                              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#B42318", marginBottom: 8 }}>Avant</div>
                              <h3 style={{ margin: "0 0 8px", fontSize: 16, color: "var(--ink)", lineHeight: 1.35 }}>{hero.before?.title || "(titre vide)"}</h3>
                              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--ink-2)" }}>{hero.before?.description || "(description vide)"}</p>
                              {hero.before?.issues?.length ? (
                                <div style={{ marginTop: 12, display: "flex", flexWrap: "wrap", gap: 6 }}>
                                  {hero.before.issues.map((key) => (
                                    <span key={key} style={{ fontSize: 11, fontWeight: 600, padding: "4px 9px", borderRadius: 999, background: "#fff", border: "1px solid #FECACA", color: "#B42318" }}>
                                      ✕ {issueLabels[key] || key}
                                    </span>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                            <div style={{ borderRadius: 22, padding: 22, background: "#ECFDF3", border: "1px solid #BBF7D0" }}>
                              {showImages ? (
                                <div style={{ width: "100%", height: 200, borderRadius: 14, background: "#fff", overflow: "hidden", marginBottom: 14, display: "flex", alignItems: "center", justifyContent: "center" }}>
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={hero.after!.imageUrl!} alt="Aperçu optimisé par FeedPlug" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
                                </div>
                              ) : null}
                              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#15803D", marginBottom: 8 }}>Après — corrigé par FeedPlug</div>
                              <h3 style={{ margin: "0 0 8px", fontSize: 16, color: "var(--ink)", lineHeight: 1.35 }}>{hero.after?.title}</h3>
                              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--ink-2)" }}>{hero.after?.description}</p>
                              {hero.after?.attributes?.length ? (
                                <div style={{ marginTop: 12, display: "grid", gap: 4 }}>
                                  {hero.after.attributes.map((a) => (
                                    <div key={a.label} style={{ fontSize: 12.5, color: "var(--ink)", lineHeight: 1.5 }}>
                                      <strong style={{ color: "#15803D" }}>{a.label} :</strong> {a.value}
                                    </div>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </>
                )}

                <div style={{ marginTop: 18, display: "flex", gap: 12, flexWrap: "wrap", color: "var(--ink-3)", fontSize: 13 }}>
                  <span>Source: {audit.cmsUsed || audit.connectorType}</span>
                  {audit.shopUrl ? <a href={audit.shopUrl} target="_blank" rel="noreferrer" style={{ color: "var(--accent)", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6 }}><ExternalLink size={14} />{audit.shopUrl}</a> : null}
                  {audit.merchantId ? <span>Merchant ID: {audit.merchantId}</span> : null}
                </div>

                <div style={{ marginTop: 20, display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <Link href={`${appOrigin}${localePrefix}/register?email=${encodeURIComponent(audit.email)}`} style={{ minHeight: 48, padding: "0 18px", borderRadius: 14, background: "var(--ink)", color: "#fff", display: "inline-flex", alignItems: "center", gap: 8, textDecoration: "none", fontSize: 14, fontWeight: 700 }}>
                    {t("Creer mon espace", "Create my account")}
                    <ArrowRight size={15} />
                  </Link>
                  <Link href={`${localePrefix}/audit-flux`} style={{ minHeight: 48, padding: "0 18px", borderRadius: 14, background: "#fff", border: "1px solid var(--line-strong)", color: "var(--ink)", display: "inline-flex", alignItems: "center", gap: 8, textDecoration: "none", fontSize: 14, fontWeight: 700 }}>
                    <Share2 size={15} />
                    {t("Nouveau diagnostic", "Start a new audit")}
                  </Link>
                  {!isReady ? (
                    <span style={{ minHeight: 48, padding: "0 18px", borderRadius: 14, background: "#fff", border: "1px solid var(--line-strong)", color: "var(--ink-2)", display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 700 }}>
                      <Link2 size={15} />
                      {t("En attente de donnees reelles", "Waiting for catalog data")}
                    </span>
                  ) : null}
                </div>
              </section>
            </>
          )}
        </div>
      </main>
    </>
  );
}
