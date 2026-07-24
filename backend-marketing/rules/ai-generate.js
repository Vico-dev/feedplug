'use strict';

/**
 * rules/ai-generate.js — Génération d'une règle de flux à partir d'une
 * instruction en LANGAGE NATUREL (« Mets les titres en majuscule et ajoute la
 * marque au début si elle manque »).
 *
 * Différenciateur produit : ni Channable, ni Lengow, ni DataFeedWatch ne
 * proposent ça. La faiblesse n°1 citée dans TOUS les avis clients de ces
 * outils (G2/Capterra) est la complexité / courbe d'apprentissage du moteur
 * de règles. Ici, l'utilisateur décrit son intention, l'IA écrit la règle.
 *
 * Fiabilité : la sortie de Gemini est TOUJOURS validée contre le schéma réel
 * (`validateRule`). Si l'IA produit une règle non conforme (opérateur inconnu,
 * action invalide…), on rejette avec un message clair — JAMAIS de règle
 * cassée persistée. C'est une aide à la RÉDACTION : l'utilisateur relit et
 * sauvegarde via le chemin normal (POST /rules), rien n'est appliqué à l'aveugle.
 */

const {
  CONDITION_OPERATORS,
  ACTION_TYPES,
  TEXT_TRANSFORMS,
  TARGET_PLATFORMS,
  validateRule,
} = require('./schemas');

const DEFAULT_MODEL = 'gemini-2.5-flash';

// Champs produit standard adressables par une règle (title/description sont
// aussi ciblables par canal). Sert à cadrer l'IA et à lui montrer le vocabulaire.
const STANDARD_FIELDS = [
  'title', 'description', 'brand', 'price', 'gtin', 'mpn', 'sku',
  'availability', 'condition', 'imageUrl', 'url', 'google_product_category',
];

/**
 * Construit le prompt : on donne à l'IA le vocabulaire EXACT du moteur + les
 * colonnes réelles du flux + l'intention, et on exige un JSON unique.
 * PUR (testable sans réseau).
 */
function buildPrompt(instruction, columns) {
  const fields = Array.from(new Set([...STANDARD_FIELDS, ...(columns || [])])).slice(0, 60);
  return [
    "Tu es un assistant qui traduit une intention métier en UNE règle de flux produit, au format JSON strict.",
    "Réponds UNIQUEMENT avec l'objet JSON, sans texte autour, sans ```.",
    "",
    "Structure attendue (RESPECTE-LA EXACTEMENT) :",
    '{',
    '  "name": "<nom court en français décrivant la règle>",',
    '  "conditionJson": { "operator": "AND" | "OR", "conditions": [ { "field": "<champ>", "operator": "<operateur>", "value": <valeur> } ] },',
    '  "actionJson": { "type": "<action>", "params": { "field": "<champ cible>", ...autres paramètres } }',
    '}',
    "",
    "IMPORTANT :",
    "  - Les paramètres de l'action sont TOUJOURS dans actionJson.params (jamais à la racine).",
    "  - conditions ne peut PAS être vide. Pour appliquer à TOUS les produits, utilise",
    '    une condition toujours vraie : { "field": "title", "operator": "is_not_empty" }.',
    "",
    `Opérateurs de condition autorisés : ${CONDITION_OPERATORS.join(', ')}.`,
    "  (is_empty/is_not_empty n'ont pas de value ; in/not_in prennent un tableau ; between prend [min,max] ; length_gt/length_lt et lt/lte/gt/gte prennent un nombre ; regex prend un motif.)",
    "",
    `Types d'action autorisés (dans actionJson.type) : ${ACTION_TYPES.join(', ')}.`,
    "  params selon le type :",
    "  - set_value : { field, value }",
    "  - template : { field, template } (gabarit avec {{autre_champ}}, ex. \"{{brand}} - {{title}}\")",
    "  - concat : { field, fields:[...], separator }",
    "  - copy_field : { field, sourceField }",
    "  - search_replace : { field, pattern, replacement }",
    `  - text_transform : { field, transform } avec transform ∈ ${TEXT_TRANSFORMS.join(', ')}`,
    "  - truncate : { field, maxLength (1-5000), smart:true }",
    "  - lookup_table : { field, mappings:[{from,to}], caseInsensitive, keepUnmatched }",
    "  - calculate : { field, formula } (ex. \"price * 1.2\")",
    "  - exclude : { } (params vide, exclut le produit)",
    "  - ai_fill : { field }",
    "",
    "Portée par canal (optionnelle) : pour n'appliquer une action de CONTENU (title|description) qu'à un canal,",
    `  ajoute \"target\": { \"platform\": \"<${TARGET_PLATFORMS.join('|')}>\" } dans actionJson.params.`,
    "",
    `Champs disponibles : ${fields.join(', ')}.`,
    "",
    `Intention de l'utilisateur : « ${String(instruction || '').slice(0, 500)} »`,
    "",
    "Renvoie l'objet JSON de la règle correspondante.",
  ].join('\n');
}

/** Extrait le premier objet JSON d'un texte (l'IA ajoute parfois du bavardage). PUR. */
function extractJson(text) {
  if (!text) return null;
  const cleaned = String(text).replace(/```json/gi, '').replace(/```/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch (_) {
    return null;
  }
}

/** Appel Gemini bas niveau (même mécanique que domains/comparator/ai-categorization). */
async function callGemini(fetchImpl, apiKey, model, prompt) {
  const doFetch = fetchImpl || fetch;
  const res = await doFetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
    },
  );
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Gemini ${res.status}: ${String(detail).slice(0, 160)}`);
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Réponse IA vide');
  return text;
}

/**
 * Génère une règle validée depuis une instruction en langage naturel.
 * @returns {Promise<{ rule: object }>} règle conforme au schéma (NON persistée).
 * @throws si pas de clé IA, réponse illisible, ou règle non conforme au schéma.
 */
async function generateRuleFromText({ instruction, columns = [], apiKey, model, fetchImpl } = {}) {
  const key = apiKey !== undefined ? apiKey : process.env.GEMINI_API_KEY;
  if (!key) throw new Error("Génération IA indisponible (clé GEMINI_API_KEY absente).");
  if (!instruction || String(instruction).trim().length < 3) {
    throw new Error('Décrivez la règle souhaitée (au moins quelques mots).');
  }

  const prompt = buildPrompt(instruction, columns);
  const raw = await callGemini(fetchImpl, key, (model || DEFAULT_MODEL), prompt);
  const parsed = extractJson(raw);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error("L'IA n'a pas produit de règle exploitable. Reformulez votre demande.");
  }

  // Garde-fou ABSOLU : on ne renvoie une règle que si elle passe la MÊME
  // validation que la création manuelle. Sinon, échec clair.
  const check = validateRule(parsed);
  if (!check.valid) {
    const err = new Error("La règle générée n'est pas valide. Reformulez ou précisez votre demande.");
    err.details = check.errors;
    throw err;
  }
  return { rule: parsed };
}

module.exports = {
  DEFAULT_MODEL,
  STANDARD_FIELDS,
  buildPrompt,
  extractJson,
  generateRuleFromText,
};
