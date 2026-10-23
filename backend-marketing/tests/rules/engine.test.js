/**
 * Tests du moteur de règles : nouveaux opérateurs, nouvelles actions,
 * portée par canal (target), fenêtre de validité avec `now` injectable.
 */
const test = require('node:test');
const assert = require('node:assert');
const {
  evaluateCondition,
  applyAction,
  applyRules,
  applyRuleToItem,
  isRuleActiveAt,
  getActiveRules,
  truncateValue,
  applyTextTransform,
} = require('../../rules/engine');
const {
  validateRule,
  validateActionJson,
  validateCondition,
} = require('../../rules/schemas');

// Raccourci : conditionJson à condition unique
function cond(field, operator, value) {
  return { operator: 'AND', conditions: [{ field, operator, value }] };
}

// ---------------------------------------------------------------------------
// Nouveaux opérateurs de condition
// ---------------------------------------------------------------------------

test('not_contains : vrai quand la valeur ne contient pas la sous-chaîne (insensible à la casse)', () => {
  const item = { title: 'Chaussure de running Nike' };
  assert.strictEqual(evaluateCondition(cond('title', 'not_contains', 'adidas'), item), true);
  assert.strictEqual(evaluateCondition(cond('title', 'not_contains', 'NIKE'), item), false);
  // Valeur absente → chaîne vide → ne contient rien
  assert.strictEqual(evaluateCondition(cond('brand', 'not_contains', 'x'), item), true);
});

test('length_gt / length_lt : longueur de la valeur en chaîne', () => {
  const item = { title: '12345', brand: null };
  assert.strictEqual(evaluateCondition(cond('title', 'length_gt', 4), item), true);
  assert.strictEqual(evaluateCondition(cond('title', 'length_gt', 5), item), false);
  assert.strictEqual(evaluateCondition(cond('title', 'length_lt', 6), item), true);
  assert.strictEqual(evaluateCondition(cond('title', 'length_lt', 5), item), false);
  // Valeur absente → longueur 0
  assert.strictEqual(evaluateCondition(cond('brand', 'length_lt', 1), item), true);
  assert.strictEqual(evaluateCondition(cond('brand', 'length_gt', 0), item), false);
});

test('between : bornes incluses, coercition numérique des chaînes', () => {
  assert.strictEqual(evaluateCondition(cond('price', 'between', [10, 20]), { price: 15 }), true);
  assert.strictEqual(evaluateCondition(cond('price', 'between', [10, 20]), { price: 10 }), true);
  assert.strictEqual(evaluateCondition(cond('price', 'between', [10, 20]), { price: 20 }), true);
  assert.strictEqual(evaluateCondition(cond('price', 'between', [10, 20]), { price: 9.99 }), false);
  assert.strictEqual(evaluateCondition(cond('price', 'between', [10, 20]), { price: 20.01 }), false);
  // Le SQL brut renvoie parfois les numériques en chaîne
  assert.strictEqual(evaluateCondition(cond('price', 'between', [10, 20]), { price: '15.5' }), true);
  // value mal formée ou valeur non numérique → false
  assert.strictEqual(evaluateCondition(cond('price', 'between', [10]), { price: 15 }), false);
  assert.strictEqual(evaluateCondition(cond('price', 'between', [10, 20]), { price: 'abc' }), false);
});

// ---------------------------------------------------------------------------
// Action lookup_table
// ---------------------------------------------------------------------------

test('lookup_table : remplace via la table de correspondance', () => {
  const item = { brand: 'nke' };
  applyAction({
    type: 'lookup_table',
    params: { field: 'brand', mappings: [{ from: 'nke', to: 'Nike' }, { from: 'adds', to: 'Adidas' }] },
  }, item);
  assert.strictEqual(item.brand, 'Nike');
});

test('lookup_table : caseInsensitive matche sans tenir compte de la casse', () => {
  const item = { brand: 'NIKE' };
  applyAction({
    type: 'lookup_table',
    params: { field: 'brand', mappings: [{ from: 'nike', to: 'Nike' }], caseInsensitive: true },
  }, item);
  assert.strictEqual(item.brand, 'Nike');
  // Sans caseInsensitive : pas de correspondance → inchangé
  const item2 = { brand: 'NIKE' };
  applyAction({
    type: 'lookup_table',
    params: { field: 'brand', mappings: [{ from: 'nike', to: 'Nike' }] },
  }, item2);
  assert.strictEqual(item2.brand, 'NIKE');
});

test('lookup_table : keepUnmatched (défaut true) laisse la valeur, false la vide', () => {
  const item = { brand: 'Puma' };
  applyAction({
    type: 'lookup_table',
    params: { field: 'brand', mappings: [{ from: 'nke', to: 'Nike' }] },
  }, item);
  assert.strictEqual(item.brand, 'Puma');

  const item2 = { brand: 'Puma' };
  applyAction({
    type: 'lookup_table',
    params: { field: 'brand', mappings: [{ from: 'nke', to: 'Nike' }], keepUnmatched: false },
  }, item2);
  assert.strictEqual(item2.brand, '');
});

test('calculate : accepte un champ personnalisé numérique issu du CSV', () => {
  const item = { customfields: { marge: '32,5' } };
  applyAction({
    type: 'calculate',
    params: { field: 'customfields.marge', formula: 'value * 1.1' },
  }, item);
  assert.strictEqual(item.customfields.marge, 35.75);
});

// ---------------------------------------------------------------------------
// Action text_transform
// ---------------------------------------------------------------------------

test('text_transform : chaque transformation', () => {
  assert.strictEqual(applyTextTransform('abc Déf', 'uppercase'), 'ABC DÉF');
  assert.strictEqual(applyTextTransform('ABC Déf', 'lowercase'), 'abc déf');
  // capitalize_first : seul le premier caractère change, le reste est préservé
  assert.strictEqual(applyTextTransform('iPHONE 15 pro', 'capitalize_first'), 'IPHONE 15 pro');
  assert.strictEqual(applyTextTransform('chaussure', 'capitalize_first'), 'Chaussure');
  // capitalize_words : Title Case complet (gère tirets et apostrophes)
  assert.strictEqual(applyTextTransform('robe d’été JEAN-PIERRE', 'capitalize_words'), 'Robe D’Été Jean-Pierre');
  assert.strictEqual(
    applyTextTransform('<p>Tee-shirt <b>bleu</b> &amp; blanc</p>', 'strip_html'),
    'Tee-shirt bleu & blanc'
  );
  assert.strictEqual(applyTextTransform('ligne 1\r\nligne 2\nligne 3', 'remove_linebreaks'), 'ligne 1 ligne 2 ligne 3');
  assert.strictEqual(applyTextTransform('  trop    d’espaces \t ici ', 'normalize_whitespace'), 'trop d’espaces ici');
  assert.strictEqual(applyTextTransform('iPhone 15 Pro 256Go', 'remove_digits'), 'iPhone Pro Go');
  assert.strictEqual(applyTextTransform('Réf. AB-1234-C 56', 'keep_digits_only'), '123456');
});

test('text_transform : applique sur l’item, champ null intact', () => {
  const item = { title: 'chaussure running', brand: null };
  applyAction({ type: 'text_transform', params: { field: 'title', transform: 'uppercase' } }, item);
  assert.strictEqual(item.title, 'CHAUSSURE RUNNING');
  applyAction({ type: 'text_transform', params: { field: 'brand', transform: 'uppercase' } }, item);
  assert.strictEqual(item.brand, null);
});

// ---------------------------------------------------------------------------
// Action truncate
// ---------------------------------------------------------------------------

test('truncate : chaîne plus courte que maxLength inchangée', () => {
  assert.strictEqual(truncateValue('court', 150, true), 'court');
  const item = { title: 'Petit titre' };
  applyAction({ type: 'truncate', params: { field: 'title', maxLength: 150 } }, item);
  assert.strictEqual(item.title, 'Petit titre');
});

test('truncate smart : ne coupe jamais un mot, pas d’ellipse', () => {
  // "Chaussure de running" → limite 12 tombe au milieu de "running"
  assert.strictEqual(truncateValue('Chaussure de running', 12, true), 'Chaussure de');
  // Limite tombant pile sur la fin d’un mot (le caractère suivant est un espace)
  assert.strictEqual(truncateValue('Chaussure de running', 9, true), 'Chaussure');
  // Limite tombant sur un espace : pas de demi-mot ni d’espace final
  assert.strictEqual(truncateValue('Chaussure de running', 10, true), 'Chaussure');
  assert.ok(!truncateValue('Chaussure de running', 12, true).includes('…'));
});

test('truncate : smart=false coupe dur, mot unique trop long coupé dur même en smart', () => {
  assert.strictEqual(truncateValue('Chaussure de running', 12, false), 'Chaussure de');
  assert.strictEqual(truncateValue('Chaussure', 12, false), 'Chaussure');
  assert.strictEqual(truncateValue('Anticonstitutionnellement', 10, true), 'Anticonsti');
});

// ---------------------------------------------------------------------------
// Portée par canal (target)
// ---------------------------------------------------------------------------

test('target platform : écrit customfields.optimized.gmc.title, item.title intact', () => {
  const item = { title: 'Titre global', customfields: {} };
  applyAction({
    type: 'set_value',
    params: { field: 'title', value: 'Titre GMC', target: { platform: 'gmc' } },
  }, item);
  assert.strictEqual(item.title, 'Titre global');
  assert.strictEqual(item.customfields.optimized.gmc.title, 'Titre GMC');
});

test('target : les transformations lisent la valeur effective canal (scopée si présente, sinon globale)', () => {
  // Valeur scopée déjà présente → c’est elle qui est transformée
  const item = {
    title: 'Titre global',
    customfields: { optimized: { gmc: { title: 'titre gmc existant' } } },
  };
  applyAction({
    type: 'text_transform',
    params: { field: 'title', transform: 'uppercase', target: { platform: 'gmc' } },
  }, item);
  assert.strictEqual(item.customfields.optimized.gmc.title, 'TITRE GMC EXISTANT');
  assert.strictEqual(item.title, 'Titre global');

  // Pas de valeur scopée → repli sur la valeur globale, écrite côté canal
  const item2 = { title: 'promo super offre', customfields: {} };
  applyAction({
    type: 'search_replace',
    params: { field: 'title', pattern: 'promo ', replacement: '', target: { platform: 'meta' } },
  }, item2);
  assert.strictEqual(item2.customfields.optimized.meta.title, 'super offre');
  assert.strictEqual(item2.title, 'promo super offre');
});

test('search_replace : traite les caractères regex comme du texte par défaut', () => {
  const item = { title: '[TEST GMC] Produit test' };
  applyAction({
    type: 'search_replace',
    params: { field: 'title', pattern: '[TEST GMC]', replacement: '[TEST RÈGLE GMC]' },
  }, item);
  assert.strictEqual(item.title, '[TEST RÈGLE GMC] Produit test');
});

test('search_replace : une regex doit être activée explicitement', () => {
  const item = { title: 'Produit   test' };
  applyAction({
    type: 'search_replace',
    params: { field: 'title', pattern: '\\s+', replacement: ' ', useRegex: true },
  }, item);
  assert.strictEqual(item.title, 'Produit test');
});

test('target : description scopée écrite dans optimized[platform].description, colonnes globales intactes', () => {
  const item = { title: 'T', descriptiontext: 'Description globale', customfields: {} };
  applyAction({
    type: 'template',
    params: { field: 'description', template: '{title} — {description}', target: { platform: 'amazon' } },
  }, item);
  assert.strictEqual(item.customfields.optimized.amazon.description, 'T — Description globale');
  assert.strictEqual(item.descriptiontext, 'Description globale');
  assert.strictEqual(item.descriptionhtml, undefined);
});

test('target destinationId : écrit dans customfields.optimizedDestinations[destinationId]', () => {
  const item = { title: 'Titre global', customfields: {} };
  applyAction({
    type: 'set_value',
    params: { field: 'title', value: 'Titre FR', target: { platform: 'gmc', destinationId: 'dest-fr' } },
  }, item);
  assert.strictEqual(item.title, 'Titre global');
  const scoped = item.customfields.optimizedDestinations['dest-fr'];
  assert.strictEqual(scoped.title, 'Titre FR');
  assert.strictEqual(scoped.platform, 'gmc');
  assert.strictEqual(scoped.destinationId, 'dest-fr');
});

test('applyRules propage la destination courante aux actions ciblées par plateforme', () => {
  const item = {
    id: 'p1', feedId: 'feed-1', sku: 'FP-TEST-1', title: 'Titre source',
    customfields: {
      optimizedDestinations: {
        'dest-fr': { platform: 'gmc', destinationId: 'dest-fr', title: 'Titre GMC France' },
      },
    },
  };
  const rules = [{
    id: 'r-dest', isactive: true,
    conditionjson: cond('sku', 'contains', 'FP-TEST-'),
    actionjson: {
      type: 'search_replace',
      params: { field: 'title', pattern: '$', replacement: ' [RÈGLE]', useRegex: true, target: { platform: 'gmc' } },
    },
    feedids: ['feed-1'], channelids: ['gmc', 'destination:dest-fr'],
  }];

  const result = applyRules([item], rules, 'feed-1', 'gmc', { destinationId: 'dest-fr' });
  assert.strictEqual(result.applied, 1);
  assert.strictEqual(item.customfields.optimizedDestinations['dest-fr'].title, 'Titre GMC France [RÈGLE]');
  assert.strictEqual(item.customfields.optimized?.gmc?.title, undefined);
});

test('target : lookup_table non matché avec keepUnmatched ne crée pas d’override canal', () => {
  const item = { title: 'Puma Suede', customfields: {} };
  applyAction({
    type: 'lookup_table',
    params: { field: 'title', mappings: [{ from: 'x', to: 'y' }], target: { platform: 'gmc' } },
  }, item);
  assert.strictEqual(item.customfields.optimized, undefined);
});

test('rétrocompatibilité : action sans target inchangée (écrit la colonne globale)', () => {
  const item = { title: 'ancien' };
  applyAction({ type: 'set_value', params: { field: 'title', value: 'nouveau' } }, item);
  assert.strictEqual(item.title, 'nouveau');
  assert.strictEqual(item.customfields, undefined);
});

// ---------------------------------------------------------------------------
// Fenêtre de validité (now injectable)
// ---------------------------------------------------------------------------

test('isRuleActiveAt : validFrom/validTo avec now injecté', () => {
  const rule = { validFrom: '2026-07-01T00:00:00Z', validTo: '2026-07-31T23:59:59Z' };
  assert.strictEqual(isRuleActiveAt(rule, new Date('2026-06-30T00:00:00Z')), false);
  assert.strictEqual(isRuleActiveAt(rule, new Date('2026-07-15T00:00:00Z')), true);
  assert.strictEqual(isRuleActiveAt(rule, new Date('2026-08-01T00:00:00Z')), false);
  // Sans fenêtre : toujours active
  assert.strictEqual(isRuleActiveAt({}, new Date('2000-01-01')), true);
  // Colonnes SQL lowercase (lignes brutes) prises en compte
  assert.strictEqual(isRuleActiveAt({ startdate: '2026-08-01T00:00:00Z' }, new Date('2026-07-15T00:00:00Z')), false);
});

test('applyRules ignore une règle hors fenêtre (options.now)', () => {
  const rule = {
    id: 'r1',
    conditionJson: cond('brand', 'is_not_empty'),
    actionJson: { type: 'set_value', params: { field: 'title', value: 'modifié' } },
    validFrom: '2026-07-01T00:00:00Z',
    validTo: '2026-07-31T23:59:59Z',
  };
  const mkItems = () => [{ id: 'i1', brand: 'Nike', title: 'original' }];

  const inWindow = mkItems();
  const r1 = applyRules(inWindow, [rule], null, null, { now: new Date('2026-07-15T12:00:00Z') });
  assert.strictEqual(r1.applied, 1);
  assert.strictEqual(inWindow[0].title, 'modifié');

  const outOfWindow = mkItems();
  const r2 = applyRules(outOfWindow, [rule], null, null, { now: new Date('2026-09-01T00:00:00Z') });
  assert.strictEqual(r2.applied, 0);
  assert.strictEqual(outOfWindow[0].title, 'original');
});

test('applyRules exécute les règles issues des lignes SQL brutes et respecte leur portée', () => {
  const rawRule = {
    id: 'r-sql',
    conditionjson: cond('brand', 'equals', 'nike'),
    actionjson: { type: 'set_value', params: { field: 'title', value: 'Titre Google' } },
    feedids: ['feed-1'],
    channelids: ['gmc'],
    priority: 10,
    isactive: true,
  };

  const matching = [{ id: 'i1', feedid: 'feed-1', brand: 'Nike', title: 'Original' }];
  const applied = applyRules(matching, [rawRule], null, 'gmc');
  assert.strictEqual(applied.applied, 1);
  assert.strictEqual(matching[0].title, 'Titre Google');

  const wrongChannel = [{ id: 'i2', feedid: 'feed-1', brand: 'Nike', title: 'Original' }];
  assert.strictEqual(applyRules(wrongChannel, [rawRule], null, 'meta').applied, 0);
  assert.strictEqual(wrongChannel[0].title, 'Original');

  const wrongFeed = [{ id: 'i3', feedid: 'feed-2', brand: 'Nike', title: 'Original' }];
  assert.strictEqual(applyRules(wrongFeed, [rawRule], null, 'gmc').applied, 0);
  assert.strictEqual(wrongFeed[0].title, 'Original');
});

test('getActiveRules filtre par fenêtre avec now injecté (camelCase et lowercase)', () => {
  const rules = [
    { id: 'a', priority: 2 },
    { id: 'b', priority: 1, startDate: '2026-08-01T00:00:00Z' },
    { id: 'c', priority: 0, enddate: '2026-01-01T00:00:00Z' },
  ];
  const active = getActiveRules(rules, { now: new Date('2026-07-15T00:00:00Z') });
  assert.deepStrictEqual(active.map(r => r.id), ['a']);
});

test('applyRuleToItem : fenêtre + condition + change before/after', () => {
  const rule = {
    conditionJson: cond('brand', 'equals', 'nike'),
    actionJson: { type: 'set_value', params: { field: 'title', value: 'Nouveau', target: { platform: 'gmc' } } },
  };
  const item = { id: 'i1', brand: 'Nike', title: 'Ancien', customfields: {} };
  const out = applyRuleToItem(rule, item, { now: new Date() });
  assert.strictEqual(out.matched, true);
  assert.strictEqual(out.excluded, false);
  assert.deepStrictEqual(out.change, { field: 'title', before: 'Ancien', after: 'Nouveau' });
  assert.strictEqual(item.title, 'Ancien');
  assert.strictEqual(item.customfields.optimized.gmc.title, 'Nouveau');

  // Hors fenêtre → non appliquée
  const out2 = applyRuleToItem(
    { ...rule, validTo: '2020-01-01T00:00:00Z' },
    { id: 'i2', brand: 'Nike', title: 'Ancien' },
    { now: new Date('2026-07-22T00:00:00Z') }
  );
  assert.strictEqual(out2.matched, false);
});

// ---------------------------------------------------------------------------
// Schémas
// ---------------------------------------------------------------------------

test('schéma : nouveaux opérateurs acceptés, contraintes de value', () => {
  assert.strictEqual(validateCondition({ field: 'title', operator: 'not_contains', value: 'x' }).valid, true);
  assert.strictEqual(validateCondition({ field: 'title', operator: 'length_gt', value: 150 }).valid, true);
  assert.strictEqual(validateCondition({ field: 'title', operator: 'length_gt', value: '150' }).valid, false);
  assert.strictEqual(validateCondition({ field: 'price', operator: 'between', value: [10, 20] }).valid, true);
  assert.strictEqual(validateCondition({ field: 'price', operator: 'between', value: [20, 10] }).valid, false);
  assert.strictEqual(validateCondition({ field: 'price', operator: 'between', value: [10] }).valid, false);
  assert.strictEqual(validateCondition({ field: 'price', operator: 'between', value: '10-20' }).valid, false);
});

test('schéma : lookup_table limité à 500 entrées, mappings {from,to} requis', () => {
  const mk = (n) => ({
    type: 'lookup_table',
    params: { field: 'brand', mappings: Array.from({ length: n }, (_, i) => ({ from: `a${i}`, to: `b${i}` })) },
  });
  assert.strictEqual(validateActionJson(mk(500)).valid, true);
  assert.strictEqual(validateActionJson(mk(501)).valid, false);
  assert.strictEqual(validateActionJson({ type: 'lookup_table', params: { field: 'brand', mappings: [] } }).valid, false);
  assert.strictEqual(validateActionJson({ type: 'lookup_table', params: { field: 'brand', mappings: [{ from: 'a' }] } }).valid, false);
});

test('schéma : text_transform et truncate', () => {
  assert.strictEqual(validateActionJson({ type: 'text_transform', params: { field: 'title', transform: 'uppercase' } }).valid, true);
  assert.strictEqual(validateActionJson({ type: 'text_transform', params: { field: 'title', transform: 'reverse' } }).valid, false);
  assert.strictEqual(validateActionJson({ type: 'truncate', params: { field: 'title', maxLength: 150 } }).valid, true);
  assert.strictEqual(validateActionJson({ type: 'truncate', params: { field: 'title', maxLength: 0 } }).valid, false);
  assert.strictEqual(validateActionJson({ type: 'truncate', params: { field: 'title', maxLength: 5001 } }).valid, false);
  assert.strictEqual(validateActionJson({ type: 'truncate', params: { field: 'title', maxLength: 150, smart: 'oui' } }).valid, false);
});

test('schéma : target accepté uniquement pour title/description et plateformes connues', () => {
  const ok = validateActionJson({
    type: 'set_value',
    params: { field: 'title', value: 'x', target: { platform: 'gmc' } },
  });
  assert.strictEqual(ok.valid, true);
  const okDest = validateActionJson({
    type: 'truncate',
    params: { field: 'description', maxLength: 500, target: { destinationId: 'dest-1' } },
  });
  assert.strictEqual(okDest.valid, true);
  // field non éligible
  assert.strictEqual(validateActionJson({
    type: 'set_value',
    params: { field: 'brand', value: 'x', target: { platform: 'gmc' } },
  }).valid, false);
  // plateforme inconnue
  assert.strictEqual(validateActionJson({
    type: 'set_value',
    params: { field: 'title', value: 'x', target: { platform: 'tiktok' } },
  }).valid, false);
  // target vide
  assert.strictEqual(validateActionJson({
    type: 'set_value',
    params: { field: 'title', value: 'x', target: {} },
  }).valid, false);
  // action non ciblable
  assert.strictEqual(validateActionJson({
    type: 'calculate',
    params: { field: 'title', formula: 'price * 2', target: { platform: 'gmc' } },
  }).valid, false);
});

test('schéma : validFrom/validTo (ISO, ordre) dans validateRule', () => {
  const base = {
    name: 'r',
    conditionJson: cond('brand', 'is_not_empty'),
    actionJson: { type: 'set_value', params: { field: 'title', value: 'x' } },
  };
  assert.strictEqual(validateRule({ ...base, validFrom: '2026-07-01T00:00:00Z', validTo: '2026-07-31T00:00:00Z' }).valid, true);
  assert.strictEqual(validateRule({ ...base, validFrom: 'pas-une-date' }).valid, false);
  assert.strictEqual(validateRule({ ...base, validFrom: '2026-08-01T00:00:00Z', validTo: '2026-07-01T00:00:00Z' }).valid, false);
  // Rétrocompat : règle sans fenêtre toujours valide
  assert.strictEqual(validateRule(base).valid, true);
});

test('dates : ISO, limites inclusives, dates invalides et délai relatif', () => {
 const now = new Date('2026-10-23T12:00:00Z');
 const item = {customfields:{date:'2026-10-20T18:00:00Z'}};
 assert.equal(evaluateCondition(cond('customfields.date','date_between',['2026-10-19','2026-10-20']),item,now),true);
 assert.equal(evaluateCondition(cond('customfields.date','date_before','2026-10-21'),item,now),true);
 assert.equal(evaluateCondition(cond('customfields.date','date_after','2026-10-21'),item,now),false);
 assert.equal(evaluateCondition(cond('customfields.date','date_older_than',2),item,now),true);
 assert.equal(evaluateCondition(cond('customfields.date','date_older_than',3),item,now),false);
 for (const value of ['',null,'20/10/2026','2026-02-30']) assert.equal(evaluateCondition(cond('date','date_before','2026-10-23'),{date:value}),false);
 assert.equal(validateCondition({field:'date',operator:'date_between',value:['2026-10-23','2026-10-20']}).valid,false);
});
test('les nombres importés en texte fonctionnent sans interpréter les valeurs vides ou malformées', () => {
 assert.equal(evaluateCondition(cond('price','gt','10'),{price:'12.50'}),true);
 for (const price of ['',null,'12 EUR']) assert.equal(evaluateCondition(cond('price','lt',20),{price}),false);
});
test('champ typé : création numérique, condition suivante et trace avant/après', () => {
 const actionJson={type:'set_value',params:{field:'customfields.score_produit',value:'42',valueType:'number'}};
 assert.equal(validateActionJson(actionJson).valid,true);
 const item={title:'Produit',customfields:{}};
 const rule={id:'r1',name:'Score',conditionJson:cond('title','is_not_empty'),actionJson};
 applyRules([item],[rule],null,null,{recordChanges:true});
 assert.equal(item.customfields.score_produit,42);
 assert.equal(evaluateCondition(cond('customfields.score_produit','gte',40),item),true);
 assert.equal(item.customfields._ruleHistory[0].before,null);
 assert.equal(item.customfields._ruleHistory[0].after,42);
 applyRules([item],[rule],null,null,{recordChanges:true});
 assert.equal(item.customfields._ruleHistory.length,1);
 assert.equal(validateActionJson({...actionJson,params:{...actionJson.params,value:'abc'}}).valid,false);
});
test('les champs commerciaux sans colonne persistent dans customfields', () => {
 const item={customfields:{}};
 applyAction({type:'set_value',params:{field:'availability',value:'in_stock'}},item);
 assert.equal(item.customfields.availability,'in_stock');
});
