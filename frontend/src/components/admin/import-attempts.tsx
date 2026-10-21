"use client";
import { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api';
type Attempt = { id:string; filename:string; status:string; errorline:number|null; requestid:string|null; createdat:string; expiresat:string|null; downloadable:boolean; recoveredat:string|null };
export function ImportAttempts({ accountId }: { accountId:string }) {
 const [rows,setRows]=useState<Attempt[]>([]); const [state,setState]=useState('loading');
 useEffect(()=>{ let active=true; setRows([]);setState('loading');
  apiClient.get<{attempts:Attempt[]}>(`/admin/accounts/${encodeURIComponent(accountId)}/import-attempts`).then(r=>{if(active){setRows(r.data.attempts);setState('ready');}}).catch(()=>{if(active)setState('error');});
  return ()=>{active=false;};
 },[accountId]);
 return <section aria-label="Tentatives d’import de fichiers" className="border-b border-border py-4 text-sm">
  <h3 className="font-medium">Tentatives d’import de fichiers</h3>
  <p className="mt-1 text-xs text-muted-foreground">Les 50 dernières analyses sur 90 jours. Fichiers refusés accessibles au support pendant 7 jours. Une analyse réussie ne confirme pas l’import des produits.</p>
  {state==='loading' && <p role="status">Chargement des tentatives…</p>}
  {state==='error' && <p role="alert">Historique des fichiers indisponible.</p>}
  {state==='ready' && !rows.length && <p className="mt-2 text-muted-foreground">Aucune tentative enregistrée depuis l’activation de ce suivi.</p>}
  <ul className="divide-y divide-border">{rows.map(row=><li key={row.id} className="space-y-1 py-3">
   <p className="break-all font-medium">{row.filename}</p>
   <p>{new Date(row.createdat).toLocaleString('fr-FR')} · {row.status==='analyzed'?'Analyse réussie':`Fichier refusé${row.errorline ? ` · ligne ${row.errorline}`:''}`}</p>
   {row.status==='rejected' && <p className="text-xs text-muted-foreground">{row.recoveredat ? `Un fichier du même nom a ensuite été analysé avec succès le ${new Date(row.recoveredat).toLocaleString('fr-FR')}.` : 'Aucune analyse réussie ultérieure enregistrée pour ce nom de fichier.'}</p>}
   {row.downloadable && <a className="inline-block text-blue-600 underline" href={`/feedplug-api/admin/accounts/${encodeURIComponent(accountId)}/import-attempts/${encodeURIComponent(row.id)}/file`} download>Télécharger le fichier refusé</a>}
   {row.status==='rejected' && !row.downloadable && <p className="text-xs text-muted-foreground">Fichier expiré ou non conservé.</p>}
   {row.requestid && <details className="text-xs text-muted-foreground"><summary>Référence de l’incident</summary><p className="break-all">{row.requestid}</p></details>}
  </li>)}</ul>
 </section>;
}
