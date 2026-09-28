const test = require('node:test');
const assert = require('node:assert/strict');

const {
  canUseFeature,
  checkChannelLimit,
  checkPlanLimit,
  getAccountPlan,
  getAccountAddonIA,
  getPlanCapabilitiesForApi,
} = require('../../lib/plan-limits');

function createPrismaStub(rowsBySql) {
  return {
    async $queryRawUnsafe(sql) {
      for (const [pattern, result] of rowsBySql) {
        if (sql.includes(pattern)) {
          return typeof result === 'function' ? result(sql) : result;
        }
      }
      throw new Error(`Unexpected SQL in test: ${sql}`);
    },
  };
}

test('getAccountPlan suspends normal access but can expose configured entitlements to staff', async () => {
  const prisma = createPrismaStub([
    ['SELECT plan, billingstatus, paymentgraceuntil FROM "Account"', [
      { plan: 'PROFESSIONAL', billingstatus: 'pending', paymentgraceuntil: '2020-01-01T00:00:00.000Z' },
    ]],
  ]);

  assert.equal(await getAccountPlan(prisma, 'acc_1'), 'STARTER');
  assert.equal(await getAccountPlan(prisma, 'acc_1', { ignoreBillingStatus: true }), 'PROFESSIONAL');
});

test('checkPlanLimit enforces product caps for tier plans', async () => {
  const prisma = createPrismaStub([
    ['SELECT plan, billingstatus, paymentgraceuntil FROM "Account"', [{ plan: 'TIER_1000', billingstatus: 'active', paymentgraceuntil: null }]],
  ]);

  const allowed = await checkPlanLimit(prisma, 'acc_1', 'maxProducts', 999);
  const blocked = await checkPlanLimit(prisma, 'acc_1', 'maxProducts', 1000);

  assert.equal(allowed.allowed, true);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.limit, 1000);
});

test('checkChannelLimit respects account-specific caps', async () => {
  const prisma = createPrismaStub([
    ['SELECT max_channels, billingstatus, paymentgraceuntil FROM "Account"', [{ max_channels: 3, billingstatus: 'active', paymentgraceuntil: null }]],
  ]);

  const result = await checkChannelLimit(prisma, 'acc_1', 3);
  assert.equal(result.allowed, false);
  assert.match(result.message || '', /3 canaux/);
});

test('canUseFeature exposes addon IA and plan capabilities consistently', async () => {
  const prisma = {
    async $queryRawUnsafe(sql) {
      if (sql.includes('SELECT COALESCE(addonia, false) AS addonia')) {
        return [{ addonia: true, billingstatus: 'active', paymentgraceuntil: null }];
      }
      if (sql.includes('SELECT plan, billingstatus, paymentgraceuntil FROM "Account"')) {
        return [{ plan: 'TIER_500', billingstatus: 'active', paymentgraceuntil: null }];
      }
      throw new Error(`Unexpected SQL in test: ${sql}`);
    },
  };

  const addonIA = await canUseFeature(prisma, 'acc_1', 'addonIA');
  const capabilities = getPlanCapabilitiesForApi('TIER_500', true, 4);

  assert.equal(addonIA.allowed, true);
  assert.equal(capabilities.plan, 'TIER_500');
  assert.equal(capabilities.features.addonIA, true);
  assert.equal(capabilities.limits.maxProducts, 500);
  assert.equal(capabilities.limits.maxChannels, 4);
});

function accountPrisma(account) {
  return { async $queryRawUnsafe() { return [account]; } };
}

test('all V2 tiers include scores and secondary sources; paid generation requires the pack', async () => {
  for (const tier of [100, 500, 1000, 2500, 10000, 50000]) {
    for (const addonia of [false, true]) {
      const plan = `TIER_${tier}`;
      const prisma = accountPrisma({ plan, addonia, billingstatus: 'active' });
      const capabilities = getPlanCapabilitiesForApi(plan, addonia, 3);
      for (const feature of ['qualityScore', 'aiEnrichment', 'addonIA']) {
        const expected = feature === 'addonIA' ? addonia : true;
        const result = await canUseFeature(prisma, 'acc', feature);
        assert.equal(result.allowed, expected, `${plan} ${feature}, pack=${addonia}`);
        assert.equal(capabilities.features[feature], expected);
        assert.doesNotMatch(result.message || '', /Professional/);
      }
    }
  }
});

test('a new web trial grants generation and diagnostics only while active', async () => {
  const account = { plan: 'STARTER', addonia: false, billingstatus: null, billing_provider: 'STRIPE' };
  for (const active of [true, false]) {
    const prisma = accountPrisma({ ...account, trialendsat: new Date(Date.now() + (active ? 86400000 : -86400000)) });
    for (const feature of ['addonIA', 'aiEnrichment', 'qualityScore']) {
      assert.equal((await canUseFeature(prisma, 'trial', feature)).allowed, active);
      const apiCapabilities = getPlanCapabilitiesForApi('STARTER', await getAccountAddonIA(prisma, 'trial'));
      assert.equal(apiCapabilities.features[feature], active);
    }
  }
});

test('Shopify trials and payment grace are not mistaken for a web IA trial', async () => {
  for (const overrides of [
    { billing_provider: 'SHOPIFY' },
    { billingstatus: 'pending', paymentgraceuntil: new Date(Date.now() + 86400000) },
    { billingstatus: 'payment_failed', paymentgraceuntil: null },
  ]) {
    const prisma = accountPrisma({ plan: 'STARTER', addonia: false, trialendsat: new Date(Date.now() + 86400000), ...overrides });
    assert.equal((await canUseFeature(prisma, 'trial', 'addonIA')).allowed, false);
  }
});

test('legacy Professional and Enterprise include IA; staff can retain assigned rights on a suspended admin account', async () => {
  for (const plan of ['PROFESSIONAL', 'ENTERPRISE']) {
    const prisma = accountPrisma({ plan, addonia: false, billingstatus: 'active' });
    assert.equal((await canUseFeature(prisma, 'legacy', 'addonIA')).allowed, true);
    assert.equal(getPlanCapabilitiesForApi(plan, false).features.addonIA, true);
    const blocked = accountPrisma({ plan, addonia: true, billingstatus: 'payment_failed', paymentgraceuntil: '2020-01-01' });
    assert.equal((await canUseFeature(blocked, 'legacy', 'addonIA')).allowed, false);
    assert.equal((await canUseFeature(blocked, 'legacy', 'addonIA', { ignoreBillingStatus: true })).allowed, true);
  }
});

test('staff access grants the IA pack even when the account does not subscribe to it', async () => {
  const prisma = accountPrisma({ plan: 'STARTER', addonia: false, billingstatus: 'active' });
  assert.equal(await getAccountAddonIA(prisma, 'admin', { isStaff: true }), true);
  assert.equal((await canUseFeature(prisma, 'admin', 'addonIA', { isStaff: true })).allowed, true);
});
