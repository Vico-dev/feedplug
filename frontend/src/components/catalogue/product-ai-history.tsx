import { ProductRuleHistory } from './product-rule-history';

type Change = { field: string; before: unknown; after: unknown; scope?: string };
type Entry = { id: string; appliedAt: string; platform: string; destinationId?: string; changes: Change[] };
const labels: Record<string, string> = { title: 'Titre', description: 'Description', highlights: 'Points forts', imageUrl: 'Image' };
export function ProductAiHistory({ customfields, revisions = [] }: { customfields: unknown; revisions?: Parameters<typeof ProductRuleHistory>[0]['revisions'] }) {
  const entries = [customfields, ...revisions.map(r => r.snapshot?.customfields)].flatMap(value => {
    const raw = value && typeof value === 'object' ? (value as Record<string, unknown>)._aiHistory : null;
    return Array.isArray(raw) ? raw.filter((entry): entry is Entry => !!entry && typeof entry.id === 'string' && Array.isArray(entry.changes)) : [];
  });
  const history = [...new Map(entries.map(entry => [entry.id, entry])).values()]
    .sort((a, b) => b.appliedAt.localeCompare(a.appliedAt)).slice(0, 30);
  const display = (value: unknown) => value == null || value === '' ? 'Non renseigné' : Array.isArray(value) ? value.join('\n') : String(value);
  return <section className="mb-6 rounded-xl border border-border p-4" aria-label="Historique des optimisations IA">
    <h3 className="font-semibold">Optimisations IA appliquées</h3>
    <p className="mt-1 text-sm text-muted-foreground">Les 30 dernières applications conservées, avec leurs valeurs avant et après. Les propositions non appliquées ne figurent pas ici.</p>
    {!history.length && <p className="mt-3 text-sm text-muted-foreground">Aucune application enregistrée depuis l’activation de cet historique. Les anciennes versions restent dans l’historique des modifications ci-dessous.</p>}
    <div className="mt-3 space-y-3">{history.map(entry => <details key={entry.id} className="rounded-lg border border-border p-3">
      <summary className="cursor-pointer text-sm font-medium">{new Date(entry.appliedAt).toLocaleString('fr-FR')} · {entry.platform.toUpperCase()} · {entry.destinationId ? 'Version de destination' : 'Version globale'}</summary>
      {entry.destinationId && <p className="mt-2 break-all text-xs text-muted-foreground">Destination : {entry.destinationId}</p>}
      {entry.changes.map((change, index) => <div key={index} className="mt-4">
        <h4 className="text-sm font-medium">{labels[change.field] || change.field} · {change.scope === 'catalogue' ? 'Fiche produit' : 'Diffusion'}</h4>
        <dl className="mt-2 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Avant</dt><dd className="max-h-64 overflow-auto whitespace-pre-wrap break-words">{display(change.before)}</dd></div>
          <div><dt className="text-muted-foreground">Après application</dt><dd className="max-h-64 overflow-auto whitespace-pre-wrap break-words">{display(change.after)}</dd></div>
        </dl>
      </div>)}
    </details>)}</div>
  </section>;
}
