"use client";
import { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api';
type Category={id:string;label:string};
export function GoogleCategoryPicker({value,onChange,readOnly=false}:{value:string;onChange?:(value:string)=>void;readOnly?:boolean}){
 const [query,setQuery]=useState('');
 const [items,setItems]=useState<Category[]>([]);
 const [selected,setSelected]=useState<Category|null>(null);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState(false);
 useEffect(()=>{
  let active=true;setItems([]);setSelected(null);setError(false);setLoading(true);
  const timer=setTimeout(()=>{
   apiClient.get<{items:Category[];selected:Category|null}>(`/ingestion/google-categories?q=${encodeURIComponent(query)}&value=${encodeURIComponent(value)}`)
    .then(({data})=>{if(active){setItems(data.items);setSelected(data.selected);}})
    .catch(()=>{if(active)setError(true);}).finally(()=>{if(active)setLoading(false);});
  },200);
  return()=>{active=false;clearTimeout(timer);};
 },[query,value]);
 if(readOnly)return <p className="break-words text-sm">{selected ? `${selected.label} · ${selected.id}` : value || 'Non renseignée'}</p>;
 return <div className="space-y-2">
  <p className="break-words text-sm">{selected ? `${selected.label} · ${selected.id}` : value ? `Valeur actuelle : ${value}` : 'Aucune catégorie sélectionnée'}</p>
  <input aria-label="Rechercher une catégorie Google" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Rechercher par nom ou identifiant…" className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" />
  {loading && <p role="status" className="text-xs text-muted-foreground">Recherche…</p>}
  {error && <p role="alert" className="text-sm text-destructive">Recherche indisponible. La valeur actuelle est conservée. Modifiez la recherche pour réessayer.</p>}
  {!loading && !error && value && !selected && <p className="text-xs text-amber-700">Valeur non reconnue dans le référentiel chargé. Choisissez une catégorie pour la remplacer.</p>}
  {!loading && !error && query && !items.length && <p role="status" className="text-sm text-muted-foreground">Aucun résultat. Essayez un terme plus général.</p>}
  {!!items.length && <div className="max-h-56 overflow-y-auto rounded-md border border-border" aria-label="Catégories Google proposées">{items.map(item=><button key={item.id} type="button" onClick={()=>{onChange?.(item.id);setQuery('');}} className="block w-full border-b border-border px-3 py-2 text-left text-sm hover:bg-muted focus:bg-muted">{item.label} <span className="text-muted-foreground">· {item.id}</span></button>)}</div>}
  <p className="text-xs text-muted-foreground">Choisissez la catégorie la plus précise. La sélection sera enregistrée avec la fiche produit.</p>
  {value && <button type="button" onClick={()=>onChange?.('')} className="text-xs text-muted-foreground underline">Retirer la catégorie</button>}
 </div>;
}
