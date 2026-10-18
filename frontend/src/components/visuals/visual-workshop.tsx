"use client";
/* eslint-disable @next/next/no-img-element -- Merchant images and expiring storage URLs must load directly. */
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useLocale } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, ImagePlus, Loader2, Play, Square } from 'lucide-react';
import { apiClient } from '@/lib/api';
import { buildLocalizedPath, getLocalePrefixForLocale } from '@/lib/locale-navigation';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { PageHeader, PageLayout } from '@/components/layout';
import styles from './visual-workshop.module.css';

type Placement={x:number;y:number;width:number;height:number};
type Config={name:string;mode:'ai'|'campaign';prompt:string;asset:string|null;placement:Placement};
type Scene={id:string;name:string;config:Config;preview:string|null};
type Product={id:string;title:string;imageurl:string|null;category:string|null};
type Result={id:string;itemid:string;title:string;sourceurl:string;status:'pending'|'processing'|'generated'|'failed'|'applied';preview:string|null;error:string|null;appliedas:string|null};
type Batch={id:string;scene:Config;results:Result[]};
type History={id:string;scene:Config;total:number;completed:number};
const base='/visual-workshop';
const empty:Config={name:'',mode:'ai',prompt:'',asset:null,placement:{x:25,y:25,width:50,height:65}};
const input='w-full rounded-md border border-input bg-background px-3 py-2 text-sm';
function message(e:unknown) {const error=e as {response?:{data?:{message?:string}};message?:string};return error.response?.data?.message || error.message || 'Opération impossible.';}
async function fileBase64(file:File) {return new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(new Error('Fichier illisible'));r.readAsDataURL(file);});}

export function VisualWorkshop() {
 const locale=useLocale();const params=useSearchParams();
 const [step,setStep]=useState( params.get('products') && params.get('step')!=='products' ? 2 : 1 );
 const [showHistory,setShowHistory]=useState(false);
 const [trial,setTrial]=useState<Result|null>(null);
 const [trialScene,setTrialScene]=useState('');
 const [seriesStarted,setSeriesStarted]=useState(false);
 const [decorName,setDecorName]=useState('');
 const [config,setConfig]=useState<Config>(empty);const [preview,setPreview]=useState<string|null>(null);
 const [sceneId,setSceneId]=useState('');const [scenes,setScenes]=useState<Scene[]>([]);
 const [quota,setQuota]=useState({remaining:0,cap:0,used:0});
 const [products,setProducts]=useState<Product[]>([]);const [categories,setCategories]=useState<string[]>([]);
 const [feed,setFeed]=useState('');const [feeds,setFeeds]=useState<{id:string;name:string}[]>([]);
 const [search,setSearch]=useState('');const [category,setCategory]=useState('');const [offset,setOffset]=useState(0);const [total,setTotal]=useState(0);
 const [selected,setSelected]=useState<Set<string>>(()=>new Set((params.get('products') || '').split(',').filter(Boolean).slice(0,50)));
 const [batch,setBatch]=useState<Batch|null>(null);const [history,setHistory]=useState<History[]>([]);
 const [confirmation,setConfirmation]=useState<{message:string;run:()=>Promise<void>}|null>(null);
 const confirmAction=(message:string,run:()=>Promise<void>)=>setConfirmation({message,run});
 const [busy,setBusy]=useState(false);const [running,setRunning]=useState(false);const [loadingProducts,setLoadingProducts]=useState(false);
 const [error,setError]=useState('');const [notice,setNotice]=useState('');
 const creationBatch=useRef<Batch|null>(null);
 const stop=useRef(false);const alive=useRef(true);const loadId=useRef(0);const batchLoadId=useRef(0);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;stop.current=true;};},[]);
 const refresh=useCallback(async()=>{
  const [s,h]=await Promise.all([apiClient.get<{scenes:Scene[];quota:typeof quota}>(`${base}/scenes`),apiClient.get<History[]>(`${base}/batches`)]);
  if(alive.current){setScenes(s.data.scenes);setQuota(s.data.quota);setHistory(h.data);}
 },[]);
 useEffect(()=>{void refresh().catch(e=>setError(message(e)));},[refresh]);
 useEffect(()=>{
  const id=++loadId.current;let cancelled=false;setLoadingProducts(true);
  const timer=setTimeout(()=>{void apiClient.get<{items:Product[];total:number;categories:string[];feeds?:{id:string;name:string}[]}>(`${base}/products?search=${encodeURIComponent(search)}&category=${encodeURIComponent(category)}&feed=${encodeURIComponent(feed)}&offset=${offset}`).then(({data})=>{
   if(!cancelled && id===loadId.current && alive.current){setProducts(data.items);setTotal(data.total);setCategories(data.categories);setFeeds(data.feeds || []);}
  }).catch(e=>{if(!cancelled && id===loadId.current && alive.current)setError(message(e));}).finally(()=>{if(!cancelled && id===loadId.current && alive.current)setLoadingProducts(false);});},250);
  return()=>{clearTimeout(timer);cancelled=true;};
 },[search,category,offset,feed]);
 function updateSelection(value:Set<string>|((previous:Set<string>)=>Set<string>)){setSelected(value);setTrial(null);setTrialScene('');setBatch(null);setSeriesStarted(false);}
 function edit(patch:Partial<Config>){setConfig(c=>({...c,...patch}));setSceneId('');setTrial(null);setTrialScene('');setBatch(null);setSeriesStarted(false);setNotice('');}
 async function action(fn:()=>Promise<void>){setBusy(true);setError('');setNotice('');try{await fn();}catch(e){if(alive.current)setError(message(e));}finally{if(alive.current)setBusy(false);}}
 async function loadBatch(id:string){const seq=++batchLoadId.current;const {data}=await apiClient.get<Batch>(`${base}/batches/${id}`);if(alive.current && seq===batchLoadId.current)setBatch(data);return data;}
 async function runBatch(id:string,max:number=50){
  setRunning(true);stop.current=false;setError('');
  try{for(let i=0;i<max && !stop.current && alive.current;i++){
   const {data}=await apiClient.post<{done:boolean;error?:string}>(`${base}/batches/${id}/next`,{});
   await loadBatch(id);if(data.error)setError(data.error);if(data.done)break;
  }}catch(e){if(alive.current)setError(message(e));}
  finally{await refresh().catch(()=>{});if(alive.current){setRunning(false);setNotice('Les visuels restent en brouillon. Validez chaque résultat avant de l’appliquer.');}}
 }
 async function start(previewOnly:boolean){
  const ids=previewOnly ? [...selected].slice(0,1) : [...selected].filter(id=>id!==trial?.itemid);
  if(!ids.length)return;
  const cost=config.mode==='ai'?ids.length:0;
  confirmAction(`${previewOnly?'Créer un essai pour':'Créer les visuels de'} ${ids.length} produit(s) — ${cost} crédit(s) IA maximum. Vous validerez les images avant leur ajout au catalogue.`,async()=>{
   let saved=sceneId;
   if(!saved){
    const {data}=await apiClient.post<Scene>(`${base}/scenes`,{...config,name:config.name.trim() || config.prompt.trim().slice(0,60) || 'Fond de campagne'});
    saved=data.id;setSceneId(saved);
   }
   const {data}=await apiClient.post<{id:string}>(`${base}/batches`,{sceneId:saved,itemIds:ids,requestKey:crypto.randomUUID()});
   setStep(3);setShowHistory(false);
   setSeriesStarted(!previewOnly);
   if(previewOnly){setTrial(null);setTrialScene('');}
   await loadBatch(data.id);await runBatch(data.id,ids.length);
   if(previewOnly){const result=await loadBatch(data.id);const example=result.results.find(r=>r.status==='generated');if(example){setTrial(example);setTrialScene(saved);}}
  });
 }
 const locked=busy||running;
 const pending=batch?.results.filter(r=>r.status==='pending').length || 0;
 const remaining=[...selected].filter(id=>id!==trial?.itemid).length;
 const trialValid=!!trial && trialScene===sceneId;
 const displayedResults=batch ? [...(trialValid && !showHistory && !batch.results.some(r=>r.id===trial.id) ? [trial!] : []),...batch.results] : [];
 const complete=batch?.results.filter(r=>['generated','applied','failed'].includes(r.status)).length || 0;
 return <PageLayout>
  <Link className="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground" href={buildLocalizedPath('/optimiser',getLocalePrefixForLocale(locale))}><ArrowLeft size={16}/>Retour à Optimiser</Link>
  <PageHeader title="Visuels IA" subtitle="Un décor pour vos produits, en trois étapes." actions={<Button variant="outline" disabled={locked} onClick={()=>{if(showHistory)setBatch(creationBatch.current);else{creationBatch.current=batch;setBatch(null);}setShowHistory(v=>!v);}}>{showHistory?"Revenir à ma création":"Mes créations"}</Button>}/>
  {error&&<div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
  {notice&&<p role="status" className="mb-4 text-sm text-muted-foreground">{notice}</p>}
  {!showHistory&&<nav aria-label="Étapes de création" className={styles.steps}>{['Produits','Décor','Résultat'].map((label,i)=><button key={label} aria-label={`${i+1} ${label}`} aria-current={step===i+1?'step':undefined} disabled={locked || (i===1&&!selected.size) || (i===2&&!batch)} onClick={()=>setStep(i+1)} className={styles.step}><span className={styles.number}>{i+1}</span><span>{label}<small>{['Votre sélection','L’ambiance souhaitée','Essayer et valider'][i]}</small></span></button>)}</nav>}

  {!showHistory&&step===2&&<div className="max-w-4xl space-y-6">
   <section className="space-y-5">
    <h2 className="text-lg font-semibold">Quel décor pour vos produits ?</h2><p className="text-sm text-muted-foreground">{selected.size} produit(s) sélectionné(s) · {quota.remaining} crédits disponibles</p>
    <details><summary className="cursor-pointer text-sm text-muted-foreground">Réutiliser un décor</summary><label className="mt-3 block space-y-2 text-sm"><span>Décors précédents</span><select className={input} disabled={locked} value={sceneId} onChange={e=>{const s=scenes.find(s=>s.id===e.target.value);setSceneId(s?.id || '');setConfig(s?.config || empty);setPreview(s?.preview || null);setTrial(null);setTrialScene('');setBatch(null);setSeriesStarted(false);}}><option value="">Nouvelle scène</option>{scenes.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label></details>
    <fieldset disabled={locked} className="space-y-5">
     <div className="flex gap-2" role="group" aria-label="Mode de création">{(['ai','campaign'] as const).map(mode=><Button className={styles.mode} key={mode} variant={config.mode===mode?'default':'outline'} aria-pressed={config.mode===mode} onClick={()=>edit({mode})}>{mode==='ai'?'Décrire mon décor':'Importer mon fond'}</Button>)}</div>
     <p className="text-sm text-muted-foreground">{config.mode==='ai'?'Le décor s’adapte à chaque produit. Vérifiez sa fidélité avant application.':'Le fond reste intact hors de la zone produit. Les packshots doivent être détourés sur fond transparent. Sortie : 1 500 × 1 500 px.'}</p>
     {config.mode==='ai'&&<label className="block space-y-2 text-sm"><span>{config.mode==='ai'?'Décrivez la scène':'Description du décor à générer (facultatif)'}</span><textarea className={input} rows={4} maxLength={2000} placeholder="Salle de bain lumineuse, pierre claire et lumière naturelle. Garder le produit fidèle à l’original." value={config.prompt} onChange={e=>edit({prompt:e.target.value})}/></label>}
     <details open={config.mode==='campaign' || !!preview}><summary className="cursor-pointer text-sm text-muted-foreground">{config.mode==='campaign'?'Votre fond de campagne':'Ajouter une référence visuelle (facultatif)'}</summary><div className="mt-3 flex flex-wrap items-center gap-3">
      <label className="cursor-pointer rounded-md border px-3 py-2 text-sm"><ImagePlus className="mr-2 inline" size={16}/>Importer un fond<input aria-label="Importer un fond" className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;void action(async()=>{if(f.size>6*1024*1024)throw new Error('Image trop volumineuse (6 Mo maximum).');const {data}=await apiClient.post<{asset:string;url:string}>(`${base}/assets`,{base64:await fileBase64(f)});edit({asset:data.asset});setPreview(data.url);});}}/></label>
      {config.mode==='ai'&&<Button variant="outline" disabled={!config.prompt.trim() || quota.remaining<1} onClick={()=>{confirmAction('Créer ce fond consomme 1 génération IA.',async()=>{const {data}=await apiClient.post<{asset:string;url:string}>(`${base}/background`,{prompt:config.prompt});edit({asset:data.asset});setPreview(data.url);await refresh();});}}>Générer ce décor seul · 1 crédit</Button>}
      {preview&&<Button variant="ghost" onClick={()=>{edit({asset:null});setPreview(null);}}>Retirer</Button>}
     </div>
     <div className="relative mt-4 aspect-square max-w-md overflow-hidden rounded-lg border bg-muted/30">
      {preview? <img src={preview} alt="Fond de la scène" className="h-full w-full object-contain"/>:<div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-sm text-muted-foreground"><ImagePlus size={32}/>{config.mode==='ai'?'Ajoutez une référence visuelle ou décrivez simplement votre scène.':'Importez votre fond de campagne.'}</div>}
      {config.mode==='campaign'&&<div className="absolute flex items-center justify-center border-2 border-dashed border-primary bg-primary/10 text-xs text-primary" style={{left:`${config.placement.x}%`,top:`${config.placement.y}%`,width:`${config.placement.width}%`,height:`${config.placement.height}%`}}>Zone produit</div>}
     </div>
     </details>
     {config.mode==='campaign'&&<details><summary className="cursor-pointer text-sm text-muted-foreground">Ajuster le placement</summary><div className="grid grid-cols-2 gap-3">{(['x','y','width','height'] as const).map(key=><label key={key} className="text-sm">{{x:'Position horizontale',y:'Position verticale',width:'Largeur',height:'Hauteur'}[key]} (%)<input className={input} type="number" min={0} max={100} value={config.placement[key]} onChange={e=>edit({placement:{...config.placement,[key]:Number(e.target.value)}})}/></label>)}</div></details>}
    </fieldset>
    <div className={styles.footer}><Button variant="ghost" disabled={locked} onClick={()=>setStep(1)}>Retour aux produits</Button><Button variant="accent" className={styles.primary} disabled={locked || !selected.size || (config.mode==='ai'?!config.prompt.trim():!config.asset) || (config.mode==='ai'&&quota.remaining<1)} onClick={()=>void start(true)}>Créer mon essai · {config.mode==='ai'?1:0} crédit <ArrowRight size={16}/></Button><span className="text-xs text-muted-foreground">Sur un seul produit, avant de lancer la série.</span></div>
   </section>
  </div>}
  {!showHistory&&step===1&&
   <section className="max-w-4xl space-y-4">
    <div className={styles.actionBar}><h2 className="text-lg font-semibold">Quels produits mettre en scène ?</h2><Button variant="accent" className={styles.primary} disabled={locked||!selected.size} onClick={()=>setStep(2)}>Choisir le décor <ArrowRight size={16}/></Button></div><p className="text-sm text-muted-foreground">Catalogue de votre compte · {selected.size} produit(s) sélectionné(s) sur 50 maximum. Combinez plusieurs sources et catégories.</p>
    <div className="flex flex-col gap-3 sm:flex-row"><input aria-label="Rechercher des produits" className={input} placeholder="Nom ou référence produit" value={search} disabled={locked} onChange={e=>{setSearch(e.target.value);setOffset(0);}}/><select aria-label="Source" className={input} value={feed} disabled={locked} onChange={e=>{setFeed(e.target.value);setCategory('');setOffset(0);}}><option value="">Toutes les sources</option>{feeds.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select><select aria-label="Catégorie" className={input} value={category} disabled={locked} onChange={e=>{setCategory(e.target.value);setOffset(0);}}><option value="">Toutes les catégories</option>{categories.map(c=><option key={c} value={c}>{c}</option>)}</select></div>
    <div className="flex items-center justify-between text-sm"><button disabled={locked||loadingProducts} onClick={()=>updateSelection(prev=>new Set([...prev,...products.filter(p=>p.imageurl).map(p=>p.id)].slice(0,50)))} className="underline underline-offset-4">{selected.size?'Ajouter cette page':'Sélectionner cette page'}</button><button disabled={locked} className="text-muted-foreground" onClick={()=>updateSelection(new Set())}>Effacer la sélection</button></div>
    <div aria-busy={loadingProducts} className="max-h-[600px] overflow-auto border-y">
     {loadingProducts?<p className="p-6 text-sm text-muted-foreground">Chargement…</p>:!products.length?<p className="p-6 text-sm text-muted-foreground">Aucun produit dans cette sélection.</p>:products.map(p=><label key={p.id} className="flex cursor-pointer items-center gap-3 border-b py-3 last:border-0 hover:bg-muted/30"><input type="checkbox" checked={selected.has(p.id)} disabled={locked||!p.imageurl||(!selected.has(p.id)&&selected.size>=50)} onChange={e=>updateSelection(prev=>{const next=new Set(prev);if(e.target.checked)next.add(p.id);else next.delete(p.id);return next;})}/>{p.imageurl&&<img alt="" src={p.imageurl} className="h-14 w-14 shrink-0 rounded object-contain"/>}<span className="min-w-0"><span className="block text-sm font-medium">{p.title}</span><span className="block truncate text-xs text-muted-foreground">{p.imageurl?p.category || 'Sans catégorie':'Image source manquante'}</span></span></label>)}
    </div>
    <div className="flex justify-between text-sm"><Button variant="ghost" disabled={locked||offset===0} onClick={()=>setOffset(v=>Math.max(0,v-50))}>Précédent</Button><span className="self-center text-muted-foreground">{total} produits</span><Button variant="ghost" disabled={locked||offset+50>=total} onClick={()=>setOffset(v=>v+50)}>Suivant</Button></div>
    <p className="text-xs text-muted-foreground">La sélection est conservée quand vous changez de source, de catégorie ou de page.</p>
   </section>}
  {(showHistory||step===3)&&
  <section className="space-y-5">
   <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">{showHistory?'Mes créations':trialValid&&!seriesStarted?'Votre essai est prêt':'Vos visuels'}</h2>{showHistory&&<select aria-label="Lots enregistrés" className={`${input} sm:max-w-md`} value={batch?.id || ''} disabled={locked} onChange={e=>{if(e.target.value)void action(async()=>{await loadBatch(e.target.value);});}}><option value="">Ouvrir un lot</option>{history.map(h=><option key={h.id} value={h.id}>{h.scene.name} · {h.completed}/{h.total} visuels</option>)}</select>}</div>
   {!showHistory&&<div className="flex flex-wrap items-center gap-3"><Button variant="outline" disabled={locked} onClick={()=>setStep(2)}>Ajuster le décor</Button>{trialValid&&remaining>0&&!seriesStarted&&<Button variant="accent" className={styles.primary} disabled={locked || (config.mode==='ai'&&quota.remaining<remaining)} onClick={()=>void start(false)}><Play size={16}/>Créer les visuels des {remaining} autres produits · {config.mode==='ai'?remaining:0} crédits</Button>}</div>}
   {!showHistory&&trialValid&&<details><summary className="cursor-pointer text-sm text-muted-foreground">Enregistrer ce décor pour plus tard</summary><div className="mt-3 flex max-w-md gap-2"><input aria-label="Nom du décor" className={input} placeholder="Ex. Campagne soins de jour" maxLength={100} value={decorName} disabled={locked} onChange={e=>setDecorName(e.target.value)}/><Button variant="outline" disabled={locked||!decorName.trim()} onClick={()=>void action(async()=>{const {data}=await apiClient.post<Scene>(`${base}/scenes`,{...config,name:decorName.trim()});setConfig(data.config);setSceneId(data.id);setTrialScene(data.id);await refresh();setNotice('Décor enregistré.');})}>Enregistrer</Button></div></details>}
   {!batch?<p className="text-sm text-muted-foreground">Vos lots sont enregistrés. Vous pourrez reprendre les produits en attente après avoir quitté l’atelier.</p>:<>
    <div className="mb-4 flex flex-wrap items-center gap-3 text-sm"><span>{batch.scene.name} · {complete}/{batch.results.length} traités</span>{running?<><Loader2 className="animate-spin" size={16}/><Button variant="outline" onClick={()=>{stop.current=true;setNotice('Arrêt demandé : le produit en cours se termine.');}}><Square size={14}/>Arrêter après ce produit</Button></>:pending>0&&<Button disabled={busy} variant="outline" onClick={()=>void runBatch(batch.id)}>Reprendre les {pending} produits en attente</Button>}<Button variant="ghost" disabled={locked} onClick={()=>void action(async()=>{await loadBatch(batch.id);})}>Actualiser</Button></div>
    <p className="mb-4 text-sm text-muted-foreground">L’original est conservé. Une image supplémentaire convient aux campagnes sans remplacer le packshot principal.</p>
    <div className={displayedResults.length===1?"max-w-lg":"grid gap-6 sm:grid-cols-2 xl:grid-cols-3"}>{displayedResults.map(r=><article key={r.id} className="min-w-0"><div className="relative aspect-square overflow-hidden rounded-lg bg-muted/30">{r.preview?<img src={r.preview} alt={`Visuel proposé pour ${r.title}`} className="h-full w-full object-contain"/>:<div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">{r.status==='failed'?r.error:r.status==='processing'?'Traitement en cours. Actualisez avant de relancer un autre lot.':'En attente'}</div>}</div><h3 className="mt-3 text-sm font-medium">{r.title}</h3><a href={r.sourceurl} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground underline">Voir l’original</a>{r.status==='generated'&&<div className="mt-3 flex flex-wrap gap-2">{(['additional','primary'] as const).map(target=><Button size="sm" className={target==='additional'?styles.primary:undefined} variant={target==='additional'?'accent':'outline'} key={target} disabled={locked} onClick={()=>{const apply=async()=>{await apiClient.post(`${base}/results/${r.id}/apply`,{target});await loadBatch(batch.id);if(trial?.id===r.id)setTrial({...trial,status:'applied',appliedas:target});setNotice('Visuel appliqué à la fiche produit.');};if(target==='primary')confirmAction('Remplacer l’image principale ? L’original sera conservé parmi les images supplémentaires.',apply);else void action(apply);}}>{target==='additional'?'Ajouter au produit':'Image principale'}</Button>)}</div>}{r.status==='applied'&&<p className="mt-3 flex items-center gap-1 text-sm text-green-700"><Check size={14}/>Appliqué · {r.appliedas==='primary'?'principale':'supplémentaire'}</p>}</article>)}</div>
   </>}
  </section>}
 <Dialog open={!!confirmation} onOpenChange={open=>{if(!open)setConfirmation(null);}}><DialogContent><DialogTitle>Confirmer l’opération</DialogTitle><DialogDescription>{confirmation?.message}</DialogDescription><DialogFooter><Button variant="outline" onClick={()=>setConfirmation(null)}>Annuler</Button><Button variant="accent" className={styles.primary} onClick={()=>{const run=confirmation?.run;setConfirmation(null);if(run)void action(run);}}>Confirmer</Button></DialogFooter></DialogContent></Dialog>
 </PageLayout>;
}
