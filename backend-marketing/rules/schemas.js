const { dateValue, numericValue } = require('./date-values');
/**
 * Schémas de validation pour conditionJson et actionJson des règles Optimiser.
 * Réf. docs/OPTIMISEUR_REGLES_CHANNABLE_STYLE.md
 */

const CONDITION_OPERATORS = [
  'contains', 'not_contains', 'equals', 'not_equals', 'is_empty', 'is_not_empty',
  'starts_with', 'ends_with', 'in', 'not_in',
  'lt', 'lte', 'gt', 'gte',
  'length_gt', 'length_lt', 'between',
  'regex', 'date_before', 'date_after', 'date_between', 'date_older_than'
];

const ACTION_TYPES = [
  'set_value', 'copy_field', 'template', 'search_replace',
  'calculate', 'concat', 'exclude', 'ai_fill',
  'lookup_table', 'text_transform', 'truncate'
];

const TEXT_TRANSFORMS = [
  'uppercase', 'lowercase', 'capitalize_first', 'capitalize_words',
  'strip_html', 'remove_linebreaks', 'normalize_whitespace',
  'remove_digits', 'keep_digits_only'
];

// Actions de contenu pouvant être scopées par canal via params.target
const TARGETABLE_ACTION_TYPES = [
  'set_value', 'copy_field', 'template', 'search_replace', 'concat',
  'lookup_table', 'text_transform', 'truncate'
];

const TARGET_PLATFORMS = ['gmc', 'meta', 'amazon', 'chatgpt'];

const LOOKUP_TABLE_MAX_ENTRIES = 500;

/**
 * Valide une condition individuelle.
 */
function validateCondition(cond) {
  if (!cond || typeof cond !== 'object') {
    return { valid: false, error: 'Condition invalide: doit être un objet' };
  }
  if (!cond.field || typeof cond.field !== 'string') {
    return { valid: false, error: 'Champ "field" requis (string)' };
  }
  if (!cond.operator || !CONDITION_OPERATORS.includes(cond.operator)) {
    return { valid: false, error: `Opérateur invalide. Valeurs acceptées: ${CONDITION_OPERATORS.join(', ')}` };
  }
  // value peut être absent pour is_empty, is_not_empty
  if (!['is_empty', 'is_not_empty'].includes(cond.operator) && cond.value === undefined) {
    return { valid: false, error: 'Champ "value" requis pour cet opérateur' };
  }
  if (['length_gt', 'length_lt'].includes(cond.operator)) {
    if (typeof cond.value !== 'number' || !Number.isFinite(cond.value) || cond.value < 0) {
      return { valid: false, error: `value doit être un nombre >= 0 pour ${cond.operator}` };
    }
  }
  if (['date_before', 'date_after'].includes(cond.operator) && !Number.isFinite(dateValue(cond.value))) {
    return { valid: false, error: 'Date ISO valide requise (AAAA-MM-JJ)' };
  }
  if (cond.operator === 'date_between' && (!Array.isArray(cond.value) || cond.value.length !== 2
    || !cond.value.every(v => Number.isFinite(dateValue(v))) || dateValue(cond.value[0]) > dateValue(cond.value[1]))) {
    return { valid: false, error: 'Deux dates valides et ordonnées sont requises' };
  }
  if (cond.operator === 'date_older_than' && (!Number.isFinite(numericValue(cond.value)) || numericValue(cond.value) < 0)) {
    return { valid: false, error: 'Nombre de jours positif ou nul requis' };
  }
  if (cond.operator === 'between') {
    const v = cond.value;
    if (!Array.isArray(v) || v.length !== 2
      || typeof v[0] !== 'number' || !Number.isFinite(v[0])
      || typeof v[1] !== 'number' || !Number.isFinite(v[1])) {
      return { valid: false, error: 'value doit être [min, max] numérique pour between' };
    }
    if (v[0] > v[1]) {
      return { valid: false, error: 'between : min doit être <= max' };
    }
  }
  return { valid: true };
}

/**
 * Valide le champ optionnel params.target (portée par canal).
 * Contrainte : uniquement sur title/description — seuls ces deux champs ont
 * une déclinaison par plateforme (customfields.optimized) côté push.
 */
function validateActionTarget(type, params) {
  if (params.target === undefined) return { valid: true };
  if (!TARGETABLE_ACTION_TYPES.includes(type)) {
    return { valid: false, error: `target non supporté pour l'action ${type}` };
  }
  const t = params.target;
  if (!t || typeof t !== 'object' || Array.isArray(t)) {
    return { valid: false, error: 'target doit être un objet { platform?, destinationId? }' };
  }
  const hasPlatform = t.platform !== undefined;
  const hasDestination = t.destinationId !== undefined;
  if (!hasPlatform && !hasDestination) {
    return { valid: false, error: 'target requiert au moins platform ou destinationId' };
  }
  if (hasPlatform && !TARGET_PLATFORMS.includes(t.platform)) {
    return { valid: false, error: `target.platform invalide. Valeurs: ${TARGET_PLATFORMS.join(', ')}` };
  }
  if (hasDestination && (typeof t.destinationId !== 'string' || !t.destinationId.trim())) {
    return { valid: false, error: 'target.destinationId doit être une chaîne non vide' };
  }
  if (params.field !== 'title' && params.field !== 'description') {
    return { valid: false, error: "target n'est accepté que pour field='title' ou field='description'" };
  }
  return { valid: true };
}

/**
 * Valide conditionJson complet (IF).
 * @param {object} conditionJson
 * @returns {{ valid: boolean, error?: string }}
 */
function validateConditionJson(conditionJson) {
  if (!conditionJson || typeof conditionJson !== 'object') {
    return { valid: false, error: 'conditionJson invalide: doit être un objet' };
  }
  const op = conditionJson.operator || 'AND';
  if (!['AND', 'OR'].includes(op)) {
    return { valid: false, error: 'operator doit être AND ou OR' };
  }
  const conditions = conditionJson.conditions;
  if (!Array.isArray(conditions) || conditions.length === 0) {
    return { valid: false, error: 'conditions doit être un tableau non vide' };
  }
  for (let i = 0; i < conditions.length; i++) {
    const r = validateCondition(conditions[i]);
    if (!r.valid) return { valid: false, error: `Condition ${i + 1}: ${r.error}` };
  }
  return { valid: true };
}

/**
 * Valide les paramètres selon le type d'action.
 */
function validateActionParams(type, params) {
  if (!params || typeof params !== 'object') {
    return { valid: false, error: 'params requis' };
  }
  if (params.valueType !== undefined) {
    if (type !== 'set_value' || !['text', 'number', 'date', 'boolean'].includes(params.valueType)
      || !/^customfields\.[a-z][a-z0-9_]{0,63}$/.test(params.field || '')
      || ['optimized', 'optimizedDestinations', '__proto__', 'constructor', 'prototype'].includes((params.field || '').split('.')[1])) {
      return { valid: false, error: 'Champ personnalisé ou type invalide' };
    }
    if (params.valueType === 'number' && !Number.isFinite(numericValue(params.value))) return { valid: false, error: 'Valeur numérique requise' };
    if (params.valueType === 'date' && !Number.isFinite(dateValue(params.value))) return { valid: false, error: 'Date ISO valide requise' };
    if (params.valueType === 'boolean' && ![true, false, 'true', 'false'].includes(params.value)) return { valid: false, error: 'Vrai ou faux requis' };
  }
  switch (type) {
    case 'set_value':
      if (params.field === undefined) return { valid: false, error: 'field requis' };
      return { valid: true };
    case 'copy_field':
      if (params.onlyIfEmpty !== undefined && typeof params.onlyIfEmpty !== 'boolean') return { valid: false, error: 'onlyIfEmpty doit être un booléen' };
      if (!params.field || !params.sourceField) {
        return { valid: false, error: 'field et sourceField requis' };
      }
      return { valid: true };
    case 'template':
      if (!params.field || !params.template) {
        return { valid: false, error: 'field et template requis' };
      }
      return { valid: true };
    case 'search_replace':
      if (!params.field || params.pattern === undefined) {
        return { valid: false, error: 'field et pattern requis' };
      }
      if (params.replacement === undefined) params.replacement = '';
      return { valid: true };
    case 'calculate':
      if (!params.field || !params.formula) {
        return { valid: false, error: 'field et formula requis' };
      }
      return { valid: true };
    case 'concat':
      if (!params.field || !Array.isArray(params.fields) || params.fields.length === 0) {
        return { valid: false, error: 'field et fields (array) requis' };
      }
      if (params.separator === undefined) params.separator = ' ';
      return { valid: true };
    case 'exclude':
      return { valid: true };
    case 'ai_fill':
      if (!params.field) return { valid: false, error: 'field requis' };
      return { valid: true };
    case 'lookup_table': {
      if (!params.field) return { valid: false, error: 'field requis' };
      if (!Array.isArray(params.mappings) || params.mappings.length === 0) {
        return { valid: false, error: 'mappings (array non vide) requis' };
      }
      if (params.mappings.length > LOOKUP_TABLE_MAX_ENTRIES) {
        return { valid: false, error: `mappings limité à ${LOOKUP_TABLE_MAX_ENTRIES} entrées` };
      }
      for (let i = 0; i < params.mappings.length; i++) {
        const m = params.mappings[i];
        if (!m || typeof m !== 'object' || m.from === undefined || m.to === undefined) {
          return { valid: false, error: `mappings[${i}] doit être un objet { from, to }` };
        }
      }
      if (params.caseInsensitive !== undefined && typeof params.caseInsensitive !== 'boolean') {
        return { valid: false, error: 'caseInsensitive doit être un booléen' };
      }
      if (params.keepUnmatched !== undefined && typeof params.keepUnmatched !== 'boolean') {
        return { valid: false, error: 'keepUnmatched doit être un booléen' };
      }
      return { valid: true };
    }
    case 'text_transform': {
      if (!params.field) return { valid: false, error: 'field requis' };
      if (!params.transform || !TEXT_TRANSFORMS.includes(params.transform)) {
        return { valid: false, error: `transform invalide. Valeurs: ${TEXT_TRANSFORMS.join(', ')}` };
      }
      return { valid: true };
    }
    case 'truncate': {
      if (!params.field) return { valid: false, error: 'field requis' };
      const max = params.maxLength;
      if (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > 5000) {
        return { valid: false, error: 'maxLength doit être un entier entre 1 et 5000' };
      }
      if (params.smart !== undefined && typeof params.smart !== 'boolean') {
        return { valid: false, error: 'smart doit être un booléen' };
      }
      return { valid: true };
    }
    default:
      return { valid: false, error: `Type d'action inconnu: ${type}` };
  }
}

/**
 * Valide actionJson complet (THEN).
 * @param {object} actionJson
 * @returns {{ valid: boolean, error?: string }}
 */
function validateActionJson(actionJson) {
  if (!actionJson || typeof actionJson !== 'object') {
    return { valid: false, error: 'actionJson invalide: doit être un objet' };
  }
  const type = actionJson.type;
  if (!type || !ACTION_TYPES.includes(type)) {
    return { valid: false, error: `type invalide. Valeurs: ${ACTION_TYPES.join(', ')}` };
  }
  const params = actionJson.params || {};
  const r = validateActionParams(type, params);
  if (!r.valid) return r;
  const t = validateActionTarget(type, params);
  if (!t.valid) return t;
  return { valid: true };
}

/**
 * Valide validFrom/validTo (fenêtre de validité, dates ISO parseables).
 */
function validateValidityWindow(body) {
  const errors = [];
  for (const key of ['validFrom', 'validTo']) {
    const v = body[key];
    if (v === undefined || v === null) continue;
    if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) {
      errors.push(`${key} doit être une date ISO valide`);
    }
  }
  if (errors.length === 0 && body.validFrom && body.validTo
    && Date.parse(body.validFrom) > Date.parse(body.validTo)) {
    errors.push('validFrom doit précéder validTo');
  }
  return errors;
}

/**
 * Valide une règle complète (pour création/mise à jour).
 */
function validateRule(body) {
  const errors = [];
  if (!body.name || typeof body.name !== 'string' || body.name.trim().length === 0) {
    errors.push('name requis et non vide');
  }
  const cond = validateConditionJson(body.conditionJson);
  if (!cond.valid) errors.push(`conditionJson: ${cond.error}`);
  const act = validateActionJson(body.actionJson);
  if (!act.valid) errors.push(`actionJson: ${act.error}`);
  if (body.feedIds !== undefined && !Array.isArray(body.feedIds)) {
    errors.push('feedIds doit être un tableau');
  }
  if (body.channelIds !== undefined && !Array.isArray(body.channelIds)) {
    errors.push('channelIds doit être un tableau');
  }
  if (body.destinationIds !== undefined && !Array.isArray(body.destinationIds)) {
    errors.push('destinationIds doit être un tableau');
  }
  if (body.priority !== undefined && (typeof body.priority !== 'number' || body.priority < 0)) {
    errors.push('priority doit être un nombre >= 0');
  }
  errors.push(...validateValidityWindow(body));
  return errors.length === 0 ? { valid: true } : { valid: false, errors };
}

module.exports = {
  CONDITION_OPERATORS,
  ACTION_TYPES,
  TEXT_TRANSFORMS,
  TARGETABLE_ACTION_TYPES,
  TARGET_PLATFORMS,
  LOOKUP_TABLE_MAX_ENTRIES,
  validateCondition,
  validateConditionJson,
  validateActionJson,
  validateActionTarget,
  validateValidityWindow,
  validateRule
};
