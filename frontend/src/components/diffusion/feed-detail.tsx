"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { withFeedReturn } from "@/lib/feed-return";
import { Download, Send, X } from "lucide-react";
import { apiClient } from "@/lib/api";
import { exportFeedForPlatform, updateFeedAutoPush, renameFeed, type ExportPlatform, type Feed } from "@/lib/services/flux.service";
import { errorMessage, getFeedPreparation, getFeedDisplayName, type DiffusionTarget } from "@/lib/diffusion";
import { PageCard, PageButtonPrimary, PageButtonSecondary } from "@/components/layout";
import { FeedDiagnostic } from "./feed-diagnostic";
import styles from "./diffusion.module.css";

type PushResult = {
  total?: number; succeeded?: number; failed?: number; message?: string;
  errors?: Array<{errors?: string[]; error?: string}>;
};

export function FeedDetail({ feed, targets, googleConnected, amazonConnected, href, onClose, onUpdated, onSent, onBusyChange }: {
  feed: Feed; targets: DiffusionTarget[]; googleConnected: boolean; amazonConnected: boolean;
  href: (path: string) => string; onClose: () => void; onUpdated: (feed: Feed) => void; onSent: () => void; onBusyChange: (busy: boolean) => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const [targetId, setTargetId] = useState("");
  const [format, setFormat] = useState<"csv" | "json">("csv");
  const [busy, setBusy] = useState<"export" | "send" | "auto" | "rename" | null>(null);
  const [feedback, setFeedback] = useState<{error: boolean; text: string} | null>(null);
  const setOperation = (operation: "export" | "send" | "auto" | "rename" | null) => { setBusy(operation); onBusyChange(operation !== null); };
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(feed.name);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const target = targets.find((item) => item.id === targetId);
  const canSend = target && (target.platform === "gmc" ? googleConnected : target.platform === "amazon" ? amazonConnected : false);
  const preparation = getFeedPreparation(feed);
  const catalogueHref = href(withFeedReturn(`/catalogue?feed=${encodeURIComponent(feed.id)}`, feed.id));

  useEffect(() => {
    panel.current?.focus({preventScroll:true});
    panel.current?.scrollIntoView({block:"nearest", behavior:"instant"});
  }, []);

  async function saveName(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setOperation("rename"); setRenameError(null);
    try {
      await renameFeed(feed.id, draftName);
      onUpdated({...feed, name:draftName.trim()}); setRenaming(false);
      setFeedback({error:false, text:"Nom du flux enregistré."});
    } catch (reason) {setRenameError(errorMessage(reason, "Impossible de renommer le flux."));}
    finally {setOperation(null);}
  }

  async function exportFile() {
    if (!target || busy) return;
    setOperation("export"); setFeedback(null);
    try {
      await exportFeedForPlatform(feed.id, target.platform as ExportPlatform, target.platform === "chatgpt" ? format : "csv", target.channelKey, undefined, target.destinationId);
      setFeedback({error:false, text:`Fichier ${target.label} téléchargé. Importez-le sur la plateforme pour le diffuser.`});
    } catch (error) { setFeedback({error:true, text:errorMessage(error, "Export impossible.")}); }
    finally { setOperation(null); }
  }

  async function send() {
    if (!target || !canSend || busy) return;
    setOperation("send"); setFeedback(null);
    try {
      const params = new URLSearchParams();
      if (target.destinationId) params.set("destinationId", target.destinationId);
      else if (target.channelKey) params.set("channel", target.channelKey);
      const query = params.toString();
      const {data} = await apiClient.post<PushResult>(`/platforms/${target.platform}/push/${encodeURIComponent(feed.id)}${query ? `?${query}` : ""}`);
      const failed = data?.failed ?? 0;
      const succeeded = data?.succeeded ?? 0;
      const firstError = data?.errors?.[0]?.errors?.[0] || data?.errors?.[0]?.error;
      setFeedback({error:failed > 0, text:failed > 0
        ? `${target.label} : ${succeeded} produits envoyés, ${failed} erreurs.${firstError ? ` ${firstError}` : ""}`
        : succeeded > 0
          ? `${target.label} : ${succeeded} produits envoyés. Leur acceptation reste à confirmer par la plateforme.`
          : data?.message || "Aucun produit envoyé. Vérifiez le contenu du catalogue."});
      onSent();
    } catch (error) { setFeedback({error:true, text:errorMessage(error, "Envoi impossible. Vérifiez la connexion et réessayez.")}); }
    finally { setOperation(null); }
  }

  async function toggleAutomatic() {
    if (busy) return;
    setOperation("auto"); setFeedback(null);
    try {
      const enabled = !feed.autoPushEnabled;
      await updateFeedAutoPush(feed.id, enabled);
      onUpdated({...feed, autoPushEnabled:enabled});
      setFeedback({error:false, text:enabled ? "Envoi automatique activé pour les comptes Google et Amazon connectés." : "Envoi automatique désactivé."});
    } catch (error) { setFeedback({error:true, text:errorMessage(error, "Impossible de modifier l’envoi automatique.")}); }
    finally { setOperation(null); }
  }

  return <section className={styles.detail} ref={panel} tabIndex={-1} aria-labelledby="diffusion-detail-title"><PageCard>
    <div className={styles.heading}>
      <div><h2 id="diffusion-detail-title">{getFeedDisplayName(feed)}</h2><p className={styles.muted}>{feed.source?.name}</p></div>
      <PageButtonSecondary disabled={!!busy} onClick={onClose} aria-label="Fermer le détail du flux"><X size={16} />Fermer</PageButtonSecondary>
    </div>
    {renaming ? <form onSubmit={saveName} className={styles.renameForm}>
      <label htmlFor="feed-name">Nom du flux</label>
      <input id="feed-name" autoFocus className={styles.select} value={draftName} maxLength={120} required disabled={!!busy} onChange={event=>setDraftName(event.target.value)} aria-describedby={renameError ? "feed-name-error" : undefined}/>
      <div className={styles.actions}><PageButtonPrimary type="submit" disabled={!!busy || !draftName.trim()}>{busy === "rename" ? "Enregistrement…" : "Enregistrer le nom"}</PageButtonPrimary><PageButtonSecondary type="button" disabled={!!busy} onClick={()=>setRenaming(false)}>Annuler</PageButtonSecondary></div>
      {renameError && <p id="feed-name-error" role="alert" className={styles.danger}>{renameError}</p>}
    </form> : <PageButtonSecondary disabled={!!busy} onClick={()=>{setDraftName(getFeedDisplayName(feed));setRenameError(null);setRenaming(true);}}>Renommer le flux</PageButtonSecondary>}
    {preparation.attention && <div className={`${styles.notice} ${styles.warning}`}><strong>{preparation.label}</strong><p>{preparation.detail} <Link href={href("/sources")}>Vérifier la source →</Link></p></div>}
    <h3 style={{marginTop:22}}>Canal et marché de destination</h3>
    <div className={styles.fields}>
      <label>Envoyer ou exporter vers
        <select className={styles.select} value={targetId} disabled={!!busy} onChange={(event) => { setTargetId(event.target.value); setFeedback(null); }}>
          <option value="">Choisir une destination</option>
          {targets.some((item) => item.configured) && <optgroup label="Marchés configurés">{targets.filter((item) => item.configured).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</optgroup>}
          <optgroup label="Formats standard · paramètres du compte ou de la source">{targets.filter((item) => !item.configured).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</optgroup>
        </select>
      </label>
      {target?.platform === "chatgpt" && <label>Format du fichier<select className={styles.select} value={format} disabled={!!busy} onChange={(event) => setFormat(event.target.value as "csv" | "json")}><option value="csv">CSV</option><option value="json">JSON</option></select></label>}
    </div>
    {target && <>
      <p className={styles.muted}>{target.configured ? "Le pays et la langue de ce marché seront appliqués à cet envoi." : "Format standard : utilise les paramètres du compte ou de la source, sans choisir de marché supplémentaire."}</p>
      <div className={styles.actions} style={{marginTop:14}}>
        {canSend && <PageButtonPrimary disabled={!!busy} onClick={() => void send()}><Send size={15}/>{busy === "send" ? "Envoi en cours…" : "Envoyer maintenant"}</PageButtonPrimary>}
        <PageButtonSecondary disabled={!!busy} onClick={() => void exportFile()}><Download size={15}/>{busy === "export" ? "Préparation…" : "Télécharger le fichier"}</PageButtonSecondary>
        {!canSend && ["gmc", "amazon"].includes(target.platform) && <Link href={href("/channels")} className={styles.button}>Connecter le compte pour envoyer</Link>}
      </div>
      <p className={styles.muted}>Un fichier téléchargé ou un envoi reçu ne confirme pas la publication des produits.</p>
    </>}
    {feedback && <div role="status" className={`${styles.notice} ${feedback.error ? styles.alert : ""}`} style={{marginTop:18}}>{feedback.text}</div>}
    <div className={styles.detailSection}>
      <label className={styles.switch}><input type="checkbox" checked={feed.autoPushEnabled === true} disabled={!!busy} onChange={() => void toggleAutomatic()} /><span>Envoi automatique quotidien<p className={styles.muted}>Concerne les comptes Google et Amazon connectés, avec leurs destinations par défaut. Le choix ci-dessus concerne uniquement l’envoi manuel. L’heure du prochain passage n’est pas disponible.</p></span></label>
      {feed.autoPushEnabled && (!googleConnected && !amazonConnected || feed.status !== "ACTIVE") && <p className={`${styles.muted} ${styles.danger}`}>L’envoi automatique nécessite un flux actif et un compte Google ou Amazon connecté.</p>}
    </div>
    <div className={styles.detailSection}>
      <div className={styles.heading}><div><h3>Diagnostic du catalogue</h3><p className={styles.muted}>Identifiez les champs à corriger avant la diffusion.</p></div><PageButtonSecondary aria-expanded={auditOpen} aria-controls="feed-diagnostic" onClick={() => setAuditOpen((open) => !open)}>{auditOpen ? "Masquer le diagnostic" : "Analyser ce flux"}</PageButtonSecondary></div>
      {auditOpen && <div id="feed-diagnostic"><FeedDiagnostic key={feed.id} feedId={feed.id} catalogueHref={catalogueHref}/></div>}
      {!auditOpen && <Link href={catalogueHref} prefetch={false}>Voir les produits de ce flux →</Link>}
    </div>
  </PageCard></section>;
}
