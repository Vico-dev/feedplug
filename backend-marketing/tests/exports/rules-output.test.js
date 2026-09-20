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
      return { title: item.title || '', description: item.descriptionText || item.descriptiontext || '' };
    },
    normalizeAvailabilityForGMC: () => 'in_stock',
    normalizeConditionForGMC: () => 'new',
  };
}

function makePrisma({ ruleFailure = false } = {}) {
  return {
    async $queryRawUnsafe(sql) {
      if (/FROM "Rule"/.test(sql)) {
        if (ruleFailure) throw new Error('rule database unavailable');
        return [{
          id: 'r1', priority: 10, isactive: true,
          conditionjson: { operator: 'AND', conditions: [{ field: 'brand', operator: 'equals', value: 'Nike' }] },
          actionjson: { type: 'set_value', params: { field: 'title', value: 'Titre final' } },
          feedids: ['feed-1'], channelids: ['gmc'],
        }];
      }
      return [{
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

test('l’export échoue explicitement si les règles ne peuvent pas être préparées', async () => {
  await assert.rejects(
    buildFeedExport({
      prisma: makePrisma({ ruleFailure: true }), feed: { id: 'feed-1', accountId: 'acc-1' },
      platform: 'gmc', format: 'csv', deps: makeDeps(),
    }),
    (error) => error instanceof ExportError && error.status === 503,
  );
});
