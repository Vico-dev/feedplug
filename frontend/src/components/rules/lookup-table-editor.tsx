"use client";

import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LOOKUP_TABLE_MAX_ENTRIES } from "./constants";

export interface LookupMapping {
  from: string;
  to: string;
}

interface LookupTableEditorProps {
  mappings: LookupMapping[];
  caseInsensitive: boolean;
  keepUnmatched: boolean;
  onChange: (updates: {
    mappings?: LookupMapping[];
    caseInsensitive?: boolean;
    keepUnmatched?: boolean;
  }) => void;
}

/**
 * Éditeur de paires « de → vers » pour l'action lookup_table.
 * Max 500 paires (limite backend), options case-insensitive et
 * « conserver la valeur si non trouvée » (cochée par défaut).
 */
export function LookupTableEditor({
  mappings,
  caseInsensitive,
  keepUnmatched,
  onChange,
}: LookupTableEditorProps) {
  const rows = mappings.length > 0 ? mappings : [{ from: "", to: "" }];
  const atLimit = rows.length >= LOOKUP_TABLE_MAX_ENTRIES;

  const updateRow = (index: number, updates: Partial<LookupMapping>) => {
    onChange({
      mappings: rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...updates } : row)),
    });
  };

  const addRow = () => {
    if (atLimit) return;
    onChange({ mappings: [...rows, { from: "", to: "" }] });
  };

  const removeRow = (index: number) => {
    const next = rows.filter((_, rowIndex) => rowIndex !== index);
    onChange({ mappings: next.length > 0 ? next : [{ from: "", to: "" }] });
  };

  const checkboxLabelStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontSize: 13,
    color: "var(--ink-2)",
    cursor: "pointer",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <label style={{ fontSize: 13, fontWeight: 600, color: "var(--ink-2)" }}>
          Paires de correspondance
        </label>
        <span style={{ fontSize: 12, color: atLimit ? "var(--warning)" : "var(--ink-3)" }}>
          {rows.length} / {LOOKUP_TABLE_MAX_ENTRIES}
        </span>
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
          maxHeight: 260,
          overflowY: "auto",
          paddingRight: 2,
        }}
      >
        {rows.map((row, index) => (
          <div key={index} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Input
              value={row.from}
              onChange={(event) => updateRow(index, { from: event.target.value })}
              placeholder="Valeur d'origine (ex: chaussure)"
              style={{ flex: 1 }}
            />
            <span style={{ fontSize: 13, color: "var(--ink-3)", flexShrink: 0 }}>→</span>
            <Input
              value={row.to}
              onChange={(event) => updateRow(index, { to: event.target.value })}
              placeholder="Nouvelle valeur (ex: basket)"
              style={{ flex: 1 }}
            />
            <button
              type="button"
              onClick={() => removeRow(index)}
              aria-label="Supprimer cette paire"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 30,
                height: 30,
                flexShrink: 0,
                border: "1px solid var(--line)",
                borderRadius: "var(--r-md)",
                background: "var(--surface)",
                color: "var(--ink-3)",
                cursor: "pointer",
              }}
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>

      <div>
        <Button type="button" variant="outline" size="sm" onClick={addRow} disabled={atLimit}>
          <Plus size={14} /> Ajouter une paire
        </Button>
        {atLimit ? (
          <p style={{ margin: "6px 0 0", fontSize: 12, color: "var(--warning)" }}>
            Limite de {LOOKUP_TABLE_MAX_ENTRIES} paires atteinte.
          </p>
        ) : null}
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
          paddingTop: 10,
          borderTop: "1px solid var(--line)",
        }}
      >
        <label style={checkboxLabelStyle}>
          <input
            type="checkbox"
            checked={caseInsensitive}
            onChange={(event) => onChange({ caseInsensitive: event.target.checked })}
            style={{ accentColor: "var(--accent)", width: 15, height: 15 }}
          />
          Ignorer les majuscules / minuscules
        </label>
        <label style={checkboxLabelStyle}>
          <input
            type="checkbox"
            checked={keepUnmatched}
            onChange={(event) => onChange({ keepUnmatched: event.target.checked })}
            style={{ accentColor: "var(--accent)", width: 15, height: 15 }}
          />
          Conserver la valeur si non trouvée
        </label>
        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: "var(--ink-3)" }}>
          Si la valeur du champ ne figure pas dans la table, elle est conservée telle quelle
          (recommandé). Décochez pour la vider dans ce cas.
        </p>
      </div>
    </div>
  );
}
