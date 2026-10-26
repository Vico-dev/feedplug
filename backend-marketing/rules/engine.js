const { dateValue, numericValue } = require('./date-values');
/**
 * Moteur d'exécution des règles Optimiser : evaluateCondition + applyAction.
 * Réf. docs/OPTIMISEUR_REGLES_CHANNABLE_STYLE.md
 */
const { getFieldValue, setFieldValue } = require('./field-access');
const { executeAiFillTasks } = require('./ai-fill');
const { splitScopeIds } = require('./scope');
const { getStoredOptimizedContent, mergeOptimizedContent } = require('../utils/platform-content');

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Évalue une condition individuelle sur un item.
 */
function evaluateSingleCondition(item, cond, now) {
  const val = getFieldValue(item, cond.field);
  const compareVal = cond.value;
  const strVal = val != null ? String(val).toLowerCase() : '';
  const strCompare = compareVal != null ? String(compareVal).toLowerCase() : '';

  switch (cond.operator) {
    case 'is_empty':
      return val === undefined || val === null || val === '';
    case 'is_not_empty':
      return val !== undefined && val !== null && val !== '';
    case 'equals':
      return strVal === strCompare;
    case 'not_equals':
      return strVal !== strCompare;
    case 'contains':
      return strVal.includes(strCompare);
    case 'starts_with':
      return strVal.startsWith(strCompare);
    case 'ends_with':
      return strVal.endsWith(strCompare);
    case 'in': {
      const arr = Array.isArray(compareVal) ? compareVal : [compareVal];
      return arr.some(v => String(val).toLowerCase() === String(v).toLowerCase());
    }
    case 'not_in': {
      const arr = Array.isArray(compareVal) ? compareVal : [compareVal];
      return !arr.some(v => String(val).toLowerCase() === String(v).toLowerCase());
    }
    case 'lt':
      return Number.isFinite(numericValue(val)) && Number.isFinite(numericValue(compareVal)) && numericValue(val) < numericValue(compareVal);
    case 'lte':
      return Number.isFinite(numericValue(val)) && Number.isFinite(numericValue(compareVal)) && numericValue(val) <= numericValue(compareVal);
    case 'gt':
      return Number.isFinite(numericValue(val)) && Number.isFinite(numericValue(compareVal)) && numericValue(val) > numericValue(compareVal);
    case 'gte':
      return Number.isFinite(numericValue(val)) && Number.isFinite(numericValue(compareVal)) && numericValue(val) >= numericValue(compareVal);
    case 'date_before': return dateValue(val) < dateValue(compareVal);
    case 'date_after': return dateValue(val) > dateValue(compareVal);
    case 'date_between': {
      if (!Array.isArray(compareVal) || compareVal.length !== 2) return false;
      const end = dateValue(compareVal[1]) + (String(compareVal[1]).length === 10 ? 86400000 - 1 : 0);
      return dateValue(val) >= dateValue(compareVal[0]) && dateValue(val) <= end;
    }
    case 'date_older_than':
      return Number.isFinite(numericValue(compareVal)) && numericValue(compareVal) >= 0
        && dateValue(val) < now.getTime() - numericValue(compareVal) * 86400000;
    case 'regex': {
      try {
        const re = new RegExp(compareVal, 'i');
        return re.test(String(val || ''));
      } catch {
        return false;
      }
    }
    case 'not_contains':
      return !strVal.includes(strCompare);
    case 'length_gt': {
      const n = Number(compareVal);
      const len = val == null ? 0 : String(val).length;
      return Number.isFinite(n) && len > n;
    }
    case 'length_lt': {
      const n = Number(compareVal);
      const len = val == null ? 0 : String(val).length;
      return Number.isFinite(n) && len < n;
    }
    case 'between': {
      // Bornes incluses. Contrairement à lt/gt, la valeur item est coercée en
      // nombre (les colonnes numériques reviennent parfois en chaîne du SQL brut).
      if (!Array.isArray(compareVal) || compareVal.length !== 2) return false;
      const num = numericValue(val);
      const min = Number(compareVal[0]);
      const max = Number(compareVal[1]);
      return Number.isFinite(num) && Number.isFinite(min) && Number.isFinite(max)
        && num >= min && num <= max;
    }
    default:
      return false;
  }
}

/**
 * Évalue conditionJson (IF) sur un item.
 */
function evaluateCondition(conditionJson, item, now = new Date()) {
  if (!conditionJson || !item) return false;
  const conditions = conditionJson.conditions || [];
  const op = (conditionJson.operator || 'AND').toUpperCase();
  if (conditions.length === 0) return false;

  if (op === 'AND') {
    return conditions.every(c => evaluateSingleCondition(item, c, now));
  }
  return conditions.some(c => evaluateSingleCondition(item, c, now));
}

/**
 * Portée par canal : un `target` sur une action de contenu redirige l'écriture
 * vers customfields.optimized[platform] (ou optimizedDestinations[destinationId])
 * au lieu des colonnes globales. Réservé à title/description — les autres champs
 * n'ont pas d'équivalent par plateforme dans le modèle de push.
 */
function normalizeActionTarget(params) {
  const t = params && params.target;
  if (!t || typeof t !== 'object') return null;
  const platform = typeof t.platform === 'string' && t.platform.trim() ? t.platform.trim().toLowerCase() : null;
  const destinationId = typeof t.destinationId === 'string' && t.destinationId.trim() ? t.destinationId.trim() : null;
  if (!platform && !destinationId) return null;
  // Garde-fou runtime (le schéma refuse déjà target hors title/description)
  if (params.field !== 'title' && params.field !== 'description') return null;
  return { platform, destinationId };
}

function withRuntimeDestinationTarget(actionJson, destinationId) {
  if (!destinationId || !actionJson?.params?.target || actionJson.params.target.destinationId) {
    return actionJson;
  }
  if (actionJson.params.field !== 'title' && actionJson.params.field !== 'description') {
    return actionJson;
  }
  return {
    ...actionJson,
    params: {
      ...actionJson.params,
      target: { ...actionJson.params.target, destinationId: String(destinationId).trim() },
    },
  };
}

/**
 * Valeur "effective" côté canal : le contenu scopé s'il existe, sinon la valeur
 * globale — c'est ce que le push enverra, donc ce que les transformations
 * chaînées doivent prendre en entrée.
 */
function readTargetedValue(item, field, target) {
  const cf = item.customfields && typeof item.customfields === 'object' ? item.customfields : {};
  const stored = getStoredOptimizedContent(cf, target.platform, { destinationId: target.destinationId });
  const key = field === 'title' ? 'title' : 'description';
  if (stored[key]) return stored[key];
  return getFieldValue(item, field);
}

function writeTargetedValue(item, field, target, value) {
  const key = field === 'title' ? 'title' : 'description';
  const currentCf = item.customfields && typeof item.customfields === 'object' ? item.customfields : {};
  const next = mergeOptimizedContent(currentCf, target.platform, {
    [key]: value == null ? '' : String(value),
  }, { destinationId: target.destinationId });
  item.customfields = next;
  item.customFields = next;
}

/** Transformations texte prédéfinies (action text_transform). */
function applyTextTransform(str, transform) {
  switch (transform) {
    case 'uppercase':
      return str.toUpperCase();
    case 'lowercase':
      return str.toLowerCase();
    case 'capitalize_first':
      // Seule la première lettre change, le reste est préservé (sigles, marques)
      return str.length ? str.charAt(0).toUpperCase() + str.slice(1) : str;
    case 'capitalize_words':
      // Title Case complet : le reste des mots est mis en minuscules
      return str.toLowerCase().replace(/(^|[\s\-'’(])(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase());
    case 'strip_html':
      return str
        .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#0?39;|&apos;/gi, "'")
        .replace(/\s+/g, ' ')
        .trim();
    case 'remove_linebreaks':
      return str.replace(/\s*[\r\n]+\s*/g, ' ').trim();
    case 'normalize_whitespace':
      return str.replace(/\s+/g, ' ').trim();
    case 'remove_digits':
      return str.replace(/\d+/g, '').replace(/\s{2,}/g, ' ').trim();
    case 'keep_digits_only':
      return str.replace(/\D+/g, '');
    default:
      return null;
  }
}

/**
 * Troncature. En mode smart, on ne coupe jamais un mot : coupe au dernier
 * espace avant la limite, sans ellipse. Mot unique plus long que la limite →
 * coupe dure (impossible de faire mieux).
 */
function truncateValue(str, maxLength, smart) {
  const max = Number(maxLength);
  if (!Number.isFinite(max) || max < 1 || str.length <= max) return str;
  const slice = str.slice(0, max);
  if (!smart) return slice;
  // Si le caractère juste après la limite est un séparateur, la tranche se
  // termine déjà sur un mot entier.
  const boundary = /\s/.test(str.charAt(max)) ? slice : slice.replace(/\S+$/, '');
  const trimmed = boundary.replace(/\s+$/, '');
  return trimmed.length > 0 ? trimmed : slice;
}

/**
 * Applique une action (THEN) sur un item. Modifie l'objet en place.
 * @returns {{ excluded: boolean }} excluded=true si l'item doit être exclu du flux
 */
function applyAction(actionJson, item) {
  if (!actionJson || !item) return { excluded: false };
  const type = actionJson.type;
  const params = actionJson.params || {};

  if (type === 'exclude') {
    item._excluded = true;
    return { excluded: true };
  }

  const field = params.field;
  if (!field) return { excluded: false };

  const target = normalizeActionTarget(params);
  const readCurrent = () => (target ? readTargetedValue(item, field, target) : getFieldValue(item, field));
  const write = (value) => {
    if (target) writeTargetedValue(item, field, target, value);
    else setFieldValue(item, field, value);
  };

  switch (type) {
    case 'set_value': {
      let value = params.value;
      if (params.valueType === 'number') value = numericValue(value);
      if (params.valueType === 'boolean') value = value === true || value === 'true';
      write(value);
      break;
    }
    case 'copy_field': {
      const existing = readCurrent();
      if (params.onlyIfEmpty && existing !== null && existing !== undefined && String(existing).trim() !== '') break;
      const src = getFieldValue(item, params.sourceField);
      write(src);
      break;
    }
    case 'template': {
      let template = params.template || '';
      const matches = template.match(/\{([^}]+)\}/g) || [];
      for (const m of matches) {
        const key = m.slice(1, -1).trim();
        const v = getFieldValue(item, key);
        template = template.replace(m, v != null ? String(v) : '');
      }
      write(template);
      break;
    }
    case 'search_replace': {
      const current = readCurrent();
      if (current == null) break;
      const str = String(current);
      const pattern = params.pattern;
      const replacement = params.replacement ?? '';
      if (pattern === undefined || pattern === null || pattern === '') break;
      let result;
      try {
        const source = typeof pattern === 'string' && params.useRegex !== true
          ? escapeRegExp(pattern)
          : pattern;
        const re = typeof source === 'string' ? new RegExp(source, 'g') : source;
        result = str.replace(re, replacement);
      } catch {
        result = str.replace(String(pattern), replacement);
      }
      write(result);
      break;
    }
    case 'lookup_table': {
      const current = readCurrent();
      const str = current == null ? '' : String(current);
      const ci = params.caseInsensitive === true;
      const needle = ci ? str.toLowerCase() : str;
      const mappings = Array.isArray(params.mappings) ? params.mappings : [];
      let match = null;
      for (const m of mappings) {
        const from = m && m.from != null ? String(m.from) : '';
        if ((ci ? from.toLowerCase() : from) === needle) { match = m; break; }
      }
      const keepUnmatched = params.keepUnmatched !== false;
      // Non trouvé + keepUnmatched : on n'écrit pas du tout, pour ne pas
      // matérialiser un override canal identique à la valeur globale.
      if (match) write(match.to ?? '');
      else if (!keepUnmatched) write('');
      break;
    }
    case 'text_transform': {
      const current = readCurrent();
      if (current == null) break;
      const next = applyTextTransform(String(current), params.transform);
      if (next !== null) write(next);
      break;
    }
    case 'truncate': {
      const current = readCurrent();
      if (current == null) break;
      write(truncateValue(String(current), params.maxLength, params.smart !== false));
      break;
    }
    case 'calculate': {
      const formula = params.formula;
      const current = getFieldValue(item, field);
      const numericValue = typeof current === 'number'
        ? current
        : Number(String(current ?? '').trim().replace(',', '.'));
      if (!Number.isFinite(numericValue)) break;
      try {
        const expr = formula
          .replace(/\bprice\b/gi, String(numericValue))
          .replace(/\bvalue\b/gi, String(numericValue));
        const computed = Function('"use strict"; return (' + expr + ')')();
        if (typeof computed === 'number' && !Number.isNaN(computed)) {
          setFieldValue(item, field, Math.round(computed * 100) / 100);
        }
      } catch {
        // ignorer les formules invalides
      }
      break;
    }
    case 'concat': {
      const fields = params.fields || [];
      const sep = params.separator ?? ' ';
      const parts = fields.map(f => {
        const v = getFieldValue(item, f);
        return v != null ? String(v) : '';
      });
      write(parts.join(sep));
      break;
    }
    case 'ai_fill':
      return { excluded: false, deferredAiFill: true };
  }
  return { excluded: false };
}

/**
 * Applique toutes les règles actives sur une liste d'items.
 * @param {Array} items - Items à traiter (seront modifiés en place)
 * @param {Array} rules - Règles triées par priorité (croissant), doivent inclure id
 * @param {string} feedId - feedId des items (pour filtrage feedIds)
 * @param {string} channelId - canal cible (pour filtrage channelIds)
 * @param {object} options - optionnel : { ruleAbAssignments: Map<ruleId, Map<itemId, 'CONTROL'|'VARIANT'>> }
 *   Si une règle a des assignments A/B : CONTROL = ne pas appliquer la règle, VARIANT = appliquer
 * @returns {{ applied: number, excluded: number }}
 */
function applyRules(items, rules, feedId, channelId, options = {}) {
  const ruleAbAssignments = options.ruleAbAssignments || null;
  const aiFillTasks = options.aiFillTasks || null;
  const destinationId = options.destinationId ? String(options.destinationId).trim() : null;
  const now = options.now instanceof Date ? options.now : new Date();
  let applied = 0;
  let excluded = 0;
  let aiQueued = 0;
  for (const rule of rules) {
    // Fenêtre de validité (validFrom/validTo ou start/end) : re-vérifiée ici
    // avec un `now` injectable, même si getActiveRules a déjà filtré en amont.
    if (!isRuleActiveAt(rule, now)) continue;
    // Les règles arrivent soit de l'API (camelCase), soit de requêtes SQL
    // brutes (lowercase). Les deux formes doivent avoir exactement la même
    // sémantique, sinon une règle persistée paraît valide dans l'UI mais ne
    // s'exécute jamais réellement.
    const ruleFeedIds = rule.feedIds ?? rule.feedids ?? [];
    const { channelIds, destinationIds } = splitScopeIds(rule.channelIds ?? rule.channelids ?? []);
    const channelOk = channelIds.length === 0 || (channelId && channelIds.includes(channelId));
    const destinationOk = destinationIds.length === 0 || (destinationId && destinationIds.includes(destinationId));
    if (!channelOk || !destinationOk) continue;

    const storedCondition = rule.conditionJson ?? rule.conditionjson;
    const storedAction = rule.actionJson ?? rule.actionjson;
    const conditionJson = typeof storedCondition === 'string'
      ? JSON.parse(storedCondition || '{}')
      : (storedCondition || {});
    const actionJson = typeof storedAction === 'string'
      ? JSON.parse(storedAction || '{}')
      : (storedAction || {});

    const abForRule = rule.id && ruleAbAssignments ? ruleAbAssignments.get(rule.id) : null;

    for (const item of items) {
      if (item._excluded) continue;
      const itemFeedId = item.feedId ?? item.feedid ?? feedId;
      const feedOk = ruleFeedIds.length === 0 || (itemFeedId && ruleFeedIds.includes(itemFeedId));
      if (!feedOk) continue;
      if (!evaluateCondition(conditionJson, item, now)) continue;

      if (abForRule) {
        const arm = abForRule.get(item.id);
        if (arm === 'CONTROL') continue; // témoin : on n'applique pas la règle
        if (arm !== 'VARIANT') continue; // item pas dans le test : on n'applique pas (ou appliquer selon produit : ici on exclut si pas assigné)
      }

      if (actionJson.type === 'ai_fill' && aiFillTasks) {
        aiFillTasks.push({ item, rule, actionJson, channelId, recordChanges: options.recordChanges });
        aiQueued++;
        continue;
      }

      const runtimeAction = withRuntimeDestinationTarget(actionJson, destinationId);
      const field = runtimeAction.params?.field;
      const target = normalizeActionTarget(runtimeAction.params || {});
      const read = () => target ? readTargetedValue(item, field, target) : getFieldValue(item, field);
      const before = field ? read() : undefined;
      const result = applyAction(runtimeAction, item);
      const after = field ? read() : undefined;
      if (options.recordChanges && !result.excluded && field && JSON.stringify(before) !== JSON.stringify(after)) {
        const history = Array.isArray(item.customfields?._ruleHistory) ? item.customfields._ruleHistory : [];
        item.customfields = { ...(item.customfields || {}), _ruleHistory: [...history, {
          ruleId: rule.id, ruleName: rule.name, field, before: before ?? null, after: after ?? null,
          target: target || null, appliedAt: now.toISOString(),
        }].slice(-30) };
        item.customFields = item.customfields;
      }
      if (result.excluded) excluded++;
      else applied++;
    }
  }
  return { applied, excluded, aiQueued };
}

/**
 * La règle est-elle dans sa fenêtre de validité à l'instant `now` ?
 * Accepte validFrom/validTo (JSON de règle) et startDate/endDate (colonnes DB,
 * en camelCase ou lowercase — les lignes SQL brutes arrivent en lowercase).
 * Une date non parseable est ignorée (la règle reste active).
 */
function isRuleActiveAt(rule, now = new Date()) {
  if (!rule) return false;
  const from = rule.validFrom ?? rule.validfrom ?? rule.startDate ?? rule.startdate ?? null;
  const to = rule.validTo ?? rule.validto ?? rule.endDate ?? rule.enddate ?? null;
  if (from) {
    const d = new Date(from);
    if (!Number.isNaN(d.getTime()) && d > now) return false;
  }
  if (to) {
    const d = new Date(to);
    if (!Number.isNaN(d.getTime()) && d < now) return false;
  }
  return true;
}

/**
 * Filtre et trie les règles actives pour un compte/scope donné.
 * @param {object} options - { now?: Date } injectable pour les tests
 */
function getActiveRules(rules, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  return (rules || [])
    .filter(r => r.isActive !== false && r.isactive !== false)
    .filter(r => isRuleActiveAt(r, now))
    .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
}

function parseRuleJson(value) {
  return typeof value === 'string' ? JSON.parse(value || '{}') : (value || {});
}

/**
 * Applique une règle à UN item, en mémoire, sans DB : cœur pur partagé entre
 * l'exécution réelle et l'aperçu d'impact. Modifie l'item en place.
 * @param {object} rule - { conditionJson|conditionjson, actionJson|actionjson, validFrom?, validTo?, ... }
 * @param {object} options - { now?: Date }
 * @returns {{ matched, excluded, deferredAiFill, change: {field, before, after}|null }}
 */
function applyRuleToItem(rule, item, options = {}) {
  const base = { matched: false, excluded: false, deferredAiFill: false, change: null };
  if (!rule || !item) return base;
  const now = options.now instanceof Date ? options.now : new Date();
  if (!isRuleActiveAt(rule, now)) return base;
  const conditionJson = parseRuleJson(rule.conditionJson ?? rule.conditionjson);
  const actionJson = parseRuleJson(rule.actionJson ?? rule.actionjson);
  if (!evaluateCondition(conditionJson, item, now)) return base;

  const runtimeAction = withRuntimeDestinationTarget(actionJson, options.destinationId || null);
  const params = runtimeAction.params || {};
  const field = runtimeAction.type === 'exclude' ? null : (params.field || null);
  const target = field ? normalizeActionTarget(params) : null;
  const read = () => (target ? readTargetedValue(item, field, target) : getFieldValue(item, field));
  const before = field ? (read() ?? null) : null;
  const result = applyAction(runtimeAction, item);
  const after = field ? (read() ?? null) : null;
  return {
    matched: true,
    excluded: !!result.excluded,
    deferredAiFill: !!result.deferredAiFill,
    change: field ? { field, before, after } : null,
  };
}

/**
 * Aperçu d'impact (dry-run) d'une règle sur une liste d'items : tout se passe
 * sur des copies, les items sources ne sont jamais modifiés, rien n'est persisté.
 * @param {object} options - { sampleSize?: number (défaut 20, max 50), now?: Date }
 * @returns {{ matchedCount, totalCount, samples: [{itemId, field, before, after}] }}
 */
function buildImpactPreview(items, rule, options = {}) {
  const requested = Number(options.sampleSize);
  const sampleSize = Math.min(
    Math.max(Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : 20, 1),
    50
  );
  const now = options.now instanceof Date ? options.now : new Date();
  let matchedCount = 0;
  const samples = [];
  for (const raw of items || []) {
    const cf = typeof raw.customfields === 'string'
      ? JSON.parse(raw.customfields || '{}')
      : (raw.customfields || {});
    // Copie profonde du customfields : le dry-run ne doit pas muter la source
    const item = { ...raw, customfields: JSON.parse(JSON.stringify(cf)) };
    item.customFields = item.customfields;
    const outcome = applyRuleToItem(rule, item, { now, destinationId: options.destinationId || null });
    if (!outcome.matched) continue;
    matchedCount++;
    const changed = outcome.excluded
      || (outcome.change && outcome.change.before !== outcome.change.after);
    if (changed && samples.length < sampleSize) {
      samples.push({
        itemId: raw.id ?? null,
        field: outcome.change ? outcome.change.field : null,
        before: outcome.change ? outcome.change.before : null,
        after: outcome.excluded ? null : (outcome.change ? outcome.change.after : null),
        ...(outcome.excluded ? { excluded: true } : {}),
      });
    }
  }
  return { matchedCount, totalCount: (items || []).length, samples };
}

const FEED_ITEM_COLUMNS = ['title', 'descriptionhtml', 'descriptiontext', 'imageurl', 'brand', 'sku', 'price', 'currency', 'inventory', 'url', 'gtin', 'mpn', 'condition'];
const RULES_BATCH_SIZE = 80;

/**
 * Met à jour FeedItem par batch (réduit les requêtes SQL).
 */
async function batchUpdateFeedItems(prisma, items, now) {
  if (!items.length) return;
  for (let b = 0; b < items.length; b += RULES_BATCH_SIZE) {
    const batch = items.slice(b, b + RULES_BATCH_SIZE);
    const params = [];
    const valueRows = [];
    const cols = ['id', ...FEED_ITEM_COLUMNS, 'customfields', 'updatedat'];
    for (let i = 0; i < batch.length; i++) {
      const item = batch[i];
      const cf = item.customfields || {};
      const rowParams = [item.id];
      for (const col of FEED_ITEM_COLUMNS) {
        const camel = col.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
        const val = item[col] ?? item[camel];
        rowParams.push(val === null || val === undefined ? null : (typeof val === 'number' ? val : String(val)));
      }
      rowParams.push(JSON.stringify(cf), now);
      params.push(...rowParams);
      const base = params.length - rowParams.length;
      const placeholders = rowParams.map((_, j) => {
        const idx = base + j + 1;
        if (j === 0) return `$${idx}::text`;
        if (j === rowParams.length - 1) return `$${idx}::timestamptz`;
        if (j === rowParams.length - 2) return `$${idx}::jsonb`;
        if (cols[j] === 'price') return `$${idx}::numeric`;
        if (cols[j] === 'inventory') return `$${idx}::integer`;
        return `$${idx}::text`;
      });
      valueRows.push(`(${placeholders.join(', ')})`);
    }
    const setList = FEED_ITEM_COLUMNS.map(c => `"${c}" = v."${c}"`).join(', ');
    const vCols = cols.map(c => c === 'customfields' ? 'customfields' : `"${c}"`).join(', ');
    const sql = `UPDATE "FeedItem" f SET ${setList}, customfields = v.customfields::jsonb, updatedat = v.updatedat FROM (VALUES ${valueRows.join(', ')}) AS v(${vCols}) WHERE f.id = v.id`;
    await prisma.$executeRawUnsafe(sql, ...params);
  }
}

/**
 * Applique les règles avec runOnIngestion=true après une ingestion.
 * À appeler depuis le pipeline ingestion, AVANT applyEnrichmentSources.
 * @param {object} prisma - Prisma client
 * @param {string} feedId - ID du flux ingéré
 * @param {string} accountId - ID du compte
 * @param {function} createRevision - fn(prisma, itemId, snapshot, source)
 * @returns {{ applied: number, excluded: number, rulesCount: number }}
 */
async function applyRulesOnIngestion(prisma, feedId, accountId, createRevision) {
  if (!prisma || !feedId || !accountId) return { applied: 0, excluded: 0, rulesCount: 0 };
  const rules = await prisma.$queryRawUnsafe(`
    SELECT id, name, conditionjson, actionjson, feedids, channelids, priority, isactive, startdate, enddate
    FROM "Rule"
    WHERE accountid = $1::text AND isactive = true AND runoningestion = true
    ORDER BY priority ASC
  `, accountId);
  const activeRules = getActiveRules(rules);
  if (activeRules.length === 0) return { applied: 0, excluded: 0, rulesCount: 0 };
  const items = await prisma.$queryRawUnsafe(`
    SELECT i.*, i.feedid
    FROM "FeedItem" i
    WHERE i.feedid = $1::text AND i.sourceactive = true
  `, feedId);
  if (!items || items.length === 0) return { applied: 0, excluded: 0, rulesCount: activeRules.length };
  const itemsToProcess = items.map(it => {
    const customfields = typeof it.customfields === 'string' ? JSON.parse(it.customfields || '{}') : (it.customfields || {});
    return { ...it, customfields };
  });
  const aiFillTasks = [];
  const { applied, excluded, aiQueued } = applyRules(itemsToProcess, activeRules, feedId, null, { aiFillTasks, recordChanges: true });
  const aiResult = aiFillTasks.length > 0
    ? await executeAiFillTasks(prisma, aiFillTasks, { feedId })
    : { applied: 0, skipped: 0, failed: 0, totalCost: 0 };
  const now = new Date().toISOString();
  const toUpdate = itemsToProcess.filter(it => !it._excluded);
  await batchUpdateFeedItems(prisma, toUpdate, now);
  if (createRevision && toUpdate.length > 0 && toUpdate.length <= 500) {
    const { buildItemSnapshot } = require('../lib/revisions');
    for (const item of toUpdate) {
      try {
        const snap = buildItemSnapshot({ ...item, customfields: item.customfields || {} });
        await createRevision(prisma, item.id, snap, 'rule');
      } catch (revErr) {
        console.warn('Révision rule (ingestion) non créée:', revErr.message);
      }
    }
  }
  return {
    applied: applied + aiResult.applied,
    excluded,
    rulesCount: activeRules.length,
    aiQueued,
    aiApplied: aiResult.applied,
    aiSkipped: aiResult.skipped,
    aiFailed: aiResult.failed,
    aiCost: aiResult.totalCost,
  };
}

module.exports = {
  getFieldValue,
  setFieldValue,
  evaluateCondition,
  applyAction,
  applyRules,
  applyRuleToItem,
  buildImpactPreview,
  isRuleActiveAt,
  getActiveRules,
  applyRulesOnIngestion,
  batchUpdateFeedItems,
  applyTextTransform,
  truncateValue,
  FEED_ITEM_COLUMNS
};
