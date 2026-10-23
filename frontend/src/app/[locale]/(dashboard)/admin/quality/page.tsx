"use client";
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { apiClient } from '@/lib/api';
import { PageLayout, PageHeader } from '@/components/layout';
import { Button } from '@/components/ui/button';
import { AccountSupportPanel } from '@/components/admin/account-support-panel';
type Issue={key:string;area:string;title:string;nextStep:string;route:string;code:string;source:string;accounts:number;previousaccounts:number;occurrences:number;analyzedaccounts:number;firstseen:string;lastseen:string};
type Account={id:string;name:string;occurrences:number};
export default function QualityPage(){
 const {user,isLoading:authLoading}=useAuth();const router=useRouter();
 const [days,setDays]=useState('30');const [refresh,setRefresh]=useState(0);
 const [issues,setIssues]=useState<Issue[]>([]);const [loading,setLoading]=useState(true);const [error,setError]=useState('');
 const [selected,setSelected]=useState<Issue|null>(null);const [accounts,setAccounts]=useState<Account[]>([]);const [accountError,setAccountError]=useState('');const [accountsLoading,setAccountsLoading]=useState(false);const [account,setAccount]=useState<Account|null>(null);
 useEffect(()=>{if(!authLoading&&!user?.isStaff)router.replace('/dashboard');},[authLoading,user?.isStaff,router]);
 useEffect(()=>{let active=true;if(!user?.isStaff)return;setLoading(true);setError('');setIssues([]);setSelected(null);setAccount(null);
 apiClient.get<{issues:Issue[]}>(`/admin/quality?days=${days}`).then(r=>{if(active)setIssues(r.data.issues);}).catch(()=>{if(active)setError('Impossible de charger les problèmes. Réessayez.');}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};
 },[user?.isStaff,days,refresh]);
 useEffect(()=>{let active=true;setAccounts([]);setAccountError('');if(!selected)return;setAccountsLoading(true);
 apiClient.get<{accounts:Account[]}>(`/admin/quality/${selected.key}/accounts?days=${days}`).then(r=>{if(active)setAccounts(r.data.accounts);}).catch(()=>{if(active)setAccountError('Impossible de charger les comptes.');}).finally(()=>{if(active)setAccountsLoading(false);});return()=>{active=false;};
 },[selected,days]);
 if(!user?.isStaff)return null;
 return <PageLayout><PageHeader title="Qualité produit" subtitle="Repérez les difficultés récurrentes et priorisez les améliorations à partir des comptes touchés."/>
 <div className="flex flex-wrap items-center justify-between gap-4 mb-6"><label className="text-sm">Période <select aria-label="Période" value={days} onChange={e=>setDays(e.target.value)} className="ml-2 rounded-md border border-input bg-background p-2"><option value="7">7 derniers jours</option><option value="30">30 derniers jours</option></select></label><Button variant="outline" onClick={()=>setRefresh(v=>v+1)} disabled={loading}>Actualiser</Button></div>
 <p className="text-sm text-muted-foreground mb-5">50 groupes maximum, classés par comptes touchés puis par fréquence. La comparaison porte sur les {days} jours précédents. Les clics répétés d’un même compte ne multiplient pas le nombre de comptes touchés.</p>
 {loading&&<p role="status">Chargement des problèmes…</p>}{error&&<p role="alert">{error}</p>}
 {!loading&&!error&&issues.length===0&&<p>Aucun problème enregistré sur cette période. Cela ne garantit pas l’absence de difficultés non mesurées.</p>}
 <div className="divide-y divide-border rounded-lg border border-border bg-card">{issues.map(issue=><article key={issue.key} className="p-5 space-y-3">
 <div className="flex flex-wrap justify-between gap-3"><div><p className="text-xs text-muted-foreground">{issue.area}</p><h2 className="text-base font-semibold">{issue.title}</h2></div><Button variant="outline" size="sm" onClick={()=>setSelected(issue)}>Voir les {issue.accounts} comptes</Button></div>
 <p className="text-sm"><strong>{issue.accounts} comptes touchés</strong> · {issue.occurrences} occurrences · {issue.previousaccounts} comptes sur la période précédente</p>
 <p className="text-sm">Piste à examiner : {issue.nextStep}</p>
 {issue.source==='csv'&&<p className="text-sm text-muted-foreground">{issue.analyzedaccounts} comptes ont ensuite analysé un fichier du même nom avec succès sous 7 jours. Ce n’est pas une confirmation d’import ; les tentatives récentes ont moins de recul.</p>}
 <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Détails du regroupement</summary><p className="break-all mt-2">{issue.route} · {issue.code}</p><p>Première occurrence dans la fenêtre observée : {new Date(issue.firstseen).toLocaleString('fr-FR')} · Dernière : {new Date(issue.lastseen).toLocaleString('fr-FR')}</p></details>
 </article>)}</div>
 {selected&&<section aria-label="Comptes touchés" className="mt-6 border border-border rounded-lg p-5"><div className="flex items-center justify-between gap-3"><h2 className="font-semibold">{selected.title} · comptes touchés</h2><Button variant="ghost" onClick={()=>setSelected(null)}>Fermer</Button></div><p className="text-xs text-muted-foreground">Les 50 comptes les plus touchés. Ouvrez le suivi pour examiner les références et les nouvelles tentatives.</p>{accountsLoading&&<p role="status">Chargement…</p>}{accountError&&<p role="alert">{accountError}</p>}<ul className="divide-y divide-border">{accounts.map(a=><li key={a.id} className="flex justify-between items-center gap-3 py-3"><span>{a.name} · {a.occurrences} occurrences</span><Button size="sm" variant="outline" onClick={()=>setAccount(a)}>Ouvrir le suivi</Button></li>)}</ul></section>}
 <p className="mt-6 text-xs text-muted-foreground">Cette vue utilise les incidents enregistrés. Elle ne mesure pas encore les abandons ni le taux de réussite complet des parcours. Une baisse des erreurs ne prouve pas à elle seule l’effet d’un correctif.</p>
 <AccountSupportPanel account={account} onClose={()=>setAccount(null)}/>
 </PageLayout>;
}
