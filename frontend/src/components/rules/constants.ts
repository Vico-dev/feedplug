/**
 * Constantes partagées du constructeur de règles (Optimiser).
 * Miroir frontend des contrats backend-marketing/rules/schemas.js.
 */

/** Actions de contenu pouvant être scopées par canal via params.target. */
export const TARGETABLE_ACTION_TYPES = [
  "set_value",
  "copy_field",
  "template",
  "search_replace",
  "concat",
  "lookup_table",
  "text_transform",
  "truncate",
];

/**
 * Le backend n'accepte target que pour field = 'title' ou 'description'.
 * Les variantes UI (descriptionText / descriptionHtml) sont normalisées
 * vers 'description' au moment de l'envoi.
 */
export const TARGET_FIELD_MAP: Record<string, "title" | "description"> = {
  title: "title",
  description: "description",
  descriptionText: "description",
  descriptiontext: "description",
  descriptionHtml: "description",
  descriptionhtml: "description",
};

export function isChannelTargetableField(field?: string): boolean {
  return Boolean(field && TARGET_FIELD_MAP[field]);
}

export const TARGET_PLATFORM_OPTIONS = [
  { value: "", label: "Tous les canaux (défaut)" },
  { value: "gmc", label: "Google Shopping" },
  { value: "meta", label: "Meta" },
  { value: "amazon", label: "Amazon" },
  { value: "chatgpt", label: "ChatGPT" },
];

export function targetPlatformLabel(platform?: string): string {
  return (
    TARGET_PLATFORM_OPTIONS.find((option) => option.value === platform)?.label ||
    platform ||
    "Tous les canaux"
  );
}

/** Les 9 transformations texte du moteur (libellés FR). */
export const TEXT_TRANSFORM_OPTIONS = [
  { value: "uppercase", label: "MAJUSCULES" },
  { value: "lowercase", label: "minuscules" },
  { value: "capitalize_first", label: "1re lettre en capitale" },
  { value: "capitalize_words", label: "Chaque Mot En Capitale" },
  { value: "strip_html", label: "Retirer le HTML" },
  { value: "remove_linebreaks", label: "Retirer les sauts de ligne" },
  { value: "normalize_whitespace", label: "Normaliser les espaces" },
  { value: "remove_digits", label: "Retirer les chiffres" },
  { value: "keep_digits_only", label: "Ne garder que les chiffres" },
];

export function textTransformLabel(transform?: string): string {
  return (
    TEXT_TRANSFORM_OPTIONS.find((option) => option.value === transform)?.label ||
    transform ||
    "transformation"
  );
}

/** Limite backend sur le nombre de paires d'une table de correspondance. */
export const LOOKUP_TABLE_MAX_ENTRIES = 500;
