"use client";
import { useId, useState } from 'react';
import { Search, X } from 'lucide-react';
import { mappedPreview, reviewMapping } from '@/lib/mapping-review';

export type CostBasis = Partial<Record<'cost_of_goods_sold' | 'shipping', 'HT' | 'TTC' | 'unknown'>>;

export function MappingColumnPicker({ label, value, columns, onChange }: { label: string; value: string; columns: string[]; onChange: (value: string) => void }) {
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const id = useId();
  const filtered = columns.filter(column => column === value || column.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  return <div className="min-w-0 space-y-1">
    {searching && <input aria-label={`Rechercher une colonne pour ${label}`} placeholder="Rechercher une colonne…" value={search} onChange={e => setSearch(e.target.value)} className="w-full rounded border border-input bg-background px-3 py-2 text-sm" />}
    <div className="flex items-center gap-1">
      <select id={id} aria-label={`Colonne pour ${label}`} value={value} onChange={e => { onChange(e.target.value); setSearch(''); setSearching(false); }} className="min-w-0 flex-1 rounded border border-input bg-background px-3 py-2 text-sm">
        <option value="">Ne pas associer</option>
        {value && !columns.includes(value) && <option value={value}>{value} (colonne absente)</option>}
        {filtered.map(column => <option key={column} value={column}>{column}</option>)}
      </select>
      {columns.length > 12 && <button type="button" aria-label={`Rechercher une colonne pour ${label}`} aria-expanded={searching} onClick={() => { setSearching(!searching); setSearch(''); }} className="rounded p-2 text-muted-foreground hover:bg-muted"><Search size={18} /></button>}
      <button type="button" disabled={!value} onClick={() => { onChange(''); setSearch(''); }} aria-label={`Retirer l’association ${label}`} title="Retirer l’association sans supprimer la colonne source" className="rounded p-2 text-muted-foreground hover:bg-muted disabled:opacity-30"><X size={18} /></button>
    </div>
    {search && filtered.filter(column => column !== value).length === 0 && <p className="text-xs text-muted-foreground">Aucune autre colonne correspondante.</p>}
  </div>;
}

export function CostBasisFields({ mapping, value, onChange }: { mapping: Record<string, string>; value: CostBasis; onChange: (next: CostBasis) => void }) {
  const fields = (['cost_of_goods_sold', 'shipping'] as const).filter(key => mapping[key]);
  if (!fields.length) return null;
  return <fieldset className="my-4 rounded border border-border bg-background p-4">
    <legend className="px-1 text-sm font-semibold">Montants de la source</legend>
    <p className="mb-3 text-sm text-muted-foreground">Précisez si les coûts incluent les taxes. Cette indication est conservée pour toute la source ; les montants restent inchangés, sans conversion HT/TTC à l’import ou à l’export.</p>
    <div className="flex flex-wrap gap-4">{fields.map(key => <label key={key} className="flex flex-col gap-1 text-sm">
      {key === 'shipping' ? 'Frais d’expédition' : 'Coût des marchandises'}
      <select value={value[key] || 'unknown'} onChange={e => onChange({ ...value, [key]: e.target.value as 'HT' | 'TTC' | 'unknown' })} className="rounded border border-input bg-background px-3 py-2">
        <option value="unknown">Non précisé / à vérifier</option><option value="HT">HT — hors taxes</option><option value="TTC">TTC — taxes comprises</option>
      </select>
    </label>)}</div>
  </fieldset>;
}

export function MappingReview({ rows, mapping }: { rows?: Record<string, unknown>[]; mapping: Record<string, string> }) {
  if (!rows?.length) return <p className="my-3 text-sm text-muted-foreground">Aucun échantillon disponible pour vérifier les valeurs.</p>;
  const issues = reviewMapping(rows, mapping);
  const preview = mappedPreview(rows.slice(0, 3), mapping);
  return <section className="my-4 rounded border border-border bg-background p-4" aria-label="Vérification des valeurs">
    <h4 className="text-sm font-semibold">Vérification sur {rows.length} produits de l’échantillon</h4>
    <p className="mt-1 text-sm text-muted-foreground">Mise à jour selon vos associations. Ce contrôle ne valide pas le catalogue entier ni l’acceptation par les canaux.</p>
    {issues.length ? <div role="status" className="my-3 rounded bg-amber-50 p-3 text-sm text-amber-900">
      <p className="font-medium">{issues.length} point{issues.length > 1 ? 's' : ''} à vérifier avant l’import</p>
      <ul className="mt-1 list-inside list-disc">{issues.slice(0, 12).map((issue, i) => <li key={i}>Produit {issue.row} : {issue.message}</li>)}</ul>
      {issues.length > 12 && <p>Et {issues.length - 12} autres points dans cet échantillon.</p>}
    </div> : <p className="my-3 text-sm text-muted-foreground">Aucune incohérence détectée dans les valeurs contrôlées. Les champs non associés ne sont pas contrôlés.</p>}
    <div className="space-y-1 text-sm">{preview.map((row, i) => <p key={i} className="break-words rounded bg-muted p-2"><strong>{String(row.title || `Produit ${i + 1}`)}</strong>{row.price !== undefined && row.price !== '' ? ` · ${String(row.price)}` : ' · Prix non renseigné'}</p>)}</div>
  </section>;
}
