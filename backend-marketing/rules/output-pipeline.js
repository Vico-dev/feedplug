'use strict';

const { applyRules, getActiveRules } = require('./engine');

class RuleOutputPipelineError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'RuleOutputPipelineError';
    this.code = 'RULE_OUTPUT_PIPELINE_FAILED';
    this.cause = cause;
  }
}

function cloneItemForRules(item, feedId) {
  let customfields = item?.customfields ?? item?.customFields ?? {};
  if (typeof customfields === 'string') {
    customfields = JSON.parse(customfields || '{}');
  }
  if (!customfields || typeof customfields !== 'object' || Array.isArray(customfields)) {
    customfields = {};
  }
  customfields = JSON.parse(JSON.stringify(customfields));
  return {
    ...item,
    feedid: item?.feedid || item?.feedId || feedId,
    feedId: item?.feedId || item?.feedid || feedId,
    customfields,
    customFields: customfields,
  };
}

async function loadRuleAbAssignments(prisma, accountId, ruleIds, itemIds) {
  if (ruleIds.length === 0 || itemIds.length === 0) return null;
  if (!prisma?.aBTest?.findMany || !prisma?.aBTestAssignment?.findMany) {
    throw new Error('Le stockage des tests A/B de règles est indisponible.');
  }

  const runningTests = await prisma.aBTest.findMany({
    where: { accountId, status: 'RUNNING', ruleId: { in: ruleIds } },
  });
  if (runningTests.length === 0) return null;

  const assignmentsByRule = new Map();
  for (const test of runningTests) {
    const assignments = await prisma.aBTestAssignment.findMany({
      where: { testId: test.id, itemId: { in: itemIds } },
    });
    assignmentsByRule.set(test.ruleId, new Map(assignments.map((assignment) => [assignment.itemId, assignment.arm])));
  }
  return assignmentsByRule;
}

/**
 * Prépare un catalogue de sortie avec l'unique pipeline de règles utilisé par
 * les exports téléchargeables et les push directs. Toute erreur interrompt la
 * sortie : un catalogue ne doit jamais être diffusé silencieusement sans ses
 * règles.
 */
async function prepareItemsForOutput({
  prisma,
  accountId,
  feedId,
  channelId,
  destinationId = null,
  items = [],
  now = new Date(),
}) {
  try {
    const storedRules = await prisma.$queryRawUnsafe(`
      SELECT id, name, conditionjson AS "conditionJson", actionjson AS "actionJson",
             feedids AS "feedIds", channelids AS "channelIds", priority,
             isactive AS "isActive", startdate AS "startDate", enddate AS "endDate"
      FROM "Rule"
      WHERE accountid = $1::text AND isactive = true
      ORDER BY priority ASC, createdat ASC, id ASC
    `, accountId);
    const activeRules = getActiveRules(storedRules, { now });
    const preparedItems = items.map((item) => cloneItemForRules(item, feedId));
    const activeRuleIds = activeRules.map((rule) => rule.id).filter(Boolean);
    const itemIds = preparedItems.map((item) => item.id).filter(Boolean);
    const ruleAbAssignments = await loadRuleAbAssignments(prisma, accountId, activeRuleIds, itemIds);
    const result = applyRules(preparedItems, activeRules, feedId, channelId, {
      ruleAbAssignments,
      destinationId,
      now,
    });

    return {
      items: preparedItems.filter((item) => !item._excluded),
      summary: {
        activeRules: activeRules.length,
        activeRuleIds,
        transformations: result.applied,
        excluded: result.excluded,
        aiQueued: result.aiQueued,
        inputProducts: preparedItems.length,
        outputProducts: preparedItems.length - result.excluded,
      },
    };
  } catch (error) {
    throw new RuleOutputPipelineError(
      'Impossible de préparer le flux avec les règles actives. La diffusion a été interrompue et aucun produit n\'a été envoyé.',
      error,
    );
  }
}

module.exports = {
  RuleOutputPipelineError,
  cloneItemForRules,
  prepareItemsForOutput,
};
