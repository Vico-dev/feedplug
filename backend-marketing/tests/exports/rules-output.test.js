'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildFeedExport, ExportError } = require('../../domains/exports/build-export');

function makeDeps() {
  return {
    AMAZON_CHANNEL_CONFIG: {},
    escapeCsvCell(value) {
      const text = String(value ?? '');
      return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    },
    filterItemsForDestinationActivation: async (items) => items,
    getOptimizedContentForPlatform(item) {
      return { title: item.title || '', description: item.descriptionText || item.descriptiontext || '', highlights: [] };
    },
    normalizeAvailabilityForGMC: () => 'in_stock',
    normalizeConditionForGMC: () => 'new',
  };
}

function makePrisma({ ruleFailure = false, items = null, rules = null } = {}) {
  return {
    async $queryRawUnsafe(sql) {
      if (/FROM "Rule"/.test(sql)) {
        if (ruleFailure) throw new Error('rule database unavailable');
        return rules ?? [{
          id: 'r1', priority: 10, isactive: true,
          conditionjson: { operator: 'AND', conditions: [{ field: 'brand', operator: 'equals', value: 'Nike' }] },
          actionjson: { type: 'set_value', params: { field: 'title', value: 'Titre final' } },
          feedids: ['feed-1'], channelids: ['gmc'],
        }];
      }
      return items ?? [{
        id: 'p1', feedId: 'feed-1', originId: 'SKU-1', title: 'Titre source', descriptionText: 'Description',
        brand: 'Nike', price: 20, currency: 'EUR', inventory: 2, url: 'https://example.test/p1', imageUrl: 'https://example.test/p1.jpg', customfields: {},
      }];
    },
    aBTest: { async findMany() { return []; } },
    aBTestAssignment: { async findMany() { return []; } },
  };
}

test('l’export GMC utilise le pipeline partagé et expose son bilan', async () => {
  const result = await buildFeedExport({
    prisma: makePrisma(), feed: { id: 'feed-1', accountId: 'acc-1' },
    platform: 'gmc', format: 'csv', deps: makeDeps(),
  });
  assert.match(result.body, /Titre final/);
  assert.doesNotMatch(result.body, /Titre source/);
  assert.deepEqual(result.ruleExecution, {
    activeRules: 1,
    activeRuleIds: ['r1'],
    transformations: 1,
    excluded: 0,
    aiQueued: 0,
    inputProducts: 1,
    outputProducts: 1,
  });
});

test('l’export GMC applique une règle ciblée à la valeur optimisée de la destination', async () => {
  const { getOptimizedContentForPlatform } = require('../../utils/platform-content');
  const result = await buildFeedExport({
    prisma: makePrisma({
      rules: [{
        id: 'r-dest', priority: 10, isactive: true,
        conditionjson: { operator: 'AND', conditions: [{ field: 'sku', operator: 'contains', value: 'FP-TEST-' }] },
        actionjson: {
          type: 'search_replace',
          params: { field: 'title', pattern: '$', replacement: ' [RÈGLE]', useRegex: true, target: { platform: 'gmc' } },
        },
        feedids: ['feed-1'], channelids: ['gmc', 'destination:dest-fr'],
      }],
      items: [{
        id: 'p1', feedId: 'feed-1', originId: 'FP-TEST-1', sku: 'FP-TEST-1', title: 'Titre source',
        descriptionText: 'Description', brand: 'Marque', price: 20, currency: 'EUR', inventory: 2,
        url: 'https://example.test/p1', imageUrl: 'https://example.test/p1.jpg',
        customfields: {
          optimizedDestinations: {
            'dest-fr': { platform: 'gmc', destinationId: 'dest-fr', title: 'Titre GMC France' },
          },
        },
      }],
    }),
    feed: { id: 'feed-1', accountId: 'acc-1' },
    platform: 'gmc', format: 'csv', destinationContext: { id: 'dest-fr', slug: 'fr' },
    deps: { ...makeDeps(), getOptimizedContentForPlatform },
  });
  assert.match(result.body, /Titre GMC France \[RÈGLE\]/);
  assert.equal(result.ruleExecution.transformations, 1);
});

test('l’export GMC normalise les valeurs localisées d’un catalogue français', async () => {
  const result = await buildFeedExport({
    prisma: makePrisma({
      rules: [],
      items: [{
        id: 'p-fr', feedId: 'feed-1', originId: 'SKU-FR', title: 'Produit français', descriptionText: 'Description',
        brand: 'Marque', price: 27, currency: null, inventory: null, url: 'https://example.test/fr',
        imageUrl: 'https://example.test/fr.jpg', gtin: '3770017754209', condition: 'neuf',
        customfields: {
          availability: 'en stock', sale_price: '24.30 EUR', gender: 'unisexe', age_group: 'bébés',
          adult: 'non', shipping: '3.90 EUR:FR',
        },
      }, {
        id: 'p-fr-toddler', feedId: 'feed-1', originId: 'SKU-TODDLER', title: 'Produit tout-petit', descriptionText: 'Description',
        brand: 'Marque', price: 15, currency: 'EUR', inventory: null, url: 'https://example.test/fr-toddler',
        imageUrl: 'https://example.test/fr-toddler.jpg', gtin: '3770017754216', condition: 'new',
        customfields: {
          availability: 'en stock', gender: 'unisexe', age_group: 'tout-petits', adult: 'non',
        },
      }],
    }),
    feed: { id: 'feed-1', accountId: 'acc-1' }, platform: 'gmc', format: 'csv',
    deps: {
      ...makeDeps(),
      normalizeAvailabilityForGMC: require('../../domains/gmc/push').normalizeAvailabilityForGMC,
      normalizeConditionForGMC: require('../../domains/gmc/push').normalizeConditionForGMC,
    },
  });

  assert.match(result.body, /in_stock/);
  assert.match(result.body, /24\.30 EUR/);
  assert.match(result.body, /unisex/);
  assert.match(result.body, /infant/);
  assert.match(result.body, /toddler/);
  assert.match(result.body, /FR:::3\.90 EUR/);
  assert.doesNotMatch(result.body, /NaN/);
});

test('l’export GMC contient les highlights optimisés et aucune fausse catégorie par défaut', async () => {
  const result = await buildFeedExport({
    prisma: makePrisma({ rules: [] }),
    feed: { id: 'feed-1', accountId: 'acc-1' },
    platform: 'gmc',
    format: 'csv',
    deps: {
      ...makeDeps(),
      getOptimizedContentForPlatform(item) {
        return {
          title: item.title || '',
          description: item.descriptionText || '',
          highlights: ['Matière naturelle', 'Fabrication durable'],
        };
      },
    },
  });

  assert.match(result.body, /product_highlight/);
  assert.match(result.body, /Matière naturelle \| Fabrication durable/);
  assert.doesNotMatch(result.body, /Apparel & Accessories > Clothing/);
});

test('l’export échoue explicitement si les règles ne peuvent pas être préparées', async () => {
  await assert.rejects(
    buildFeedExport({
      prisma: makePrisma({ ruleFailure: true }), feed: { id: 'feed-1', accountId: 'acc-1' },
      platform: 'gmc', format: 'csv', deps: makeDeps(),
    }),
    (error) => error instanceof ExportError && error.status === 503,
  );
});

test('a saved generated image is exported as primary while the original remains additional', async () => {
  const original='https://harcour.fr/28938-large_default/1-marine-navy.jpg';
  const generated='https://app.feedplug.com/api/v1/visual-workshop/public/test-result';
  const result=await buildFeedExport({prisma:makePrisma({rules:[],items:[{
    id:'test-sweat',feedId:'feed-1',originId:'TEST-SWEAT',title:'Sweat test',descriptionText:'Sweat marine',
    price:89.98,currency:'EUR',inventory:1,url:'https://example.test/sweat',imageUrl:generated,
    customfields:{additional_image_link:original,_visualOriginalImage:original},
  }]}),feed:{id:'feed-1',accountId:'acc-1'},platform:'gmc',format:'csv',deps:makeDeps()});
  const {parse}=require('csv-parse/sync');
  const rows=parse(result.body,{columns:true,bom:true});
  assert.equal(rows[0].image_link,generated);
  assert.equal(rows[0].additional_image_link,original);
  assert.equal(rows[0].price,'89.98 EUR');
});
