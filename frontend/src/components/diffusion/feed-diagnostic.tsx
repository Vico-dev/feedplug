"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { getFeedAudit, type FeedAudit } from "@/lib/services/flux.service";
import { errorMessage, formatDiffusionDate } from "@/lib/diffusion";
import { PageError, PageLoading } from "@/components/layout";
import styles from "./diffusion.module.css";

export function FeedDiagnostic({ feedId, catalogueHref }: { feedId: string; catalogueHref: string }) {
  const locale = useLocale();
  const [audit, setAudit] = useState<FeedAudit | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    getFeedAudit(feedId).then((result) => { if (!cancelled) setAudit(result); }).catch((reason) => {
      if (!cancelled) setError(errorMessage(reason, "Diagnostic indisponible."));
    });
    return () => { cancelled = true; };
  }, [feedId, attempt]);
  if (error) return <PageError message={error} onRetry={() => { setError(null); setAttempt((value) => value + 1); }} />;
  if (!audit || audit.feedId !== feedId) return <PageLoading message="Analyse du catalogue…" />;
  return <div aria-live="polite">
    <p className={styles.muted}>Contrôle technique du catalogue · {audit.summary.totalProducts.toLocaleString(locale)} produits · {formatDiffusionDate(audit.generatedAt, locale)}</p>
    <p className={styles.muted}>Ce diagnostic ne confirme pas l’acceptation des produits par Google ou Amazon.</p>
    <div className={styles.metrics}>
      <div><strong>{audit.score}/100</strong><span>Qualité du flux</span></div>
      <div><strong>{audit.summary.approvalReadyRate}%</strong><span>Conformes aux contrôles de l’audit</span></div>
    </div>
    {audit.topIssues.length ? audit.topIssues.map((issue) => <article className={styles.issue} key={issue.key}>
      <div className={styles.heading} style={{marginBottom:5}}><h3>{issue.label}</h3><span className={issue.severity === "high" ? styles.danger : styles.muted}>{issue.affectedProducts.toLocaleString(locale)} produits · {issue.affectedRate}%</span></div>
      <p>{issue.recommendation}</p>
      <p className={styles.muted}>{issue.impact}</p>
    </article>) : <p className={styles.muted}>Aucun problème prioritaire détecté par cet audit.</p>}
    <Link href={catalogueHref} prefetch={false} className={styles.button}>Ouvrir les produits du flux</Link>
    <details className={styles.preview} style={{marginTop:12}}><summary>Détail du calcul</summary><div>
      <p className={styles.muted}>Couverture des données : {audit.scoreBreakdown.dataCoverage}/100 · Qualité produit : {audit.scoreBreakdown.productQuality}/100 · Préparation aux canaux : {audit.scoreBreakdown.channelReadiness}/100</p>
      <p className={styles.muted}>{audit.methodology.scoring}</p>
    </div></details>
  </div>;
}
