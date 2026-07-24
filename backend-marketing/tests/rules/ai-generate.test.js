const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPrompt, extractJson, generateRuleFromText } = require('../../rules/ai-generate');

// Faux Gemini : renvoie le texte fourni, dans la forme candidates[].content.parts[].text.
function fakeGemini(responseText) {
  return async () => ({
    ok: true,
    json: async () => ({ candidates: [{ content: { parts: [{ text: responseText }] } }] }),
  });
}

test('buildPrompt inclut le vocabulaire réel (opérateurs, actions, transforms) + les colonnes du flux', () => {
  const p = buildPrompt('mets les titres en majuscule', ['couleur', 'matiere']);
  assert.match(p, /uppercase/);
  assert.match(p, /text_transform/);
  assert.match(p, /between/);
  assert.match(p, /couleur/);
  assert.match(p, /matiere/);
  // L'instruction de l'utilisateur est reprise.
  assert.match(p, /majuscule/);
});

test('extractJson récupère le JSON même entouré de bavardage / de ```', () => {
  const rule = extractJson('Voici la règle :\n```json\n{"name":"x","conditionJson":{"conditions":[]},"actionJson":{"type":"exclude"}}\n```\nVoilà.');
  assert.equal(rule.name, 'x');
  assert.equal(rule.actionJson.type, 'exclude');
  assert.equal(extractJson('pas de json ici'), null);
});

test('generateRuleFromText : une sortie IA VALIDE est renvoyée telle quelle', async () => {
  const valid = JSON.stringify({
    name: 'Titres en majuscules',
    conditionJson: { operator: 'AND', conditions: [{ field: 'title', operator: 'is_not_empty' }] },
    actionJson: { type: 'text_transform', params: { field: 'title', transform: 'uppercase' } },
  });
  const { rule } = await generateRuleFromText({
    instruction: 'mets tous les titres en majuscule',
    apiKey: 'test-key',
    fetchImpl: fakeGemini(valid),
  });
  assert.equal(rule.actionJson.params.transform, 'uppercase');
  assert.equal(rule.actionJson.params.field, 'title');
});

test('generateRuleFromText : une sortie IA NON conforme est REJETÉE (fail-safe, jamais de règle cassée)', async () => {
  const invalid = JSON.stringify({
    name: 'Règle bidon',
    conditionJson: { conditions: [{ field: 'title', operator: 'operateur_qui_nexiste_pas', value: 'x' }] },
    actionJson: { type: 'action_inexistante' },
  });
  await assert.rejects(
    () => generateRuleFromText({ instruction: 'fais un truc', apiKey: 'k', fetchImpl: fakeGemini(invalid) }),
    /pas valide|exploitable/i,
  );
});

test('generateRuleFromText : réponse illisible → erreur claire, pas de crash', async () => {
  await assert.rejects(
    () => generateRuleFromText({ instruction: 'x y z', apiKey: 'k', fetchImpl: fakeGemini('blabla sans json') }),
    /exploitable|reformulez/i,
  );
});

test('generateRuleFromText : sans clé IA → message explicite', async () => {
  await assert.rejects(
    () => generateRuleFromText({ instruction: 'mets en majuscule', apiKey: '' }),
    /indisponible|GEMINI/i,
  );
});

test('generateRuleFromText : instruction vide → refus', async () => {
  await assert.rejects(
    () => generateRuleFromText({ instruction: '', apiKey: 'k', fetchImpl: fakeGemini('{}') }),
    /décrivez|quelques mots/i,
  );
});
