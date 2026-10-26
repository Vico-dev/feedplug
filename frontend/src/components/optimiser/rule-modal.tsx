"use client";

import { validateRuleConditions } from '@/lib/rule-condition-validation';
import { useEffect, useMemo, useState } from "react";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Stepper } from "@/components/ui/stepper";
import { Switch } from "@/components/ui/switch";
import { ChannelTargetSelect } from "@/components/rules/channel-target-select";
import { LookupTableEditor } from "@/components/rules/lookup-table-editor";
import { ImpactPreview, type ImpactPreviewData } from "@/components/rules/impact-preview";
import {
  TARGETABLE_ACTION_TYPES,
  TARGET_FIELD_MAP,
  TEXT_TRANSFORM_OPTIONS,
  isChannelTargetableField,
  targetPlatformLabel,
  textTransformLabel,
} from "@/components/rules/constants";
import type { ActionJson, ConditionJson, ConditionItem, Rule } from "./types";

const COMMON_OPERATORS = [
  { value: "date_before", label: "date avant" },
  { value: "date_after", label: "date après" },
  { value: "date_between", label: "date entre (jours inclus)" },
  { value: "date_older_than", label: "remonte à plus de X jours" },
  { value: "equals", label: "égale" },
  { value: "not_equals", label: "différent de" },
  { value: "contains", label: "contient" },
  { value: "not_contains", label: "ne contient pas" },
  { value: "is_empty", label: "est vide" },
  { value: "is_not_empty", label: "n'est pas vide" },
];

const ADVANCED_OPERATORS = [
  { value: "starts_with", label: "commence par" },
  { value: "ends_with", label: "finit par" },
  { value: "not_in", label: "n'est pas dans la liste" },
  { value: "lt", label: "inférieur à (<)" },
  { value: "lte", label: "inférieur ou égal à (≤)" },
  { value: "gt", label: "supérieur à (>)" },
  { value: "gte", label: "supérieur ou égal à (≥)" },
  { value: "between", label: "entre" },
  { value: "length_gt", label: "longueur >" },
  { value: "length_lt", label: "longueur <" },
  { value: "in", label: "dans la liste" },
  { value: "regex", label: "correspond a une regex" },
];

const CONDITION_OPERATORS = [...COMMON_OPERATORS, ...ADVANCED_OPERATORS];

const ACTION_TYPES = [
  {
    value: "set_value",
    label: "Definir une valeur",
    description: "Remplacer un champ cible par une valeur fixe.",
  },
  {
    value: "template",
    label: "Reecrire avec un format",
    description: "Composer un champ a partir de plusieurs attributs.",
  },
  {
    value: "copy_field",
    label: "Copier un autre champ",
    description: "Reprendre une donnee existante dans un autre champ.",
  },
  {
    value: "calculate",
    label: "Calculer une nouvelle valeur",
    description: "Appliquer une formule de prix, de remise ou de marge.",
  },
  {
    value: "search_replace",
    label: "Rechercher / remplacer",
    description: "Nettoyer ou harmoniser un texte deja present.",
  },
  {
    value: "concat",
    label: "Concatener plusieurs champs",
    description: "Assembler plusieurs attributs dans l'ordre voulu.",
  },
  {
    value: "lookup_table",
    label: "Table de correspondance",
    description: "Convertir des valeurs via des paires « de → vers ».",
  },
  {
    value: "text_transform",
    label: "Transformation de texte",
    description: "Majuscules, nettoyage HTML, espaces… en un clic.",
  },
  {
    value: "truncate",
    label: "Tronquer",
    description: "Limiter la longueur d'un champ sans couper les mots.",
  },
  {
    value: "exclude",
    label: "Exclure de la diffusion",
    description: "Retirer du canal cible sans toucher a la source.",
  },
  {
    value: "ai_fill",
    label: "Completer avec l'IA",
    description: "Lancer l'IA uniquement sur les cas qui le meritent.",
  },
];

const STEP_LABELS = [
  "1. Quand",
  "2. Alors",
  "3. Où",
];

interface FieldOption {
  value: string;
  label: string;
  source?: "preset" | "mapping" | "item" | "customfield" | "mixed";
}

const FIELD_LABELS: Record<string, string> = {
  title: "le titre",
  brand: "la marque",
  price: "le prix",
  sale_price: "le prix promotionnel",
  sku: "le SKU",
  descriptionText: "la description",
  descriptionHtml: "la description HTML",
  imageUrl: "l'image",
  additional_image_link: "les images supplémentaires",
  url: "l'URL produit",
  google_product_category: "la catégorie Google",
  product_type: "le type produit",
  availability: "la disponibilité",
  inventory: "le stock",
  currency: "la devise",
  item_group_id: "l'identifiant de groupe",
  gtin: "le GTIN",
  mpn: "le MPN",
  condition: "l'état",
  color: "la couleur",
  size: "la taille",
  material: "la matière",
  pattern: "le motif",
  gender: "le genre",
  age_group: "la tranche d'âge",
  shipping: "les informations de livraison",
  tax: "la taxe",
  "customfields.gtin": "le GTIN",
  "customfields.mpn": "le MPN",
  "customfields.condition": "l'état",
  "customfields.color": "la couleur",
  "customfields.size": "la taille",
  "customfields.material": "la matière",
  "customfields.pattern": "le motif",
  "customfields.gender": "le genre",
  "customfields.age_group": "la tranche d'âge",
  "customfields.shipping": "les informations de livraison",
  "customfields.tax": "la taxe",
};

const FIELD_OPTIONS: FieldOption[] = [
  { value: "createdat", label: "Date de création" },
  { value: "publishedat", label: "Date de publication" },
  { value: "updatedat", label: "Dernière modification" },
  { value: "title", label: "Titre" },
  { value: "brand", label: "Marque" },
  { value: "price", label: "Prix" },
  { value: "sale_price", label: "Prix promotionnel" },
  { value: "sku", label: "SKU" },
  { value: "descriptionText", label: "Description" },
  { value: "descriptionHtml", label: "Description HTML" },
  { value: "imageUrl", label: "Image principale" },
  { value: "additional_image_link", label: "Images supplémentaires" },
  { value: "url", label: "URL produit" },
  { value: "google_product_category", label: "Catégorie Google" },
  { value: "product_type", label: "Type produit" },
  { value: "availability", label: "Disponibilité" },
  { value: "inventory", label: "Stock" },
  { value: "currency", label: "Devise" },
  { value: "item_group_id", label: "Item group ID" },
  { value: "customfields.gtin", label: "GTIN" },
  { value: "customfields.mpn", label: "MPN" },
  { value: "customfields.condition", label: "État" },
  { value: "customfields.color", label: "Couleur" },
  { value: "customfields.size", label: "Taille" },
  { value: "customfields.material", label: "Matière" },
  { value: "customfields.pattern", label: "Motif" },
  { value: "customfields.gender", label: "Genre" },
  { value: "customfields.age_group", label: "Tranche d'âge" },
  { value: "customfields.shipping", label: "Livraison" },
  { value: "customfields.tax", label: "Taxe" },
].map((field) => ({ ...field, source: "preset" as const }));

type WizardStep = 1 | 2 | 3;

interface RuleModalProps {
  open: boolean;
  onClose: () => void;
  onSave: (data: Partial<Rule>) => Promise<{ id: string } | void>;
  onAbTestCreated?: () => void;
  rule: Rule | null;
  feeds: { id: string; name: string }[];
  channels: { key: string; label: string }[];
  destinations: { id: string; label: string; platformKey: string }[];
}

interface ApiError {
  response?: {
    data?: {
      message?: string;
      errors?: string[];
    };
  };
  message?: string;
}

interface DynamicFieldOption {
  key: string;
  label: string;
  source: "mapping" | "item" | "customfield" | "mixed";
  feedIds: string[];
}

interface FieldPickerProps {
  value?: string;
  onChange: (value: string) => void;
  options?: FieldOption[];
  placeholder?: string;
  className?: string;
}

function resolveAbTestPlatform(
  channels: { key: string; label: string }[],
  destinations: { id: string; label: string; platformKey: string }[],
  channelIds: string[] = [],
  destinationIds: string[] = [],
): string {
  if (channelIds.length > 0) return channelIds[0];
  const destinationPlatform = destinations.find((destination) => destination.id === destinationIds[0])?.platformKey;
  if (!destinationPlatform) return channels[0]?.key || "";
  const directMatch = channels.find((channel) => channel.key === destinationPlatform)?.key;
  if (directMatch) return directMatch;
  return channels.find((channel) => channel.key.startsWith(`${destinationPlatform}_`))?.key || destinationPlatform;
}

function humanizeField(field: string) {
  return field
    .replace(/^customfields\.|^customFields\./, "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function fieldLabel(field?: string) {
  if (!field) return "ce champ";
  return FIELD_LABELS[field] || humanizeField(field);
}

function fieldSelectLabel(field?: string) {
  return FIELD_OPTIONS.find((option) => option.value === field)?.label || (field ? humanizeField(field) : "Champ");
}

function operatorLabel(operator?: string) {
  return CONDITION_OPERATORS.find((item) => item.value === operator)?.label || operator || "correspond à";
}

function conditionSummary(conditionJson: ConditionJson) {
  const joiner = conditionJson.operator === "OR" ? " ou " : " et ";

  return conditionJson.conditions
    .map((condition) => {
      if (condition.operator === "is_empty" || condition.operator === "is_not_empty") {
        return `${fieldLabel(condition.field)} ${operatorLabel(condition.operator)}`;
      }

      if (condition.operator === "between") {
        const range = Array.isArray(condition.value) ? condition.value : ["…", "…"];
        return `${fieldLabel(condition.field)} entre ${range[0] ?? "…"} et ${range[1] ?? "…"}`;
      }

      return `${fieldLabel(condition.field)} ${operatorLabel(condition.operator)} ${condition.value ?? ""}`;
    })
    .join(joiner);
}

function actionSummary(actionJson: ActionJson) {
  const params = actionJson.params || {};
  const targetSuffix = params.target?.platform
    ? ` (uniquement sur ${targetPlatformLabel(params.target.platform)})`
    : "";

  switch (actionJson.type) {
    case "set_value":
      return `définir ${fieldLabel(params.field)} sur ${params.value ?? ""}${targetSuffix}`;
    case "template":
      return `réécrire ${fieldLabel(params.field)} avec ${params.template ?? ""}${targetSuffix}`;
    case "copy_field":
      return `copier ${fieldLabel(params.sourceField)} dans ${fieldLabel(params.field)}${targetSuffix}`;
    case "calculate":
      return `recalculer ${fieldLabel(params.field)} avec ${params.formula ?? ""}`;
    case "search_replace":
      return `remplacer ${params.pattern ?? ""} dans ${fieldLabel(params.field)}${targetSuffix}`;
    case "concat":
      return `concaténer plusieurs champs dans ${fieldLabel(params.field)}${targetSuffix}`;
    case "lookup_table": {
      const pairCount = (params.mappings || []).filter((mapping) => (mapping.from ?? "") !== "" || (mapping.to ?? "") !== "").length;
      return `convertir ${fieldLabel(params.field)} via une table de ${pairCount} paire(s)${targetSuffix}`;
    }
    case "text_transform":
      return `appliquer « ${textTransformLabel(params.transform)} » à ${fieldLabel(params.field)}${targetSuffix}`;
    case "truncate":
      return `tronquer ${fieldLabel(params.field)} à ${params.maxLength ?? "…"} caractères${targetSuffix}`;
    case "exclude":
      return "exclure les produits qui correspondent aux conditions";
    case "ai_fill":
      return `compléter ${fieldLabel(params.field)} avec l'IA`;
    default:
      return "appliquer une action";
  }
}

function normalizeConditionValue(operator: string, rawValue: string) {
  if (["is_empty", "is_not_empty"].includes(operator)) {
    return undefined;
  }

  if (["in", "not_in"].includes(operator)) {
    return rawValue
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
  }

  return rawValue;
}

function conditionValueToInputValue(
  value: Rule["conditionJson"]["conditions"][0]["value"],
  operator: string,
) {
  if (Array.isArray(value)) {
    return ["in", "not_in"].includes(operator) ? value.join(", ") : value.join(" ");
  }

  return value ?? "";
}

function getValuePlaceholder(field: string, operator: string) {
  if (operator === "regex") {
    return "Regex, ex: ^nike|adidas$";
  }

  if (["in", "not_in"].includes(operator)) {
    return "Valeurs séparées par des virgules";
  }

  if (["length_gt", "length_lt"].includes(operator)) {
    return "Nombre de caractères";
  }

  return `Valeur pour ${fieldSelectLabel(field).toLowerCase()}`;
}

function getActionDefaultParams(actionType: string, currentParams: ActionJson["params"]) {
  currentParams = { ...currentParams };
  if (actionType !== "set_value") delete currentParams.valueType;
  if (actionType === "exclude") {
    return {};
  }

  if (actionType === "ai_fill") {
    return { field: currentParams?.field || "title" };
  }

  if (actionType === "lookup_table") {
    return {
      ...currentParams,
      field: currentParams?.field || "title",
      mappings: currentParams?.mappings?.length ? currentParams.mappings : [{ from: "", to: "" }],
      caseInsensitive: currentParams?.caseInsensitive ?? false,
      keepUnmatched: currentParams?.keepUnmatched ?? true,
    };
  }

  if (actionType === "text_transform") {
    return {
      ...currentParams,
      field: currentParams?.field || "title",
      transform: currentParams?.transform || "uppercase",
    };
  }

  if (actionType === "truncate") {
    return {
      ...currentParams,
      field: currentParams?.field || "title",
      maxLength: currentParams?.maxLength ?? 150,
      smart: currentParams?.smart ?? true,
    };
  }

  if (actionType === "search_replace") {
    return {
      ...currentParams,
      field: currentParams?.field || "title",
      useRegex: currentParams?.useRegex ?? false,
    };
  }

  return { ...currentParams, field: currentParams?.field || "title" };
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : parseFloat(String(value ?? ""));
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Coercitions numériques attendues par le backend (schemas.js) :
 * between → [min, max] numérique, length_gt / length_lt → nombre >= 0.
 */
function buildConditionPayload(conditionJson: ConditionJson): ConditionJson {
  return {
    operator: conditionJson.operator,
    conditions: conditionJson.conditions.map((condition): ConditionItem => {
      if (condition.operator === "between") {
        const range = Array.isArray(condition.value) ? condition.value : [];
        return { ...condition, value: [toFiniteNumber(range[0]), toFiniteNumber(range[1])] };
      }
      if (condition.operator === "length_gt" || condition.operator === "length_lt") {
        return { ...condition, value: Math.max(0, toFiniteNumber(condition.value)) };
      }
      return { ...condition };
    }),
  };
}

/**
 * Prépare actionJson pour l'API : normalise la portée par canal (target
 * uniquement pour title/description, alias descriptionText → description),
 * nettoie les paires vides d'une table de correspondance et sécurise
 * les paramètres numériques de truncate.
 */
function buildActionPayload(actionJson: ActionJson): ActionJson {
  const params = { ...(actionJson.params || {}) };
  const targetPlatform = params.target?.platform;
  const normalizedTargetField = params.field ? TARGET_FIELD_MAP[params.field] : undefined;

  if (targetPlatform && TARGETABLE_ACTION_TYPES.includes(actionJson.type) && normalizedTargetField) {
    params.field = normalizedTargetField;
    params.target = { platform: targetPlatform };
  } else {
    delete params.target;
  }

  if (actionJson.type === "lookup_table") {
    params.mappings = (params.mappings || [])
      .filter((mapping) => (mapping.from ?? "") !== "" || (mapping.to ?? "") !== "")
      .map((mapping) => ({ from: mapping.from ?? "", to: mapping.to ?? "" }));
  }

  if (actionJson.type === "truncate") {
    params.maxLength = Math.min(5000, Math.max(1, Math.round(toFiniteNumber(params.maxLength, 150))));
    params.smart = params.smart !== false;
  }

  return { type: actionJson.type, params };
}

function FieldPicker({
  value,
  onChange,
  options = FIELD_OPTIONS,
  placeholder,
  className,
}: FieldPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const filteredOptions = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return normalizedQuery.length === 0
      ? options
      : options.filter((field) =>
          field.value.toLowerCase().includes(normalizedQuery) || field.label.toLowerCase().includes(normalizedQuery),
        );
  }, [options, query]);

  const detectedOptions = filteredOptions.filter((field) => field.source && field.source !== "preset");
  const suggestedOptions = filteredOptions.filter((field) => !field.source || field.source === "preset");
  const selectedOption = options.find((field) => field.value === value);
  const displayedValue = open ? query : (selectedOption?.label || value || "");

  return (
    <div className={`relative ${className || ""}`}>
      <Input
        value={displayedValue}
        onChange={(event) => {
          setQuery(event.target.value);
          onChange(event.target.value);
        }}
        placeholder={placeholder}
        onFocus={() => {
          setQuery("");
          setOpen(true);
        }}
        onBlur={() => {
          window.setTimeout(() => setOpen(false), 120);
        }}
      />

      {open ? (
        <div className="absolute left-0 top-[calc(100%+8px)] z-50 max-h-80 w-full min-w-[280px] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
          {detectedOptions.length > 0 ? (
            <div className="border-b border-slate-100 p-2">
              <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                Champs détectés dans le flux · {detectedOptions.length}
              </p>
              <div className="space-y-1">
                {detectedOptions.map((field) => (
                  <button
                    key={field.value}
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onChange(field.value);
                      setQuery("");
                      setOpen(false);
                    }}
                    className="flex w-full items-start justify-between rounded-xl px-3 py-2 text-left hover:bg-slate-50"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-900">{field.label}</p>
                      <p className="text-xs text-slate-500">{field.value}</p>
                    </div>
                    <span className="rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-700">
                      {field.source === "customfield" ? "Custom" : field.source === "mapping" ? "Mapping" : "Flux"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {suggestedOptions.length > 0 ? (
            <div className="p-2">
              <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                Suggestions
              </p>
              <div className="space-y-1">
                {suggestedOptions.map((field) => (
                  <button
                    key={field.value}
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onChange(field.value);
                      setQuery("");
                      setOpen(false);
                    }}
                    className="flex w-full items-start justify-between rounded-xl px-3 py-2 text-left hover:bg-slate-50"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-900">{field.label}</p>
                      <p className="text-xs text-slate-500">{field.value}</p>
                    </div>
                    <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-600">
                      Base
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {filteredOptions.length === 0 ? (
            <div className="px-4 py-3 text-xs text-slate-500">
              Aucun champ détecté pour cette recherche. Vous pouvez continuer avec la saisie libre.
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function RuleModal({
  open,
  onClose,
  onSave,
  onAbTestCreated,
  rule,
  feeds,
  channels,
  destinations,
}: RuleModalProps) {
  const [name, setName] = useState("");
  const [conditionJson, setConditionJson] = useState<ConditionJson>({
    operator: "AND",
    conditions: [{ field: "", operator: "equals", value: "" }],
  });
  const [actionJson, setActionJson] = useState<ActionJson>({
    type: "set_value",
    params: { field: "title", value: "" },
  });
  const [feedIds, setFeedIds] = useState<string[]>([]);
  const [channelIds, setChannelIds] = useState<string[]>([]);
  const [destinationIds, setDestinationIds] = useState<string[]>([]);
  const [runOnIngestion, setRunOnIngestion] = useState(true);
  const [priority, setPriority] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentStep, setCurrentStep] = useState<WizardStep>(1);

  const [createAbTest, setCreateAbTest] = useState(false);
  const [abTestName, setAbTestName] = useState("");
  const [abTestPlatform, setAbTestPlatform] = useState("");
  const [abTestControlPercent, setAbTestControlPercent] = useState(50);
  const [abTestVariantPercent, setAbTestVariantPercent] = useState(50);
  const [showAdvancedOperators, setShowAdvancedOperators] = useState(false);
  const [fieldOptionsLoading, setFieldOptionsLoading] = useState(false);
  const [fieldOptionsError, setFieldOptionsError] = useState<string | null>(null);
  const [dynamicFieldOptions, setDynamicFieldOptions] = useState<DynamicFieldOption[]>([]);
  const [concatFieldCandidate, setConcatFieldCandidate] = useState("");

  // Fenêtre de validité (soldes…) — valeurs "YYYY-MM-DD" des inputs date.
  const [validFrom, setValidFrom] = useState("");
  const [validTo, setValidTo] = useState("");

  // Aperçu d'impact (dry-run POST /rules/preview mode { feedId, rule })
  const [impactLoading, setImpactLoading] = useState(false);
  const [impactError, setImpactError] = useState<string | null>(null);
  const [impactData, setImpactData] = useState<ImpactPreviewData | null>(null);

  // Génération de règle par IA (POST /rules/generate) — pré-remplit le
  // formulaire depuis une instruction en langage naturel. Purement additif :
  // ne touche pas à la logique de sauvegarde, l'utilisateur relit et ajuste.
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const isEditing = Boolean(rule?.id);

  useEffect(() => {
    if (rule) {
      setName(rule.name);
      setConditionJson(rule.conditionJson || { operator: "AND", conditions: [{ field: "", operator: "equals", value: "" }] });
      setActionJson(rule.actionJson || { type: "set_value", params: { field: "title", value: "" } });
      setFeedIds(rule.feedIds || []);
      setChannelIds(rule.channelIds || []);
      setDestinationIds(rule.destinationIds || []);
      setRunOnIngestion(rule.runOnIngestion !== false);
      setPriority(rule.priority ?? 0);
      setValidFrom(rule.startDate ? String(rule.startDate).slice(0, 10) : "");
      setValidTo(rule.endDate ? String(rule.endDate).slice(0, 10) : "");
      setCreateAbTest(false);
      setAbTestName(rule.name ? `${rule.name} – A/B` : "");
      setAbTestPlatform(resolveAbTestPlatform(channels, destinations, rule.channelIds || [], rule.destinationIds || []));
      setAbTestControlPercent(50);
      setAbTestVariantPercent(50);
    } else {
      setName("");
      setConditionJson({ operator: "AND", conditions: [{ field: "", operator: "equals", value: "" }] });
      setActionJson({ type: "set_value", params: { field: "title", value: "" } });
      setFeedIds([]);
      setChannelIds([]);
      setDestinationIds([]);
      setRunOnIngestion(true);
      setPriority(0);
      setValidFrom("");
      setValidTo("");
      setCreateAbTest(false);
      setAbTestName("");
      setAbTestPlatform(resolveAbTestPlatform(channels, destinations));
      setAbTestControlPercent(50);
      setAbTestVariantPercent(50);
    }

    setCurrentStep(1);
    setError(null);
    setImpactData(null);
    setImpactError(null);
    setConcatFieldCandidate("");
    // Le formulaire doit être initialisé uniquement à l'ouverture ou quand la
    // règle éditée change. Les listes de canaux/destinations peuvent se
    // rafraîchir en arrière-plan ; les inclure ici effacerait les choix déjà
    // saisis juste avant l'enregistrement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, rule]);

  const stepSummary = useMemo(() => {
    return {
      when: conditionSummary(conditionJson),
      action: actionSummary(actionJson),
      scope: `${feedIds.length > 0 ? `${feedIds.length} flux` : "tous les flux"} · ${channelIds.length > 0 ? `${channelIds.length} canaux` : "tous les canaux"} · ${destinationIds.length > 0 ? `${destinationIds.length} destinations` : "toutes les destinations"}`,
    };
  }, [actionJson, channelIds.length, conditionJson, destinationIds.length, feedIds.length]);

  const availableFieldOptions = useMemo(() => {
    const merged = new Map(FIELD_OPTIONS.map((field) => [field.value, field]));

    for (const field of dynamicFieldOptions) {
      merged.set(field.key, {
        value: field.key,
        label: field.label || fieldSelectLabel(field.key),
        source: field.source,
      });
    }

    return Array.from(merged.values()).sort((left, right) => left.label.localeCompare(right.label, "fr"));
  }, [dynamicFieldOptions]);

  const dynamicFieldHint = useMemo(() => {
    if (fieldOptionsLoading) {
      return "Analyse des champs disponibles en cours...";
    }

    if (dynamicFieldOptions.length === 0) {
      return feedIds.length > 0
        ? "Aucun champ n'a été détecté automatiquement sur ce flux. Vous pouvez toujours saisir un champ manuellement."
        : "Sélectionnez un flux à l'étape 3 pour limiter les suggestions aux champs réellement présents dans ce flux.";
    }

    return feedIds.length > 0
      ? `${dynamicFieldOptions.length} champ(s) détecté(s) sur le flux sélectionné.`
      : `${dynamicFieldOptions.length} champ(s) détecté(s) sur vos flux. La liste se resserre automatiquement quand un flux est choisi.`;
  }, [dynamicFieldOptions.length, feedIds.length, fieldOptionsLoading]);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;

    const loadDynamicFields = async () => {
      setFieldOptionsLoading(true);
      setFieldOptionsError(null);
      try {
        const searchParams = new URLSearchParams();
        if (feedIds.length > 0) {
          searchParams.set("feedIds", feedIds.join(","));
        }
        searchParams.set("sampleSize", "250");
        const endpoint = `/ingestion/fields?${searchParams.toString()}`;
        const response = await apiClient.get<{ fields: DynamicFieldOption[] }>(endpoint);

        if (!cancelled) {
          setDynamicFieldOptions(response.data?.fields || []);
        }
      } catch {
        if (!cancelled) {
          setDynamicFieldOptions([]);
          setFieldOptionsError("Impossible de charger les champs du catalogue. Réessayez en fermant puis en rouvrant la règle.");
        }
      } finally {
        if (!cancelled) {
          setFieldOptionsLoading(false);
        }
      }
    };

    void loadDynamicFields();

    return () => {
      cancelled = true;
    };
  }, [feedIds, open]);

  useEffect(() => {
    setAbTestPlatform(resolveAbTestPlatform(channels, destinations, channelIds, destinationIds));
  }, [channelIds, channels, destinationIds, destinations]);

  const updateCondition = (index: number, updates: Partial<Rule["conditionJson"]["conditions"][0]>) => {
    setConditionJson((current) => ({
      ...current,
      conditions: current.conditions.map((condition, conditionIndex) =>
        conditionIndex === index ? { ...condition, ...updates } : condition,
      ),
    }));
  };

  const addCondition = () => {
    setConditionJson((current) => ({
      ...current,
      conditions: [...current.conditions, { field: "", operator: "equals", value: "" }],
    }));
  };

  const removeCondition = (index: number) => {
    setConditionJson((current) => ({
      ...current,
      conditions: current.conditions.filter((_, conditionIndex) => conditionIndex !== index),
    }));
  };

  const updateActionParams = (updates: Partial<ActionJson["params"]>) => {
    setActionJson((current) => ({
      ...current,
      params: { ...current.params, ...updates },
    }));
  };

  const showValueInput = (operator: string) => !["is_empty", "is_not_empty"].includes(operator);

  const goNext = () => {
    const issue = validateRuleConditions(conditionJson.conditions);
    if (currentStep === 1 && issue) { setError(issue); return; }
    setError(null);
    setCurrentStep((step) => (step < 3 ? ((step + 1) as WizardStep) : step));
  };

  const goBack = () => {
    setCurrentStep((step) => (step > 1 ? ((step - 1) as WizardStep) : step));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (validFrom && validTo && validFrom > validTo) {
      setError("Fenêtre de validité : la date de début doit précéder la date de fin.");
      return;
    }

    const issue = validateRuleConditions(conditionJson.conditions);
    if (issue) { setError(issue); return; }
    setSaving(true);

    try {
      const saved = await onSave({
        name: name.trim(),
        conditionJson: buildConditionPayload(conditionJson),
        actionJson: buildActionPayload(actionJson),
        feedIds,
        channelIds,
        destinationIds,
        runOnIngestion,
        ...(isEditing ? { priority } : {}),
        // Fenêtre de validité : début à 00:00 UTC, fin incluse jusqu'à 23:59 UTC.
        // null = effacer la fenêtre côté API.
        validFrom: validFrom ? `${validFrom}T00:00:00.000Z` : null,
        validTo: validTo ? `${validTo}T23:59:59.999Z` : null,
      });
      const ruleId = saved?.id ?? rule?.id;

      if (createAbTest && ruleId && abTestPlatform) {
        await apiClient.post("/ab-tests", {
          ruleId,
          name: abTestName.trim() || `${name.trim()} – A/B`,
          platform: abTestPlatform,
          controlPercent: abTestControlPercent,
          variantPercent: abTestVariantPercent,
        });
        onAbTestCreated?.();
      }

      onClose();
    } catch (error: unknown) {
      const apiError = error as ApiError;
      setError(apiError.response?.data?.message || apiError.message || "Erreur lors de l'enregistrement");
    } finally {
      setSaving(false);
    }
  };

  // Flux servant d'échantillon : le premier flux ciblé par la règle,
  // sinon le premier flux du compte (règle « tous les flux »).
  const sampleFeed = useMemo(() => {
    const feedId = feedIds[0] || feeds[0]?.id || null;
    if (!feedId) return null;
    return { id: feedId, name: feeds.find((feed) => feed.id === feedId)?.name || feedId };
  }, [feedIds, feeds]);

  const handlePreview = async () => {
    const issue = validateRuleConditions(conditionJson.conditions);
    if (issue) { setImpactError(issue); setImpactData(null); return; }
    if (!sampleFeed) {
      setImpactData(null);
      setImpactError("Aucun flux disponible : importez d'abord un flux produit pour prévisualiser l'impact.");
      return;
    }

    setImpactLoading(true);
    setImpactError(null);
    setImpactData(null);

    try {
      const response = await apiClient.post<ImpactPreviewData>("/rules/preview", {
        feedId: sampleFeed.id,
        sampleSize: 20,
        rule: {
          name: name.trim() || "Prévisualisation",
          conditionJson: buildConditionPayload(conditionJson),
          actionJson: buildActionPayload(actionJson),
          feedIds,
          channelIds,
          destinationIds,
          runOnIngestion,
          ...(isEditing ? { priority } : {}),
          // validFrom/validTo volontairement omis : on simule ce que la règle
          // fera PENDANT sa fenêtre, même si celle-ci n'a pas encore commencé.
        },
      });
      setImpactData({
        matchedCount: response.data.matchedCount || 0,
        totalCount: response.data.totalCount || 0,
        samples: response.data.samples || [],
      });
    } catch (error: unknown) {
      const apiError = error as ApiError;
      setImpactError(
        apiError.response?.data?.errors?.join(", ") ||
          apiError.response?.data?.message ||
          apiError.message ||
          "Impossible de générer la prévisualisation",
      );
    } finally {
      setImpactLoading(false);
    }
  };

  // Génère une règle depuis l'instruction en langage naturel et pré-remplit le
  // formulaire. L'utilisateur relit/ajuste avant de sauvegarder (rien d'auto).
  const handleGenerateWithAi = async () => {
    const instruction = aiPrompt.trim();
    if (instruction.length < 3) {
      setAiError("Décrivez la règle en quelques mots.");
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const response = await apiClient.post<{ rule: Rule }>("/rules/generate", {
        instruction,
        columns: availableFieldOptions.map((field) => field.value),
      });
      const generated = response.data.rule;
      if (generated?.name) setName(generated.name);
      if (generated?.conditionJson) setConditionJson(generated.conditionJson);
      if (generated?.actionJson) setActionJson(generated.actionJson);
      setCurrentStep(1);
      setAiPrompt("");
    } catch (error: unknown) {
      const apiError = error as ApiError;
      setAiError(
        apiError.response?.data?.message ||
          apiError.message ||
          "Génération impossible. Reformulez votre demande.",
      );
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Modifier la règle" : "Nouvelle règle"}</DialogTitle>
          <DialogDescription>
            Parcourez trois étapes simples: quand agir, quoi faire, puis où l&apos;appliquer.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Stepper steps={3} currentStep={currentStep} />
          <div className="grid gap-2 sm:grid-cols-3">
            {STEP_LABELS.map((label, index) => {
              const step = (index + 1) as WizardStep;
              const isActive = currentStep === step;

              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => setCurrentStep(step)}
                  className={`rounded-2xl border px-4 py-3 text-left transition-colors ${
                    isActive
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-white"
                  }`}
                >
                  <p className={`text-sm font-semibold ${isActive ? "text-white" : "text-slate-700"}`}>{label}</p>
                  <p className={`mt-1 text-xs leading-5 ${isActive ? "text-slate-200" : "text-slate-500"}`}>
                    {step === 1 ? "Déclencheur métier" : step === 2 ? "Transformation à appliquer" : "Portée et activation"}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 grid gap-6 lg:grid-cols-[1.3fr_0.7fr]">
          <div className="space-y-6">
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">Nom de la règle</label>
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ex: Compléter la catégorie Google si elle est vide"
                required
              />
            </div>

            {!isEditing && currentStep === 1 ? (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3">
                <label className="mb-1 block text-sm font-medium text-indigo-900">
                  ✨ Générer avec l&apos;IA
                </label>
                <p className="mb-2 text-xs text-indigo-700/80">
                  Décrivez votre règle en une phrase — l&apos;IA la construit, vous relisez et ajustez.
                </p>
                <div className="flex gap-2">
                  <Input
                    value={aiPrompt}
                    onChange={(event) => setAiPrompt(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        handleGenerateWithAi();
                      }
                    }}
                    placeholder="Ex: Mets les titres en majuscule et ajoute la marque au début"
                    disabled={aiLoading}
                  />
                  <Button type="button" onClick={handleGenerateWithAi} disabled={aiLoading}>
                    {aiLoading ? "Génération…" : "Générer"}
                  </Button>
                </div>
                {aiError ? <p className="mt-1.5 text-xs text-red-600">{aiError}</p> : null}
              </div>
            ) : null}

            {currentStep === 1 ? (
              <section className="space-y-4">
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">Quand faut-il agir ?</label>
                  <p className="text-sm text-gray-500">
                    Définissez les conditions qui déclenchent la règle.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Select
                    value={conditionJson.operator}
                    onChange={(event) =>
                      setConditionJson((current) => ({
                        ...current,
                        operator: event.target.value as "AND" | "OR",
                      }))
                    }
                    className="w-auto min-w-[280px]"
                  >
                    <option value="AND">Toutes les conditions sont vraies</option>
                    <option value="OR">Au moins une condition est vraie</option>
                  </Select>
                </div>

                <div className="space-y-3">
                  {conditionJson.conditions.map((condition, index) => (
                    <div key={index} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                      <div className="flex flex-wrap gap-2">
                        <FieldPicker
                          value={condition.field}
                          onChange={(value) => updateCondition(index, { field: value })}
                          placeholder="Champ à vérifier"
                          className="min-w-[220px]"
                          options={availableFieldOptions}
                        />

                        <Select
                          value={condition.operator}
                          onChange={(event) => updateCondition(index, { operator: event.target.value })}
                          className="min-w-[190px]"
                        >
                          {(showAdvancedOperators
                            ? CONDITION_OPERATORS
                            : [...COMMON_OPERATORS, ...ADVANCED_OPERATORS.filter((operator) => ["lt", "lte", "gt", "gte", "between", "regex"].includes(operator.value) || operator.value === condition.operator)]
                          ).map((operator) => (
                            <option key={operator.value} value={operator.value}>
                              {operator.label}
                            </option>
                          ))}
                        </Select>

                        {["between", "date_between"].includes(condition.operator) ? (
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <Input
                              type={condition.operator === "date_between" ? "date" : "number"}
                              value={Array.isArray(condition.value) ? condition.value[0] ?? "" : ""}
                              onChange={(event) => {
                                const range = Array.isArray(condition.value) ? [...condition.value] : ["", ""];
                                range[0] = event.target.value;
                                updateCondition(index, { value: range });
                              }}
                              placeholder="Min"
                              className="w-40"
                            />
                            <span style={{ fontSize: 12, color: "var(--ink-3)" }}>et</span>
                            <Input
                              type={condition.operator === "date_between" ? "date" : "number"}
                              value={Array.isArray(condition.value) ? condition.value[1] ?? "" : ""}
                              onChange={(event) => {
                                const range = Array.isArray(condition.value) ? [...condition.value] : ["", ""];
                                range[1] = event.target.value;
                                updateCondition(index, { value: range });
                              }}
                              placeholder="Max"
                              className="w-40"
                            />
                          </div>
                        ) : condition.operator === "length_gt" || condition.operator === "length_lt" ? (
                          <Input
                            type="number"
                            min={0}
                            value={condition.value === undefined || condition.value === null || Array.isArray(condition.value) ? "" : condition.value}
                            onChange={(event) => updateCondition(index, { value: event.target.value })}
                            placeholder={getValuePlaceholder(condition.field, condition.operator)}
                            className="w-40"
                          />
                        ) : showValueInput(condition.operator) ? (
                          <Input
                            type={["date_before", "date_after"].includes(condition.operator) ? "date" : ["date_older_than", "lt", "lte", "gt", "gte"].includes(condition.operator) ? "number" : "text"}
                            step="any"
                            min={condition.operator === "date_older_than" ? 0 : undefined}
                            value={conditionValueToInputValue(condition.value, condition.operator)}
                            onChange={(event) =>
                              updateCondition(index, {
                                value: normalizeConditionValue(condition.operator, event.target.value),
                              })
                            }
                            placeholder={getValuePlaceholder(condition.field, condition.operator)}
                            className="min-w-[180px]"
                          />
                        ) : null}

                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => removeCondition(index)}
                          disabled={conditionJson.conditions.length <= 1}
                        >
                          Retirer
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-4 text-xs leading-6 text-slate-500">
                  Les operateurs de liste acceptent plusieurs valeurs separees par des virgules.
                  {" "}
                  L&apos;operateur regex est utile pour cibler des structures de titres, de SKU ou de marques plus avancees.
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={addCondition}>
                    Ajouter une condition
                  </Button>
                  <button
                    type="button"
                    onClick={() => setShowAdvancedOperators((current) => !current)}
                    className="text-xs text-gray-500 underline underline-offset-2 hover:text-gray-700"
                  >
                    {showAdvancedOperators ? "Masquer les opérateurs avancés" : "Afficher les opérateurs avancés"}
                  </button>
                </div>

                <p className="text-xs text-slate-500">
                  Suggestions prêtes à l&apos;emploi ci-dessus, mais vous pouvez aussi saisir n&apos;importe quel champ, par exemple
                  {" "}
                  <span className="font-medium">customfields.color</span>
                  {" "}
                  ou
                  {" "}
                  <span className="font-medium">customfields.size</span>.
                </p>
                <p className={fieldOptionsError ? "text-xs text-red-600" : "text-xs text-slate-500"}>
                  {fieldOptionsError || dynamicFieldHint}
                </p>
              </section>
            ) : null}

            {currentStep === 2 ? (
              <section className="space-y-4">
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">Que faut-il faire ?</label>
                  <p className="text-sm text-gray-500">
                    Choisissez l&apos;action métier à appliquer quand les conditions sont remplies.
                  </p>
                </div>

                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {ACTION_TYPES.map((action) => {
                    const selected = actionJson.type === action.value;
                    return (
                      <button
                        key={action.value}
                        type="button"
                        onClick={() =>
                          setActionJson((current) => ({
                            ...current,
                            type: action.value,
                            params: getActionDefaultParams(action.value, current.params || {}),
                          }))
                        }
                        className={`rounded-2xl border px-4 py-3 text-left transition-colors ${
                          selected
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        <p className={`text-sm font-semibold ${selected ? "text-white" : "text-slate-700"}`}>{action.label}</p>
                        <p className={`mt-1 text-xs leading-5 ${selected ? "text-slate-200" : "text-slate-500"}`}>
                          {action.description}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <Button type="button" variant="outline" onClick={() => setActionJson({ type: "set_value", params: { field: "customfields.", valueType: "text", value: "" } })}>
                  Créer un champ personnalisé
                </Button>
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  {actionJson.params?.valueType && actionJson.type === "set_value" ? (
                    <div className="space-y-2">
                      <label className="block text-sm font-medium">Nouveau champ personnalisé</label>
                      <Input aria-label="Nom du champ personnalisé" placeholder="ex. score_produit" value={(actionJson.params.field || "").replace(/^customfields\./, "")} onChange={event => updateActionParams({ field: `customfields.${event.target.value}` })} />
                      <Select aria-label="Type du champ personnalisé" value={actionJson.params.valueType} onChange={event => updateActionParams({ valueType: event.target.value as "text" | "number" | "date" | "boolean", value: "" })}>
                        <option value="text">Texte</option><option value="number">Nombre</option><option value="date">Date</option><option value="boolean">Vrai / faux</option>
                      </Select>
                      <p className="text-xs text-muted-foreground">Lettres minuscules, chiffres et underscores. Le champ sera ajouté aux produits correspondants lors de l’application et disponible dans les règles suivantes.</p>
                    </div>
                  ) : null}
                  {actionJson.type === "set_value" ? (
                    <>
                      {!actionJson.params?.valueType && <FieldPicker
                        value={actionJson.params?.field}
                        onChange={(value) => updateActionParams({ field: value })}
                        placeholder="Champ à modifier"
                        options={availableFieldOptions}
                      />}
                      {actionJson.params?.valueType === "boolean" ? <Select aria-label="Valeur du champ booléen" value={String(actionJson.params.value ?? "")} onChange={event => updateActionParams({value:event.target.value})}>
                        <option value="">Choisir une valeur</option><option value="true">Vrai</option><option value="false">Faux</option>
                      </Select> : <Input
                        type={actionJson.params?.valueType === "date" ? "date" : actionJson.params?.valueType === "number" ? "number" : "text"}
                        placeholder="Valeur à appliquer"
                        value={actionJson.params?.value ?? ""}
                        onChange={(event) => updateActionParams({ value: event.target.value })}
                      />}
                    </>
                  ) : null}

                  {actionJson.type === "template" ? (
                    <>
                      <FieldPicker
                        value={actionJson.params?.field}
                        onChange={(value) => updateActionParams({ field: value })}
                        placeholder="Champ à réécrire"
                        options={availableFieldOptions}
                      />
                      <Input
                        placeholder="Format (ex: {brand} - {title})"
                        value={actionJson.params?.template ?? ""}
                        onChange={(event) => updateActionParams({ template: event.target.value })}
                      />
                    </>
                  ) : null}

                  {actionJson.type === "copy_field" ? (
                    <>
                      <FieldPicker
                        value={actionJson.params?.field}
                        onChange={(value) => updateActionParams({ field: value })}
                        placeholder="Champ cible"
                        options={availableFieldOptions}
                      />
                      <FieldPicker
                        value={actionJson.params?.sourceField}
                        onChange={(value) => updateActionParams({ sourceField: value })}
                        placeholder="Champ source"
                        options={availableFieldOptions}
                      />
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={actionJson.params?.onlyIfEmpty === true} onChange={e => updateActionParams({ onlyIfEmpty: e.target.checked })} />Conserver la première valeur copiée (ne pas écraser un champ déjà rempli)</label>
                      <p className="text-xs text-muted-foreground">Pour mémoriser une valeur de référence, indiquez un champ cible comme customfields.prix_reference. Cette valeur est conservée sur le produit pour les règles suivantes. Un réimport peut recharger les données source ; ce n’est pas un historique immuable.</p>
                    </>
                  ) : null}

                  {actionJson.type === "calculate" ? (
                    <>
                      <FieldPicker
                        value={actionJson.params?.field}
                        onChange={(value) => updateActionParams({ field: value })}
                        placeholder="Champ numérique à calculer"
                        options={availableFieldOptions}
                      />
                      <Input
                        placeholder="Formule (ex: price * 0.9)"
                        value={actionJson.params?.formula ?? ""}
                        onChange={(event) => updateActionParams({ formula: event.target.value })}
                      />
                      <p className="text-xs text-slate-500">
                        Le calcul s&apos;applique aux champs dont la valeur est numérique, y compris les champs personnalisés.
                      </p>
                    </>
                  ) : null}

                  {actionJson.type === "search_replace" ? (
                    <>
                      <FieldPicker
                        value={actionJson.params?.field}
                        onChange={(value) => updateActionParams({ field: value })}
                        placeholder="Champ à modifier"
                        options={availableFieldOptions}
                      />
                      <Input
                        placeholder="Texte à remplacer"
                        value={actionJson.params?.pattern ?? ""}
                        onChange={(event) => updateActionParams({ pattern: event.target.value })}
                      />
                      <Input
                        placeholder="Remplacement"
                        value={actionJson.params?.replacement ?? ""}
                        onChange={(event) => updateActionParams({ replacement: event.target.value })}
                      />
                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          fontSize: 13,
                          color: "var(--ink-2)",
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={actionJson.params?.useRegex === true}
                          onChange={(event) => updateActionParams({ useRegex: event.target.checked })}
                          style={{ accentColor: "var(--accent)", width: 15, height: 15 }}
                        />
                        Interpréter la recherche comme une expression régulière (avancé)
                      </label>
                    </>
                  ) : null}

                  {actionJson.type === "concat" ? (
                    <>
                      <FieldPicker
                        value={actionJson.params?.field}
                        onChange={(value) => updateActionParams({ field: value })}
                        placeholder="Champ cible"
                        options={availableFieldOptions}
                      />
                      <Input
                        placeholder="Champs à concaténer, ex: brand, customfields.color, title"
                        value={Array.isArray(actionJson.params?.fields) ? actionJson.params.fields.join(", ") : ""}
                        onChange={(event) =>
                          updateActionParams({
                            fields: event.target.value
                              .split(",")
                              .map((field) => field.trim())
                              .filter(Boolean),
                          })
                        }
                      />
                      <div className="flex items-end gap-2">
                        <FieldPicker
                          value={concatFieldCandidate}
                          onChange={setConcatFieldCandidate}
                          placeholder="Ajouter un champ source"
                          options={availableFieldOptions}
                          className="flex-1"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          disabled={!concatFieldCandidate.trim()}
                          onClick={() => {
                            const nextField = concatFieldCandidate.trim();
                            const currentFields = Array.isArray(actionJson.params?.fields) ? actionJson.params.fields : [];
                            if (!currentFields.includes(nextField)) {
                              updateActionParams({ fields: [...currentFields, nextField] });
                            }
                            setConcatFieldCandidate("");
                          }}
                        >
                          Ajouter
                        </Button>
                      </div>
                      <Input
                        placeholder="Séparateur"
                        value={actionJson.params?.separator ?? " "}
                        onChange={(event) => updateActionParams({ separator: event.target.value })}
                      />
                    </>
                  ) : null}

                  {actionJson.type === "lookup_table" ? (
                    <>
                      <FieldPicker
                        value={actionJson.params?.field}
                        onChange={(value) => updateActionParams({ field: value })}
                        placeholder="Champ à convertir"
                        options={availableFieldOptions}
                      />
                      <LookupTableEditor
                        mappings={actionJson.params?.mappings || []}
                        caseInsensitive={actionJson.params?.caseInsensitive === true}
                        keepUnmatched={actionJson.params?.keepUnmatched !== false}
                        onChange={(updates) => updateActionParams(updates)}
                      />
                    </>
                  ) : null}

                  {actionJson.type === "text_transform" ? (
                    <>
                      <FieldPicker
                        value={actionJson.params?.field}
                        onChange={(value) => updateActionParams({ field: value })}
                        placeholder="Champ à transformer"
                        options={availableFieldOptions}
                      />
                      <Select
                        value={actionJson.params?.transform || "uppercase"}
                        onChange={(event) => updateActionParams({ transform: event.target.value })}
                      >
                        {TEXT_TRANSFORM_OPTIONS.map((transform) => (
                          <option key={transform.value} value={transform.value}>
                            {transform.label}
                          </option>
                        ))}
                      </Select>
                      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: "var(--ink-3)" }}>
                        La transformation s&apos;applique au contenu actuel du champ, par exemple pour
                        nettoyer une description HTML ou harmoniser la casse des titres.
                      </p>
                    </>
                  ) : null}

                  {actionJson.type === "truncate" ? (
                    <>
                      <FieldPicker
                        value={actionJson.params?.field}
                        onChange={(value) => updateActionParams({ field: value })}
                        placeholder="Champ à tronquer"
                        options={availableFieldOptions}
                      />
                      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                        <label style={{ fontSize: 13, color: "var(--ink-2)" }}>Longueur maximale</label>
                        <Input
                          type="number"
                          min={1}
                          max={5000}
                          value={actionJson.params?.maxLength ?? 150}
                          onChange={(event) => updateActionParams({ maxLength: event.target.value })}
                          className="w-28"
                        />
                        <span style={{ fontSize: 12, color: "var(--ink-3)" }}>caractères</span>
                      </div>
                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          fontSize: 13,
                          color: "var(--ink-2)",
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={actionJson.params?.smart !== false}
                          onChange={(event) => updateActionParams({ smart: event.target.checked })}
                          style={{ accentColor: "var(--accent)", width: 15, height: 15 }}
                        />
                        Ne pas couper un mot
                      </label>
                      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: "var(--ink-3)" }}>
                        Recommandé : la coupe se fait au dernier espace avant la limite, pour des titres
                        propres sur Google Shopping (150 caractères max) ou Meta.
                      </p>
                    </>
                  ) : null}

                  {TARGETABLE_ACTION_TYPES.includes(actionJson.type) &&
                  isChannelTargetableField(actionJson.params?.field) ? (
                    <ChannelTargetSelect
                      value={actionJson.params?.target?.platform || ""}
                      onChange={(platform) =>
                        updateActionParams({ target: platform ? { platform } : undefined })
                      }
                    />
                  ) : null}

                  {actionJson.type === "ai_fill" ? (
                    <>
                      <FieldPicker
                        value={actionJson.params?.field}
                        onChange={(value) => updateActionParams({ field: value })}
                        placeholder="Champ à compléter avec l'IA"
                        options={availableFieldOptions}
                      />
                      <p className="text-xs text-gray-500">
                        Utilisez cette action pour ne lancer l&apos;IA que sur les cas où elle apporte vraiment quelque chose.
                      </p>
                      <p className="text-xs text-slate-500">
                        Tous les champs détectés sont disponibles. Les titres, descriptions, marques et catégories utilisent des traitements spécialisés ; les autres champs utilisent l&apos;enrichissement générique.
                      </p>
                    </>
                  ) : null}

                  {actionJson.type === "exclude" ? (
                    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                      <p className="text-sm font-medium text-amber-900">
                        Les produits qui matchent seront exclus du perimetre choisi.
                      </p>
                      <p className="mt-2 text-xs leading-5 text-amber-800">
                        C&apos;est utile pour retirer des produits indisponibles, hors stock ou non conformes d&apos;un canal
                        sans modifier le catalogue source.
                      </p>
                    </div>
                  ) : null}
                </div>
              </section>
            ) : null}

            {currentStep === 3 ? (
              <section className="space-y-5">
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">Où faut-il l&apos;appliquer ?</label>
                  <p className="text-sm text-gray-500">
                    Définissez la portée de la règle, son mode d&apos;exécution et les options avancées.
                  </p>
                </div>

                <div className="grid gap-2 sm:grid-cols-3">
                  <button
                    type="button"
                    onClick={() => setFeedIds([])}
                    className={`rounded-2xl border px-4 py-3 text-left transition-colors ${
                      feedIds.length === 0
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <p className={`text-sm font-semibold ${feedIds.length === 0 ? "text-white" : "text-slate-700"}`}>Tous les flux</p>
                    <p className={`mt-1 text-xs ${feedIds.length === 0 ? "text-slate-200" : "text-slate-500"}`}>
                      La règle s&apos;applique à l&apos;ensemble du catalogue.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setChannelIds([])}
                    className={`rounded-2xl border px-4 py-3 text-left transition-colors ${
                      channelIds.length === 0
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <p className={`text-sm font-semibold ${channelIds.length === 0 ? "text-white" : "text-slate-700"}`}>Tous les canaux</p>
                    <p className={`mt-1 text-xs ${channelIds.length === 0 ? "text-slate-200" : "text-slate-500"}`}>
                      Pas de canal spécifique, la règle reste globale.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDestinationIds([])}
                    className={`rounded-2xl border px-4 py-3 text-left transition-colors ${
                      destinationIds.length === 0
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <p className={`text-sm font-semibold ${destinationIds.length === 0 ? "text-white" : "text-slate-700"}`}>Toutes les destinations</p>
                    <p className={`mt-1 text-xs ${destinationIds.length === 0 ? "text-slate-200" : "text-slate-500"}`}>
                      Ideal pour une regle globale avant specialisation par marche.
                    </p>
                  </button>
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs text-gray-500">Flux concernés (vide = tous)</label>
                    <select
                      multiple
                      value={feedIds}
                      onChange={(event) =>
                        setFeedIds(Array.from(event.target.selectedOptions, (option) => option.value))
                      }
                      className="h-28 w-full rounded border p-3 text-sm"
                    >
                      {feeds.map((feed) => (
                        <option key={feed.id} value={feed.id}>
                          {feed.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-gray-500">Canaux concernés (vide = tous)</label>
                    <select
                      multiple
                      value={channelIds}
                      onChange={(event) =>
                        setChannelIds(Array.from(event.target.selectedOptions, (option) => option.value))
                      }
                      className="h-28 w-full rounded border p-3 text-sm"
                    >
                      {channels.map((channel) => (
                        <option key={channel.key} value={channel.key}>
                          {channel.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-gray-500">Destinations concernées (vide = toutes)</label>
                    <select
                      multiple
                      value={destinationIds}
                      onChange={(event) =>
                        setDestinationIds(Array.from(event.target.selectedOptions, (option) => option.value))
                      }
                      className="h-28 w-full rounded border p-3 text-sm"
                    >
                      {destinations.map((destination) => (
                        <option key={destination.id} value={destination.id}>
                          {destination.label}
                        </option>
                      ))}
                    </select>
                    <p className="mt-2 text-xs text-slate-500">
                      Utilisez ce niveau pour cibler un marche ou une langue precise sans dupliquer vos flux.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-6 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                    <Switch checked={runOnIngestion} onCheckedChange={setRunOnIngestion} />
                    Appliquer automatiquement à l&apos;ingestion
                  </label>
                  <p className="max-w-md text-xs leading-5 text-slate-500">
                    L&apos;ordre d&apos;exécution se règle ensuite depuis la liste. Les règles sont jouées de haut en bas.
                  </p>
                </div>

                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                    padding: 16,
                    border: "1px solid var(--line)",
                    borderRadius: "var(--r-lg)",
                    backgroundColor: "var(--surface)",
                  }}
                >
                  <label style={{ fontSize: 13, fontWeight: 600, color: "var(--ink-2)" }}>
                    Fenêtre de validité (optionnelle)
                  </label>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 13, color: "var(--ink-3)" }}>Active du</span>
                    <Input
                      type="date"
                      value={validFrom}
                      onChange={(event) => setValidFrom(event.target.value)}
                      max={validTo || undefined}
                      className="w-44"
                      aria-label="Date de début de validité"
                    />
                    <span style={{ fontSize: 13, color: "var(--ink-3)" }}>au</span>
                    <Input
                      type="date"
                      value={validTo}
                      onChange={(event) => setValidTo(event.target.value)}
                      min={validFrom || undefined}
                      className="w-44"
                      aria-label="Date de fin de validité"
                    />
                    {validFrom || validTo ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setValidFrom("");
                          setValidTo("");
                        }}
                      >
                        Effacer
                      </Button>
                    ) : null}
                  </div>
                  <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: "var(--ink-3)" }}>
                    Idéal pour les soldes : la règle ne s&apos;applique qu&apos;entre ces deux dates
                    (jour de fin inclus), puis se désactive automatiquement. Laissez vide pour une
                    règle permanente.
                  </p>
                </div>

                <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-center gap-2">
                    <Switch checked={createAbTest} onCheckedChange={setCreateAbTest} />
                    <label className="text-sm font-medium text-gray-700">Créer aussi un test A/B</label>
                  </div>

                  {createAbTest ? (
                    <div className="grid gap-3 pl-6 md:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs text-gray-500">Nom du test</label>
                        <Input
                          value={abTestName}
                          onChange={(event) => setAbTestName(event.target.value)}
                          placeholder={name ? `${name} – A/B` : "Mon test A/B"}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-gray-500">Canal</label>
                        <select
                          value={abTestPlatform}
                          onChange={(event) => setAbTestPlatform(event.target.value)}
                          className="w-full rounded border px-3 py-2 text-sm"
                        >
                          {channels.map((channel) => (
                            <option key={channel.key} value={channel.key}>
                              {channel.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-gray-500">Témoin %</label>
                        <Input
                          type="number"
                          min={10}
                          max={90}
                          value={abTestControlPercent}
                          onChange={(event) => {
                            const nextValue = parseInt(event.target.value, 10) || 50;
                            setAbTestControlPercent(nextValue);
                            setAbTestVariantPercent(100 - nextValue);
                          }}
                          className="w-24"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-gray-500">Variant %</label>
                        <Input type="number" min={10} max={90} value={abTestVariantPercent} readOnly className="w-24 bg-gray-100" />
                      </div>
                    </div>
                  ) : null}
                </div>
              </section>
            ) : null}

            {error ? <p className="text-sm text-red-600">{error}</p> : null}

            <DialogFooter className="flex-row justify-between">
              <div>
                {currentStep > 1 ? (
                  <Button type="button" variant="outline" onClick={goBack}>
                    Retour
                  </Button>
                ) : (
                  <Button type="button" variant="outline" onClick={onClose}>
                    Annuler
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" onClick={handlePreview} disabled={impactLoading}>
                  {impactLoading ? "Analyse..." : "Prévisualiser l'impact"}
                </Button>
                {currentStep < 3 ? (
                  <Button type="button" onClick={goNext}>
                    Continuer
                  </Button>
                ) : (
                  <Button type="submit" disabled={saving}>
                    {saving ? "Enregistrement..." : isEditing ? "Enregistrer les changements" : "Créer la règle"}
                  </Button>
                )}
              </div>
            </DialogFooter>
          </div>

          <aside className="space-y-4 rounded-[28px] border border-slate-200 bg-slate-50 p-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Résumé</p>
              <h3 className="mt-2 text-lg font-semibold text-slate-900">
                {name.trim() || "Votre règle"}
              </h3>
            </div>

            <div className="space-y-3">
              <div className="rounded-2xl bg-white p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">Quand</p>
                <p className="mt-2 text-sm leading-6 text-slate-700">{stepSummary.when}</p>
              </div>
              <div className="rounded-2xl bg-white p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">Alors</p>
                <p className="mt-2 text-sm leading-6 text-slate-700">{stepSummary.action}</p>
              </div>
              <div className="rounded-2xl bg-white p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">Portée</p>
                <p className="mt-2 text-sm leading-6 text-slate-700">{stepSummary.scope}</p>
              </div>
            </div>

            <div className="rounded-2xl bg-white p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">Impact estimé</p>
              <p className="mt-2 text-sm leading-6 text-slate-700">
                {impactData
                  ? `${impactData.matchedCount} produit(s) affecté(s) sur ${impactData.totalCount} analysés.`
                  : "Lancez « Prévisualiser l'impact » pour voir combien de produits seront touchés, avec un avant / après."}
              </p>
              {validFrom || validTo ? (
                <p className="mt-2 text-xs text-slate-500">
                  {`Fenêtre de validité : ${validFrom || "…"} → ${validTo || "…"}`}
                </p>
              ) : null}
            </div>

            <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-4 text-sm text-slate-500">
              {currentStep === 1
                ? "Commencez par formuler le déclencheur de façon simple: si catégorie = X, si champ vide, si prix < 10."
                : currentStep === 2
                  ? "Choisissez une action claire. Le meilleur levier d'adoption reste une transformation simple et prévisible."
                  : "Terminez par la portée: tous les flux, un canal spécifique, exécution automatique ou non."}
            </div>
          </aside>

          {impactLoading || impactError || impactData ? (
            <div style={{ gridColumn: "1 / -1" }}>
              <ImpactPreview
                loading={impactLoading}
                error={impactError}
                data={impactData}
                sampleFeedName={feedIds.length === 0 ? sampleFeed?.name ?? null : null}
                fieldLabel={(field) => (field ? fieldSelectLabel(field) : "—")}
              />
            </div>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}
