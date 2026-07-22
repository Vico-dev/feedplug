"use client";

import { AlertCircle, CheckCircle2, Loader2, SearchX } from "lucide-react";

export interface ImpactSample {
  itemId: string | null;
  field: string | null;
  before: string | number | null;
  after: string | number | null;
  excluded?: boolean;
}

export interface ImpactPreviewData {
  matchedCount: number;
  totalCount: number;
  samples: ImpactSample[];
}

interface ImpactPreviewProps {
  loading: boolean;
  error: string | null;
  data: ImpactPreviewData | null;
  /** Nom du flux échantillonné (affiché quand aucun flux n'est explicitement ciblé). */
  sampleFeedName?: string | null;
  fieldLabel?: (field: string | null) => string;
}

function formatValue(value: string | number | null): string {
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

const cellStyle: React.CSSProperties = {
  padding: "10px 12px",
  fontSize: 13,
  lineHeight: 1.5,
  verticalAlign: "top",
  borderBottom: "1px solid var(--line)",
};

const headCellStyle: React.CSSProperties = {
  padding: "8px 12px",
  fontSize: 11,
  fontWeight: 600,
  textTransform: "uppercase",
  letterSpacing: "0.08em",
  color: "var(--ink-3)",
  textAlign: "left",
  borderBottom: "1px solid var(--line)",
  backgroundColor: "var(--paper-2)",
};

/**
 * Aperçu d'impact d'une règle (dry-run) : « X produits affectés sur Y »
 * + tableau AVANT → APRÈS sur l'échantillon renvoyé par
 * POST /api/v1/rules/preview ({ feedId, rule, sampleSize }).
 */
export function ImpactPreview({ loading, error, data, sampleFeedName, fieldLabel }: ImpactPreviewProps) {
  const labelOf = fieldLabel || ((field: string | null) => field || "—");

  const container = (children: React.ReactNode) => (
    <div
      style={{
        border: "1px solid var(--line)",
        borderRadius: "var(--r-lg)",
        backgroundColor: "var(--surface)",
        padding: 16,
      }}
    >
      {children}
    </div>
  );

  if (loading) {
    return container(
      <div style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--ink-3)", fontSize: 13 }}>
        <Loader2 size={16} className="animate-spin" style={{ color: "var(--accent)" }} />
        Analyse de l&apos;impact sur votre flux…
      </div>
    );
  }

  if (error) {
    return container(
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <AlertCircle size={16} style={{ color: "var(--danger)", flexShrink: 0, marginTop: 2 }} />
        <div>
          <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "var(--danger)" }}>
            Impossible de calculer l&apos;aperçu d&apos;impact
          </p>
          <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--ink-3)" }}>{error}</p>
        </div>
      </div>
    );
  }

  if (!data) return null;

  if (data.matchedCount === 0) {
    return container(
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <SearchX size={16} style={{ color: "var(--ink-3)", flexShrink: 0, marginTop: 2 }} />
        <div>
          <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "var(--ink)" }}>
            Aucun produit affecté sur {data.totalCount} analysé{data.totalCount > 1 ? "s" : ""}
          </p>
          <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--ink-3)" }}>
            Aucun produit ne correspond aux conditions. Vérifiez le champ, l&apos;opérateur ou la
            valeur de vos conditions.
          </p>
        </div>
      </div>
    );
  }

  return container(
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <CheckCircle2 size={16} style={{ color: "var(--success)" }} />
        <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "var(--ink)" }}>
          {data.matchedCount} produit{data.matchedCount > 1 ? "s" : ""} affecté
          {data.matchedCount > 1 ? "s" : ""} sur {data.totalCount}
        </p>
        {sampleFeedName ? (
          <span style={{ fontSize: 12, color: "var(--ink-3)" }}>
            Échantillon prélevé sur le flux « {sampleFeedName} »
          </span>
        ) : null}
      </div>

      {data.samples.length === 0 ? (
        <p style={{ margin: 0, fontSize: 12, color: "var(--ink-3)" }}>
          Les produits correspondent aux conditions mais la valeur resterait identique — la règle
          n&apos;aurait pas d&apos;effet visible sur cet échantillon.
        </p>
      ) : (
        <div style={{ overflowX: "auto", border: "1px solid var(--line)", borderRadius: "var(--r-md)" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 560 }}>
            <thead>
              <tr>
                <th style={headCellStyle}>Produit</th>
                <th style={headCellStyle}>Champ</th>
                <th style={headCellStyle}>Avant</th>
                <th style={headCellStyle}>Après</th>
              </tr>
            </thead>
            <tbody>
              {data.samples.map((sample, index) => (
                <tr key={`${sample.itemId ?? "item"}-${index}`}>
                  <td style={{ ...cellStyle, color: "var(--ink-3)", fontSize: 12, maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {sample.itemId ?? "—"}
                  </td>
                  <td style={{ ...cellStyle, color: "var(--ink-2)", whiteSpace: "nowrap" }}>
                    {sample.excluded ? "—" : labelOf(sample.field)}
                  </td>
                  <td
                    style={{
                      ...cellStyle,
                      color: "var(--danger)",
                      opacity: 0.75,
                      textDecoration: "line-through",
                      textDecorationThickness: "1px",
                      maxWidth: 280,
                      overflowWrap: "anywhere",
                    }}
                  >
                    {formatValue(sample.before)}
                  </td>
                  <td style={{ ...cellStyle, color: "var(--success)", fontWeight: 500, maxWidth: 280, overflowWrap: "anywhere" }}>
                    {sample.excluded ? (
                      <span
                        style={{
                          display: "inline-block",
                          padding: "2px 8px",
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 600,
                          backgroundColor: "var(--danger-bg)",
                          color: "var(--danger)",
                          textDecoration: "none",
                        }}
                      >
                        Exclu du flux
                      </span>
                    ) : (
                      formatValue(sample.after)
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p style={{ margin: 0, fontSize: 11, color: "var(--ink-4)" }}>
        Simulation sans enregistrement : aucun produit n&apos;est modifié tant que la règle
        n&apos;est pas appliquée.
      </p>
    </div>
  );
}
