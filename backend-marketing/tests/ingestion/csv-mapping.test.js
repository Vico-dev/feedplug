const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildNormalizedRow,
  getFirstNonEmptyValue,
  getRowValueCaseInsensitive,
  mapRowToItem,
  normalizeColumnName,
  normalizeMappingHeader,
} = require('../../ingestion/csv-mapping');
const { normalizeMappedDescription, copySourceColumnsToCustomFields } = require('../../ingestion/csv');

test('normalizeColumnName strips BOM and normalizes casing', () => {
  assert.equal(normalizeColumnName('\uFEFF Title '), 'title');
});

test('normalizeMappingHeader harmonise accents et séparateurs des intitulés français', () => {
  assert.equal(normalizeMappingHeader(' Catégorie_de produits Google '), 'categorie de produits google');
  assert.equal(normalizeMappingHeader("Tranche d’âge"), 'tranche d age');
  assert.equal(normalizeMappingHeader('livraison(frais livraison:pays livraison)'), 'livraison frais livraison pays livraison');
});

test('buildNormalizedRow keeps the first meaningful value for duplicated logical columns', () => {
  const row = buildNormalizedRow({
    '\uFEFFTitle': 'Produit A',
    title: '',
    SKU: 'SKU-001',
  });

  assert.deepEqual(row, {
    title: 'Produit A',
    sku: 'SKU-001',
  });
});

test('getRowValueCaseInsensitive and mapRowToItem support case-insensitive mappings', () => {
  const row = buildNormalizedRow({
    ID: '123',
    Title: 'Produit test',
    LINK: 'https://example.com/p/123',
  });

  assert.equal(getRowValueCaseInsensitive(row, ['title']), 'Produit test');
  assert.deepEqual(
    mapRowToItem(row, { sku: 'id', title: 'TITLE', url: 'link' }),
    { sku: '123', title: 'Produit test', url: 'https://example.com/p/123' }
  );
});

test('getFirstNonEmptyValue provides a last-resort identifier', () => {
  assert.equal(getFirstNonEmptyValue({ title: '', url: '', gtin: 'GTIN-42' }), 'GTIN-42');
});

test('une description CSV mappée alimente la colonne texte dédiée', () => {
  const plain = normalizeMappedDescription({ description: 'Description source complète' });
  assert.equal(plain.descriptionText, 'Description source complète');
  assert.equal(plain.descriptionHtml, undefined);

  const html = normalizeMappedDescription({ description: '<p>Description <strong>riche</strong></p>' });
  assert.equal(html.descriptionText, 'Description riche');
  assert.equal(html.descriptionHtml, '<p>Description <strong>riche</strong></p>');
});

test('les colonnes source non mappées restent disponibles pour les règles dynamiques', () => {
  const customFields = copySourceColumnsToCustomFields(
    { color: 'Rouge', title: 'Titre mappé' },
    { title: 'Titre source', color: 'Bleu', collection_saison: 'Été', marge: 32.5, _interne: 'secret' }
  );

  assert.deepEqual(customFields, {
    color: 'Rouge',
    title: 'Titre mappé',
    collection_saison: 'Été',
    marge: 32.5,
  });
});
