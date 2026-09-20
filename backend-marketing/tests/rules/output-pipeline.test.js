'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { prepareItemsForOutput, RuleOutputPipelineError } = require('../../rules/output-pipeline');

function makePrisma(rules, tests = [], assignments = []) {
  return {
    async $queryRawUnsafe(sql) {
      assert.match(sql, /ORDER BY priority ASC, createdat ASC, id ASC/);
      return rules;
    },
    aBTest: {
      async findMany() { return tests; },
    },
    aBTestAssignment: {
      async findMany({ where }) { return assignments.filter((assignment) => assignment.testId === where.testId); },
    },
  };
}

test('le pipeline partagé applique l’ordre, la portée et les exclusions sans muter la source', async () => {
  const rules = [
    {
      id: 'r-prefix', priority: 10, isactive: true,
      conditionjson: { operator: 'AND', conditions: [{ field: 'brand', operator: 'equals', value: 'Nike' }] },
      actionjson: { type: 'concat', params: { field: 'title', fields: ['brand', 'title'], separator: ' ' } },
      feedids: ['feed-1'], channelids: ['gmc'],
    },
    {
      id: 'r-exclude', priority: 20, isactive: true,
      conditionjson: { operator: 'AND', conditions: [{ field: 'inventory', operator: 'equals', value: 0 }] },
      actionjson: { type: 'exclude', params: {} },
      feedids: ['feed-1'], channelids: ['gmc'],
    },
  ];
  const source = [
    { id: 'p1', feedId: 'feed-1', brand: 'Nike', title: 'Air', inventory: 4, customfields: {} },
    { id: 'p2', feedId: 'feed-1', brand: 'Nike', title: 'Stock zéro', inventory: 0, customfields: {} },
  ];

  const result = await prepareItemsForOutput({
    prisma: makePrisma(rules), accountId: 'acc-1', feedId: 'feed-1', channelId: 'gmc', items: source,
  });

  assert.deepEqual(result.items.map((item) => [item.id, item.title]), [['p1', 'Nike Air']]);
  assert.equal(source[0].title, 'Air');
  assert.deepEqual(result.summary, {
    activeRules: 2,
    activeRuleIds: ['r-prefix', 'r-exclude'],
    transformations: 2,
    excluded: 1,
    aiQueued: 0,
    inputProducts: 2,
    outputProducts: 1,
  });
});

test('le pipeline partagé respecte une affectation A/B de règle', async () => {
  const rules = [{
    id: 'r1', priority: 10, isactive: true,
    conditionjson: { operator: 'AND', conditions: [{ field: 'brand', operator: 'equals', value: 'Nike' }] },
    actionjson: { type: 'set_value', params: { field: 'title', value: 'Variant' } },
    feedids: [], channelids: ['gmc'],
  }];
  const tests = [{ id: 'test-1', ruleId: 'r1' }];
  const assignments = [
    { testId: 'test-1', itemId: 'p1', arm: 'CONTROL' },
    { testId: 'test-1', itemId: 'p2', arm: 'VARIANT' },
  ];
  const result = await prepareItemsForOutput({
    prisma: makePrisma(rules, tests, assignments),
    accountId: 'acc-1', feedId: 'feed-1', channelId: 'gmc',
    items: [
      { id: 'p1', brand: 'Nike', title: 'Original 1', customfields: {} },
      { id: 'p2', brand: 'Nike', title: 'Original 2', customfields: {} },
    ],
  });
  assert.deepEqual(result.items.map((item) => item.title), ['Original 1', 'Variant']);
  assert.equal(result.summary.transformations, 1);
});

test('une règle illisible interrompt la sortie au lieu de diffuser le brut', async () => {
  const prisma = makePrisma([{
    id: 'broken', priority: 10, isactive: true,
    conditionjson: '{invalid', actionjson: {}, feedids: [], channelids: [],
  }]);
  await assert.rejects(
    prepareItemsForOutput({
      prisma, accountId: 'acc-1', feedId: 'feed-1', channelId: 'gmc',
      items: [{ id: 'p1', title: 'Ne doit pas sortir', customfields: {} }],
    }),
    (error) => error instanceof RuleOutputPipelineError && error.code === 'RULE_OUTPUT_PIPELINE_FAILED',
  );
});
