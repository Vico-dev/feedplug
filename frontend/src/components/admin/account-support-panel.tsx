"use client";
import { useEffect, useRef, useState } from 'react';
import { apiClient } from '@/lib/api';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

import { ImportAttempts } from './import-attempts';

type SupportEvent = { key: string; kind: string; summary: string; route: string | null; httpstatus: number | null; requestid: string | null; userid: string | null; createdat: string; incident: boolean; resolution: 'open' | 'resolved' };
type SupportData = { users: Array<{ id: string; email: string; lastLoginAt: string | null }>; lastActiveAt: string | null; events: SupportEvent[]; hasMore: boolean };
const date = (value: string | null) => value ? new Date(value).toLocaleString('fr-FR') : 'Pas encore enregistrée';
const labels: Record<string, string> = { login: 'Connexion', import: 'Import', export: 'Export', ai: 'IA', api_error: 'Incident serveur', browser_error: 'Incident navigateur' };
export function AccountSupportPanel({ account, onClose }: { account: { id: string; name: string } | null; onClose: () => void }) {
  const [data, setData] = useState<SupportData | null>(null);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState('all');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const request = useRef(0);
  useEffect(() => { setPage(1); setFilter('all'); setData(null); }, [account?.id]);
  useEffect(() => {
    const current = ++request.current;
    if (!account) return;
    setLoading(true); setError(''); setData(null);
    apiClient.get<SupportData>(`/admin/accounts/${encodeURIComponent(account.id)}/activity?page=${page}&filter=${filter}`)
      .then(response => { if (request.current === current) setData(response.data); })
      .catch(() => { if (request.current === current) setError('Impossible de charger le suivi. Réessayez ; si le problème persiste, vérifiez la migration de suivi client.'); })
      .finally(() => { if (request.current === current) setLoading(false); });
    return () => { request.current = current + 1; };
  }, [account, page, filter, refresh]);
  async function resolve(event: SupportEvent) {
    if (!account || saving) return;
    const current = request.current;
    setSaving(event.key); setError('');
    try {
      const status = event.resolution === 'resolved' ? 'open' : 'resolved';
      await apiClient.patch(`/admin/accounts/${encodeURIComponent(account.id)}/incidents`, { eventKey: event.key, status });
      if (current === request.current) setData(previous => previous && ({ ...previous, events: previous.events.map(row => row.key === event.key ? { ...row, resolution: status } : row) }));
    } catch { if (current === request.current) setError('Le statut n’a pas pu être enregistré.'); }
    finally { setSaving(null); }
  }
  return <Dialog open={!!account} onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
      <div className="sticky -top-6 z-10 border-b border-border bg-background pb-3 pt-2 pr-7">
      <DialogTitle>Activité et incidents · {account?.name}</DialogTitle>
      <DialogDescription>Vue interne FeedPlug · événements des 90 derniers jours. Les connexions et l’activité sont enregistrées à partir de l’activation de ce suivi.</DialogDescription>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="text-sm">Afficher <select aria-label="Filtrer l’activité" className="ml-2 rounded-md border border-input bg-background p-2" value={filter} onChange={e => { setPage(1); setFilter(e.target.value); }}>
          {Object.entries({ all: 'Tout', incidents: 'Incidents', login: 'Connexions', import: 'Imports', export: 'Exports', ai: 'IA' }).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <Button variant="outline" size="sm" disabled={loading} onClick={() => setRefresh(value => value + 1)}>Actualiser</Button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {loading && <p role="status" className="text-sm text-muted-foreground">Chargement du suivi…</p>}
      {data && <>
        <div className="space-y-2 border-b border-border pb-4 text-sm">
          <p><strong>Dernière activité :</strong> {date(data.lastActiveAt)}</p>
          <p className="text-xs text-muted-foreground">Interaction avec l’application, regroupée par tranches de 5 minutes ; ce n’est pas un indicateur de présence en ligne.</p>
          {data.users.map(user => <p key={user.id}>{user.email} · dernière connexion : {date(user.lastLoginAt)}</p>)}
        </div>
        {account && <ImportAttempts key={`${account.id}:${refresh}`} accountId={account.id} />}
        <h3 className="mt-4 font-medium">Journal d’activité et incidents</h3>
        {data.events.length === 0 ? <p className="py-6 text-sm text-muted-foreground">Aucun événement pour ce filtre sur les 90 derniers jours.</p> : <ol className="divide-y divide-border">
          {data.events.map(event => <li key={event.key} className="py-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted-foreground">{date(event.createdat)} · {labels[event.kind] || event.kind}</p>
                <p className="mt-1 break-words text-sm font-medium">{event.summary}</p>
                {event.userid && <p className="mt-1 text-xs text-muted-foreground">{data.users.find(user => user.id === event.userid)?.email || 'Ancien utilisateur'}</p>}
                {event.incident && <p className="mt-1 text-xs">{event.resolution === 'resolved' ? 'Résolu' : 'À traiter'}</p>}
                <details className="mt-2 text-xs text-muted-foreground"><summary className="cursor-pointer">Références techniques</summary><p className="mt-1 break-all">{event.route}{event.httpstatus ? ` · HTTP ${event.httpstatus}` : ''}<br />Référence : {event.requestid || event.key}</p></details>
              </div>
              {event.incident && <Button size="sm" variant="outline" disabled={!!saving} onClick={() => void resolve(event)}>{saving === event.key ? 'Enregistrement…' : event.resolution === 'resolved' ? 'Rouvrir' : 'Marquer résolu'}</Button>}
            </div>
          </li>)}
        </ol>}
        <div className="flex items-center justify-between border-t border-border pt-4"><Button size="sm" variant="outline" disabled={page === 1 || loading} onClick={() => setPage(value => value - 1)}>Précédent</Button><span className="text-sm">Page {page}</span><Button size="sm" variant="outline" disabled={!data.hasMore || loading} onClick={() => setPage(value => value + 1)}>Suivant</Button></div>
      </>}
    </DialogContent>
  </Dialog>;
}
