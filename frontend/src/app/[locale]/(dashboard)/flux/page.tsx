"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ChevronDown, FileText, RefreshCw } from "lucide-react";
import { PageLayout, PageHeader, PageCard, DashboardSection, PageButtonSecondary, StatusBadge, PageLoading, PageError, EmptyState } from "@/components/layout";
import { getFeedFailures, type ExportErrorLog } from "@/lib/push-errors";
import { PushErrors } from "@/components/diffusion/push-errors";
import { FeedDetail } from "@/components/diffusion/feed-detail";
import { getFeeds, type Feed } from "@/lib/services/flux.service";
import { getMarkets, type Market } from "@/lib/services/markets.service";
import { getGmcStatus, getGmcLastPush, getAmazonStatus, type GmcStatus, type GmcLastPush, type AmazonStatus } from "@/lib/services/platforms.service";
import { apiClient } from "@/lib/api";
import { errorMessage, formatDiffusionDate, formatDiffusionCountry, getDiffusionTargets, getFeedPreparation, getFeedDisplayName, getFeedSendStatus, } from "@/lib/diffusion";
import { getLocalePrefixForLocale } from "@/lib/locale-navigation";
import { appendShopifyEmbeddedParams } from "@/lib/shopify-navigation";
import styles from "@/components/diffusion/diffusion.module.css";

interface GmcOutcome {
  connected: boolean;
  available: boolean;
  checkedAt?: string;
  partial?: boolean;
  message?: string;
  countries: Array<{
    countryCode: string; active: number; pending: number; disapproved: number; expiring: number;
    issues: Array<{ code: string; severity: string; description: string; productCount: number }>;
  }>;
}

export default function FluxPage() {
  const locale = useLocale();
  const t = useTranslations("dashboard");
  const prefix = getLocalePrefixForLocale(locale);
  const searchParams = useSearchParams();
  const router = useRouter();
  const [sendLogs, setSendLogs] = useState<ExportErrorLog[]>([]);
  const [sendLogsState, setSendLogsState] = useState<"loading" | "ready" | "error">("loading");
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [markets, setMarkets] = useState<Market[]>([]);
  const [google, setGoogle] = useState<GmcStatus | null>(null);
  const [amazon, setAmazon] = useState<AmazonStatus | null>(null);
  const [lastPush, setLastPush] = useState<GmcLastPush | null>(null);
  const [outcome, setOutcome] = useState<GmcOutcome | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(true);
  const [destinationsLoading, setDestinationsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [outcomeError, setOutcomeError] = useState<string | null>(searchParams.get("feed"));
  const [operationPending, setOperationPending] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get("feed"));
  const request = useRef(0);
  const opener = useRef<HTMLButtonElement | null>(null);
  const href = (path: string) => appendShopifyEmbeddedParams(`${prefix}${path}`, searchParams);

  // Existing OAuth callbacks to /flux continue in the connection view.
  const oauthReturn = ["gmc", "amazon", "google_ads"].some((key) => searchParams.has(key));
  useEffect(() => {
    if (oauthReturn) router.replace(`${prefix}/channels?${searchParams.toString()}`);
  }, [oauthReturn, prefix, router, searchParams]);

  const load = useCallback(async () => {
    const current = ++request.current;
    // The primary workspace must not wait for auxiliary platform requests.
    const historyRequest = apiClient.get<ExportErrorLog[]>("/platforms/export-logs?includeFeedHistory=true").then(({data}) => {
      if (current !== request.current) return;
      setSendLogs(Array.isArray(data) ? data : []); setSendLogsState("ready");
    }).catch(() => {if (current === request.current) setSendLogsState("error");});
    const feedRequest = getFeeds().then((value) => {
      if (current !== request.current) return;
      setFeeds(value); setError(null);
    }, (reason) => {
      if (current === request.current) setError(errorMessage(reason, "Impossible de charger les flux."));
    }).finally(() => {
      if (current === request.current) setLoading(false);
    });
    const results = await Promise.allSettled([getMarkets(), getGmcStatus(), getAmazonStatus(), getGmcLastPush()]);
    if (current !== request.current) return;
    const [marketResult, googleResult, amazonResult, pushResult] = results;
    const messages: string[] = [];
    if (marketResult.status === "fulfilled") setMarkets(marketResult.value);
    else { setMarkets([]); messages.push("Les marchés sont indisponibles. Réessayez avant un envoi vers un marché spécifique."); }
    setGoogle(googleResult.status === "fulfilled" ? googleResult.value : null);
    setAmazon(amazonResult.status === "fulfilled" ? amazonResult.value : null);
    if (googleResult.status === "rejected" || amazonResult.status === "rejected") messages.push("Certaines connexions n’ont pas pu être vérifiées. Les envois correspondants sont indisponibles.");
    setLastPush(pushResult.status === "fulfilled" ? pushResult.value : null);
    if (pushResult.status === "rejected") messages.push("L’historique du dernier envoi Google est indisponible.");
    setWarnings(messages);
    setDestinationsLoading(false);
    if (googleResult.status === "fulfilled" && googleResult.value.connected) {
      try {
        const response = await apiClient.get<GmcOutcome>("/platforms/gmc/outcome");
        if (current !== request.current) return;
        setOutcome(response.data); setOutcomeError(null);
      } catch (reason) {
        if (current !== request.current) return;
        setOutcome(null); setOutcomeError(errorMessage(reason, "Résultats Google temporairement indisponibles."));
      }
    } else { setOutcome(null); setOutcomeError(null); }
    await Promise.all([feedRequest, historyRequest]);
    if (current === request.current) setRefreshing(false);
  }, []);

  const closeDetail = () => {
    setSelectedId(null);
    if (searchParams.has("feed")) {
      const next = new URLSearchParams(searchParams.toString()); next.delete("feed");
      router.replace(`${prefix}/flux${next.size ? `?${next}` : ""}`);
    }
    opener.current?.focus();
  };
  const refresh = () => { setRefreshing(true); void load(); };

  useEffect(() => {
    const tracker = request;
    let active = true;
    void Promise.resolve().then(() => { if (active && !oauthReturn) return load(); });
    return () => { active = false; tracker.current++; };
  }, [load, oauthReturn]);

  const targets = useMemo(() => getDiffusionTargets(markets, locale), [markets, locale]);
  const orderedFeeds = [...feeds].sort((a,b) => Number(getFeedPreparation(b).attention) - Number(getFeedPreparation(a).attention));
  const attentionCount = feeds.filter((feed) => getFeedPreparation(feed).attention).length;
  const selected = feeds.find((feed) => feed.id === selectedId);
  const countries = [...(outcome?.countries || [])].sort((a,b) => b.disapproved - a.disapproved);

  if (oauthReturn) return <PageLayout><PageLoading message="Ouverture des connexions…" /></PageLayout>;

  return <PageLayout>
    <PageHeader title={t("flux.title")} subtitle="Choisissez un flux pour exporter, envoyer ou consulter son diagnostic."
      actions={<>{!loading && !error && <StatusBadge>{feeds.length} flux{attentionCount > 0 ? ` · ${attentionCount} à vérifier` : ""}</StatusBadge>}<PageButtonSecondary disabled={refreshing || operationPending} onClick={refresh}><RefreshCw size={16}/>{refreshing ? "Actualisation…" : "Actualiser"}</PageButtonSecondary></>} />
    {warnings.length > 0 && <div className={`${styles.notice} ${styles.warning}`} role="status">{warnings.map((message) => <p key={message}>{message}</p>)}</div>}
    <DashboardSection>
      {loading ? <PageLoading message="Chargement des flux…"/> : error ? <PageError message={error} onRetry={refresh}/> : !feeds.length ? <EmptyState icon={FileText} title="Importez votre premier catalogue" description="Connectez une boutique ou un fichier pour préparer vos produits à la diffusion." action={<Link className={`${styles.button} ${styles.primary}`} href={href("/sources")}>Connecter une source</Link>}/> : <div className={styles.feedList}>
        {orderedFeeds.map((feed) => { const preparation = getFeedPreparation(feed); const sent = getFeedSendStatus(feed.id, sendLogs); const failures = getFeedFailures(feed.id, sendLogs); return <PageCard key={feed.id} className={styles.feedCard}>
          <div className={styles.feedSummary}>
            <div className={styles.feedIcon}><FileText size={20}/></div>
            <div className={styles.feedIdentity}>
              <div className={styles.actions}><h3 title={feed.name}>{getFeedDisplayName(feed)}</h3></div>
              <p className={styles.muted}>Source : {feed.source?.name || "—"} · {feed.autoPushEnabled ? "Envoi auto quotidien" : "Envoi manuel"}</p>
              <dl className={styles.feedStages}>
                <div><dt>Import du catalogue</dt><dd className={preparation.attention ? styles.danger : undefined}>{preparation.label}</dd><dd className={styles.muted}>{formatDiffusionDate(feed.latestRun?.finishedAt || feed.source?.lastRunAt, locale)}</dd></div>
                <div><dt>Dernier envoi connu</dt><dd className={sent?.attention ? styles.danger : undefined}>{sendLogsState === "loading" ? "Lecture de l’historique…" : sendLogsState === "error" ? "Historique indisponible" : sent ? `${sent.platform} · ${sent.label}` : "Aucun envoi dans l’historique récent"}</dd>{sendLogsState === "ready" && sent && <dd className={styles.muted}>{formatDiffusionDate(sent.log.createdat, locale)} · {sent.log.succeeded.toLocaleString(locale)} envoyés{sent.log.failed > 0 ? ` · ${sent.log.failed.toLocaleString(locale)} échecs` : ""}</dd>}</div>
                <div><dt>Acceptation des produits</dt><dd className={styles.muted}>Non attribuée à ce flux</dd>{google?.connected && <dd><a className={styles.textButton} href="#platform-results">Voir les résultats du compte Google ↓</a></dd>}</div>
              </dl>
            </div>
          </div>
          {sendLogsState === "ready" && failures.length > 0 && <div className={styles.feedErrors}>{failures.map(({log,historical}) => <PushErrors key={log.id || `${log.platform}-${log.createdat}`} storedLog={log} historical={historical} push={{status:log.status || "", total:log.succeeded + log.failed, succeeded:log.succeeded, failed:log.failed, createdAt:log.createdat}} href={href}/>)}</div>}
          <PageButtonSecondary disabled={operationPending} aria-expanded={selectedId === feed.id} aria-controls={selectedId === feed.id ? "feed-detail-region" : undefined} onClick={(event) => {opener.current = event.currentTarget; setSelectedId(feed.id);}}>{preparation.attention ? "Examiner" : "Ouvrir"}</PageButtonSecondary>
        </PageCard>; })}
      </div>}
    </DashboardSection>
    {!loading && feeds.length > 0 && <p className={styles.muted}>L’historique conserve les 20 derniers envois du compte, ainsi que le dernier envoi et le dernier échec de chaque flux par plateforme. Un envoi réussi confirme la transmission, pas l’acceptation des produits.</p>}
    {!loading && !error && selectedId && !selected && <div className={styles.notice} role="status">Le flux d’origine n’est plus accessible. <PageButtonSecondary onClick={closeDetail}>Afficher la liste des flux</PageButtonSecondary></div>}
    {selected && !error && <div id="feed-detail-region" style={{marginTop:24}}>{destinationsLoading ? <PageLoading message="Chargement des destinations…"/> : <FeedDetail key={selected.id} feed={selected} targets={targets} googleConnected={google?.connected === true} amazonConnected={amazon?.connected === true} href={href} onClose={closeDetail} onUpdated={(updated) => setFeeds((current) => current.map((feed) => feed.id === updated.id ? updated : feed))} onSent={refresh} onBusyChange={setOperationPending} />}</div>}
    {!loading && google?.connected && <div id="platform-results"><DashboardSection title="Acceptation Google · résultats du compte" description={`Compte ${google.merchantName || google.merchantId || "Merchant Center"} · Tous les flux du compte, par pays`} style={{marginTop:28}} actions={outcome?.checkedAt ? <span className={styles.muted}>Vérifié le {formatDiffusionDate(outcome.checkedAt, locale)}</span> : undefined}>
      <PageCard>
      {lastPush && <p className={`${styles.notice} ${lastPush.failed > 0 || lastPush.status === "FAILED" ? styles.warning : ""}`}>
        Dernier envoi du compte · {formatDiffusionDate(lastPush.createdAt, locale)} : {lastPush.succeeded.toLocaleString(locale)} produits envoyés{lastPush.failed > 0 ? `, ${lastPush.failed.toLocaleString(locale)} erreurs d’envoi` : ""}. L’acceptation par Google est indiquée ci-dessous.
      </p>}
      {lastPush && (lastPush.failed > 0 || lastPush.status.toLowerCase() === "failed") && <PushErrors key={lastPush.createdAt || "last-push"} push={lastPush} history={sendLogsState === "ready" ? sendLogs : undefined} href={href}/>}
      {outcomeError ? <PageError message={outcomeError} onRetry={refresh}/> : outcome?.available ? <>
        {outcome.partial && <p className={`${styles.notice} ${styles.warning}`}>Résultats partiels : certains produits ou pays n’ont pas pu être vérifiés.</p>}
        {countries.length === 0 && <p className={styles.muted}>Aucun résultat par pays disponible pour le moment.</p>}
        {countries.map((country) => <details key={country.countryCode} className={styles.country}>
          <summary><strong>{formatDiffusionCountry(country.countryCode, locale)}</strong><span>{country.active.toLocaleString(locale)} actifs</span><span>{country.pending.toLocaleString(locale)} en attente</span><span className={country.disapproved ? styles.danger : undefined}>{country.disapproved.toLocaleString(locale)} refusés</span>{country.expiring > 0 && <span>{country.expiring.toLocaleString(locale)} expirants</span>}<span className={styles.textButton}>Voir les motifs</span><ChevronDown size={15}/></summary>
          <p className={styles.muted}>Ces résultats concernent le compte Merchant Center dans ce pays. Ils ne sont pas attribués individuellement à chaque flux.</p>
          {country.issues.length ? <ul>{country.issues.map((issue) => <li key={`${issue.code}-${issue.severity}`}><strong>{issue.description}</strong> · {issue.productCount.toLocaleString(locale)} produits</li>)}</ul> : <p className={styles.muted}>Aucun motif détaillé communiqué par Google.</p>}
          <a href="https://merchants.google.com/" target="_blank" rel="noopener noreferrer">Examiner dans Merchant Center ↗</a>
        </details>)}
      </> : <p className={styles.muted}>{refreshing ? "Lecture des résultats Google…" : outcome?.message || "Aucun résultat d’acceptation disponible pour le moment."}</p>}
      </PageCard>
    </DashboardSection></div>}
    {!loading && google && !google.connected && <div className={styles.notice} style={{marginTop:24}}>Google Merchant Center n’est pas connecté. <Link href={href("/channels")}>Gérer les connexions dans Canaux →</Link><p>Les exports par fichier restent accessibles depuis le détail de chaque flux.</p></div>}
    {!loading && feeds.length > 0 && <p className={styles.muted}>L’import, l’envoi et l’acceptation sont trois étapes distinctes. Les résultats des exports par fichier et l’acceptation Amazon se consultent sur la plateforme concernée.</p>}
  </PageLayout>;
}
