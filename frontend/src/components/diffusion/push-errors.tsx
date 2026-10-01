"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { withFeedReturn } from "@/lib/feed-return";
import { apiClient } from "@/lib/api";
import type { GmcLastPush } from "@/lib/services/platforms.service";
import { describePushError, findPushLog, parsePushErrors, type ExportErrorLog } from "@/lib/push-errors";
import { errorMessage, formatDiffusionDate } from "@/lib/diffusion";
import { PageButtonSecondary, PageError, PageLoading } from "@/components/layout";
import styles from "./diffusion.module.css";

export function PushErrors({push, href, history, storedLog, historical = false}: {storedLog?:ExportErrorLog; historical?:boolean; push:GmcLastPush; history?:ExportErrorLog[]; href:(path:string)=>string}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [log, setLog] = useState<ExportErrorLog>();
  const [error, setError] = useState<string>();
  async function load() {
    setLoading(true); setError(undefined);
    try {
      if (storedLog) {setLog(storedLog); setLoaded(true); return;}
      const data = history ?? (await apiClient.get<ExportErrorLog[]>("/platforms/export-logs")).data;
      setLog(findPushLog(Array.isArray(data) ? data : [], push)); setLoaded(true);
    } catch (reason) {setError(errorMessage(reason, "Impossible de charger les erreurs d’envoi."));}
    finally {setLoading(false);}
  }
  const platform = storedLog?.platform === "amazon" ? "Amazon" : "Google";
  const heading = storedLog ? `Erreurs ${platform} du ${formatDiffusionDate(storedLog.createdat, "fr")}` : "Erreurs du dernier envoi";
  const samples = parsePushErrors(log?.errormessage);
  const groups = samples.reduce<Array<{description:ReturnType<typeof describePushError>; samples:typeof samples}>>((result, sample) => {
    const description = platform === "Google" ? describePushError(sample.message) : {key:"amazon", title:"Erreur d’envoi Amazon", action:"Consultez le message conservé et vérifiez les données ou les accès dans Seller Central avant de relancer l’envoi.", target:"products" as const};
    const group = result.find(item => item.description.key === description.key);
    if (group) group.samples.push(sample); else result.push({description, samples:[sample]});
    return result;
  }, []);
  return <div className={styles.pushErrors}>
    <PageButtonSecondary aria-expanded={open} aria-controls={id} onClick={() => {
      setOpen(!open); if (!open && !loaded && !loading) void load();
    }}>{open ? "Masquer les erreurs" : (storedLog ? `${historical ? "Anciennes erreurs" : "Erreurs d’envoi"} · ${platform}` : "Comprendre les erreurs")}</PageButtonSecondary>
    {open && <section id={id} aria-label={heading} className={styles.detailSection}>
      {loading ? <PageLoading message="Chargement des motifs…"/> : error ? <PageError message={error} onRetry={load}/> : <>
        <h3>{heading}</h3>
        {historical && <p className={styles.muted}>Un envoi plus récent existe pour ce flux sur {platform}. Ces erreurs sont historiques ; elles ne décrivent pas nécessairement son état actuel.</p>}
        <p className={styles.muted}>Ces erreurs concernent la transmission à {platform}. Elles sont distinctes des refus après traitement par la plateforme.</p>
        {samples.length ? <>
          <p className={styles.muted}>{samples.length} {samples.length > 1 ? "erreurs documentées" : "erreur documentée"} sur {push.failed.toLocaleString("fr")} {push.failed > 1 ? "échecs" : "échec"}. L’historique conserve au maximum {platform === "Amazon" ? 5 : 10} erreurs ; les motifs ci-dessous portent uniquement sur cet échantillon.</p>
          {groups.map(({description, samples:entries}) => <div key={description.key} className={styles.issue}>
            <strong>{description.title}</strong><span className={styles.muted}> · {entries.length} dans l’échantillon</span>
            <p>{description.action}</p>
            {description.target === "channels" && <Link href={href("/channels")}>Vérifier la connexion Google →</Link>}
            {description.target === "merchant" && <a href="https://merchants.google.com/" target="_blank" rel="noopener noreferrer">Ouvrir Merchant Center ↗</a>}
            <ul className={styles.errorSamples}>{entries.map((sample, index) => <li key={index}>
              {sample.productId ? <Link href={href(withFeedReturn(`/catalogue/${encodeURIComponent(sample.productId)}`, log?.feedid))}>Ouvrir le produit · {sample.productId}</Link> : <span>Produit non identifié dans l’historique</span>}
              <details><summary>Message détaillé</summary><pre>{sample.message}</pre></details>
            </li>)}</ul>
          </div>)}
        </> : <p className={styles.muted}>Les motifs de cet envoi ne sont pas disponibles dans l’historique conservé. Aucun produit en échec ne peut être identifié à partir de ce total seul.</p>}
        {log?.feedid && <Link className={styles.textButton} href={href(withFeedReturn(`/catalogue?feed=${encodeURIComponent(log.feedid)}`, log.feedid))}>Voir le catalogue du flux{log.feedname ? ` « ${log.feedname} »` : ""} →</Link>}
        <p className={styles.muted}>Après correction, ouvrez le flux et choisissez sa destination pour relancer l’envoi.</p>
      </>}
    </section>}
  </div>;
}
