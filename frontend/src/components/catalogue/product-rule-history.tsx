export function ProductRuleHistory({ customfields, revisions = [] }: { customfields: unknown; revisions?: Array<{ snapshot?: { customfields?: unknown } }> }) {
  const entries = [customfields, ...revisions.map(revision => revision.snapshot?.customfields)].flatMap(fields => {
    const history = fields && typeof fields === "object" ? (fields as Record<string, unknown>)._ruleHistory : null;
    return Array.isArray(history) ? history : [];
  });
  const history = [...new Map(entries.filter(entry => entry && typeof entry === "object").map(entry => [JSON.stringify(entry), entry])).values()]
    .sort((a, b) => String(a.appliedAt).localeCompare(String(b.appliedAt))).slice(-30);
  if (!history.length) return null;
  const display = (value: unknown) => value == null ? "Non renseigné" : typeof value === "string" ? value : JSON.stringify(value);
  return <section className="mb-6 rounded-xl border border-border p-4" aria-label="Modifications par les règles">
    <h3 className="font-semibold">Modifications par les règles</h3>
    <p className="mt-1 text-sm text-muted-foreground">Les 30 dernières modifications conservées. Les valeurs actuelles peuvent avoir été modifiées ensuite.</p>
    <div className="mt-3 space-y-3">{history.slice().reverse().filter(entry => entry && typeof entry === "object").map((entry, index) => {
      const change = entry as Record<string, unknown>;
      return <details key={index} className="rounded-lg border border-border p-3">
        <summary className="cursor-pointer text-sm"><strong>{String(change.ruleName || "Règle")}</strong> · {String(change.field || "Champ")} · {new Date(String(change.appliedAt)).toLocaleString("fr-FR")}{change.target ? " · Version de diffusion" : " · Catalogue"}</summary>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Avant</dt><dd className="whitespace-pre-wrap break-words">{display(change.before)}</dd></div>
          <div><dt className="text-muted-foreground">Après application</dt><dd className="whitespace-pre-wrap break-words">{display(change.after)}</dd></div>
        </dl>
      </details>;
    })}</div>
  </section>;
}
