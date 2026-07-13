const test = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeGtin,
  normalizeTitle,
  normalizeBrand,
  canonicalizeBrand,
  brandKey,
  stripAccents,
  CONFIDENCE,
} = require('../../domains/comparator/matching');

test('normalizeGtin garde les chiffres, valide la longueur et aligne sur GTIN-14', () => {
  assert.equal(normalizeGtin('5452000012345'), '05452000012345'); // EAN-13 -> 14
  assert.equal(normalizeGtin('012345678905'), '00012345678905'); // UPC-12 -> 14
  assert.equal(normalizeGtin('  5 452 000 012 345 '), '05452000012345'); // espaces/ponctuation tolérés
});

test('normalizeGtin rejette les longueurs invalides et les valeurs bidon', () => {
  assert.equal(normalizeGtin('123'), null);
  assert.equal(normalizeGtin('abc'), null);
  assert.equal(normalizeGtin(''), null);
  assert.equal(normalizeGtin(null), null);
  assert.equal(normalizeGtin('00000000'), null); // que des zéros
});

test('UPC-12 et EAN-13 du même produit convergent sur la même clé GTIN-14', () => {
  assert.equal(normalizeGtin('012345678905'), normalizeGtin('0012345678905'));
});

test('normalizeTitle minuscule, retire accents et ponctuation, compacte les espaces', () => {
  assert.equal(normalizeTitle('Écran   PC 27" – Ultra HD!'), 'ecran pc 27 ultra hd');
  assert.equal(normalizeTitle(''), '');
  assert.equal(normalizeTitle(null), '');
});

test('normalizeBrand normalise ou retourne null', () => {
  assert.equal(normalizeBrand('Nike'), 'nike');
  assert.equal(normalizeBrand('  L’Oréal  '), 'l oreal');
  assert.equal(normalizeBrand(''), null);
  assert.equal(normalizeBrand(null), null);
});

test('normalizeBrand fait converger les variantes accents/ponctuation/espaces (classe du blocking)', () => {
  // Ce sont EXACTEMENT les paires que le matching regroupe désormais sur le même produit.
  assert.equal(normalizeBrand('L’Oréal'), normalizeBrand('L Oreal'));        // apostrophe + accent
  assert.equal(normalizeBrand('Dolce&Gabbana'), normalizeBrand('Dolce & Gabbana')); // esperluette
  assert.equal(normalizeBrand('Calvin-Klein'), normalizeBrand('CALVIN KLEIN'));      // tiret + casse
  assert.equal(normalizeBrand('  nike  '), normalizeBrand('Nike'));          // espaces + casse
});

test('normalizeBrand ne fait PAS converger les suffixes/abréviations (relève des alias, pas de brandnorm)', () => {
  // Garde-fou d'honnêteté : « Nike » ≠ « NIKE Inc. » — ce cas nécessite la table d'alias (Tier A),
  // pas normalizeBrand. Si un jour ça converge ici, c'est que le contrat a changé.
  assert.notEqual(normalizeBrand('Nike'), normalizeBrand('NIKE Inc.'));
});

test('normalizeBrand retourne null si la marque ne contient aucun caractère alphanumérique', () => {
  assert.equal(normalizeBrand('!!!'), null);   // que de la ponctuation → null (pas de faux blocking)
  assert.equal(normalizeBrand('—'), null);
});

test('canonicalizeBrand résout les alias, sinon identité (rétrocompatible sans map)', () => {
  const map = new Map([['nike inc', 'nike'], ['adidas ag', 'adidas']]);
  assert.equal(canonicalizeBrand('nike inc', map), 'nike');   // alias résolu
  assert.equal(canonicalizeBrand('nike', map), 'nike');       // pas d'alias → identité
  assert.equal(canonicalizeBrand('puma', map), 'puma');
  assert.equal(canonicalizeBrand(null, map), null);
  assert.equal(canonicalizeBrand('nike inc', null), 'nike inc'); // pas de map → identité (comportement brandnorm seul)
});

test('brandKey = normalize PUIS canonicalize : « Nike » = « NIKE Inc. » une fois l’alias posé', () => {
  const map = new Map([['nike inc', 'nike']]);
  // AVEC alias : les deux variantes convergent sur la même clé de blocking → 1 seul produit.
  assert.equal(brandKey('NIKE Inc.', map), brandKey('Nike', map));
  assert.equal(brandKey('NIKE Inc.', map), 'nike');
  // SANS alias : borné à la normalisation (accents/ponctuation), « nike inc » ≠ « nike ».
  assert.equal(brandKey('NIKE Inc.', null), 'nike inc');
  assert.notEqual(brandKey('NIKE Inc.', null), brandKey('Nike', null));
});

test('stripAccents retire les diacritiques sans changer la casse', () => {
  assert.equal(stripAccents('Crème brûlée'), 'Creme brulee');
});

test('CONFIDENCE respecte la hiérarchie gtin > mpn_brand > fuzzy_title', () => {
  assert.ok(CONFIDENCE.gtin > CONFIDENCE.mpn_brand);
  assert.ok(CONFIDENCE.mpn_brand > CONFIDENCE.fuzzy_title);
});
