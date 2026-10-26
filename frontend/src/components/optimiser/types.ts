export interface ConditionItem {
  field: string;
  operator: string;
  value?: string | number | Array<string | number> | null;
}

export interface ConditionJson {
  operator: "AND" | "OR";
  conditions: ConditionItem[];
}

/** Portée par canal d'une action de contenu (title/description uniquement). */
export interface ActionTarget {
  platform?: string;
  destinationId?: string;
}

export interface LookupMappingEntry {
  from: string;
  to: string;
}

export interface ActionParams {
  valueType?: "text" | "number" | "date" | "boolean";
  field?: string;
  value?: string | number;
  sourceField?: string;
  onlyIfEmpty?: boolean;
  template?: string;
  pattern?: string;
  replacement?: string;
  useRegex?: boolean;
  formula?: string;
  fields?: string[];
  separator?: string;
  /** lookup_table */
  mappings?: LookupMappingEntry[];
  caseInsensitive?: boolean;
  keepUnmatched?: boolean;
  /** text_transform */
  transform?: string;
  /** truncate */
  maxLength?: number | string;
  smart?: boolean;
  /** Portée par canal (omise = tous les canaux) */
  target?: ActionTarget;
}

export interface ActionJson {
  type: string;
  params: ActionParams;
}

export interface RuleAbTest {
  id: string;
  status: string;
  name: string;
}

export interface Rule {
  id?: string;
  name: string;
  conditionJson: ConditionJson;
  actionJson: ActionJson;
  feedIds?: string[];
  channelIds?: string[];
  destinationIds?: string[];
  startDate?: string | null;
  endDate?: string | null;
  /** Alias d'écriture de startDate/endDate côté API (fenêtre de validité). */
  validFrom?: string | null;
  validTo?: string | null;
  runOnIngestion?: boolean;
  priority?: number;
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
  abTest?: RuleAbTest | null;
}
