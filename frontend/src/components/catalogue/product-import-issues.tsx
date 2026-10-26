export function ProductImportIssues({ customfields }: { customfields: unknown }) {
  const raw = customfields && typeof customfields === 'object' ? (customfields as Record<string, unknown>)._importIssues : null;
  const issues = Array.isArray(raw) ? raw.filter(issue => issue && typeof issue.message === 'string') : [];
  if (!issues.length) return null;
  return <details className="my-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
    <summary className="cursor-pointer font-medium">Valeurs à vérifier dans le flux source ({issues.length})</summary>
    <p className="mt-2 text-muted-foreground">Constat du dernier import CSV/TSV, avant enrichissement. Une correction dans la fiche ne corrige pas le fichier source.</p>
    <ul className="mt-2 list-disc space-y-1 pl-5">{issues.map((issue, index) => <li key={index}>{issue.message}</li>)}</ul>
  </details>;
}
