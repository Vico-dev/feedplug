"use client";

import { Select } from "@/components/ui/select";
import { TARGET_PLATFORM_OPTIONS, targetPlatformLabel } from "./constants";

interface ChannelTargetSelectProps {
  /** Plateforme ciblée ("" = tous les canaux). */
  value: string;
  onChange: (platform: string) => void;
}

/**
 * Portée par canal d'une action de contenu (title / description) :
 * envoie params.target = { platform } côté règle, omis si « tous ».
 */
export function ChannelTargetSelect({ value, onChange }: ChannelTargetSelectProps) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        padding: 14,
        backgroundColor: "var(--surface)",
        border: "1px solid var(--line)",
        borderRadius: "var(--r-lg)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <label
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: "var(--ink-2)",
            fontFamily: "var(--font-sans)",
          }}
        >
          Appliquer à
        </label>
        {value ? (
          <span
            style={{
              padding: "3px 10px",
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 600,
              backgroundColor: "var(--accent-bg)",
              color: "var(--accent)",
            }}
          >
            {targetPlatformLabel(value)} uniquement
          </span>
        ) : null}
      </div>

      <Select value={value} onChange={(event) => onChange(event.target.value)}>
        {TARGET_PLATFORM_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>

      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.55, color: "var(--ink-3)" }}>
        {value
          ? `Avec un canal choisi, la valeur ne s'applique que sur le flux envoyé à ${targetPlatformLabel(value)} : les autres canaux conservent leur valeur actuelle.`
          : "Par défaut, la transformation modifie la valeur pour tous les canaux de diffusion. Choisissez un canal pour ne modifier que son flux de sortie."}
      </p>
    </div>
  );
}
