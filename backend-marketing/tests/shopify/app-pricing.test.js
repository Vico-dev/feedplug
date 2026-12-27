const test = require('node:test');
const assert = require('node:assert/strict');
const { syncSubscription } = require('../../domains/shopify/app-pricing');
const { registerShopifyBillingRoutes } = require('../../routes/shopify-billing');
const shopifyManagedPricing = require('../../domains/shopify/managed-pricing');
const { canUseFeature } = require('../../lib/plan-limits');

const shop = 'test-shop.myshopify.com';
const shopId = 'gid://shopify/Shop/123';
const appId = 'gid://shopify/App/456';
const subscriptionId = 'gid://shopify/AppSubscription/789';
const env = {
  SHOPIFY_PARTNER_ID: '42',
  SHOPIFY_PARTNER_APP_ID: appId,
  SHOPIFY_PARTNER_API_TOKEN: 'partner-fixture',
};
const starter = {
  app: { id: appId },
  shop: { id: shopId, myshopifyDomain: shop },
  legacySubscriptionId: subscriptionId,
  billingPeriod: 'EVERY_30_DAYS',
  cancelAtEndOfCycle: false,
  trialEndsAt: '2026-12-16T08:50:00Z',
  currentBillingCycle: null,
  items: [{ handle: 'starter', price: { active: false, amount: '0.0', currency: 'USD' } }],
  pendingUpdate: { items: [{ handle: 'premium' }] },
};

function fixture({ partnerBody = { data: { activeSubscription: starter } }, conflict = false } = {}) {
  const requests = [];
  const mutations = [];
  const target = { accountid: 'shopify-owner', credentialid: 'credential', shop };
  const db = {
    async $queryRawUnsafe(sql, ...params) {
      if (sql.includes('pg_advisory_xact_lock')) {
        assert.deepEqual(params, ['shopify-provision:SHOPIFY:' + shop]);
        return [];
      }
      assert.match(sql, /a\.billing_provider = 'SHOPIFY'/);
      assert.match(sql, /c\.accountid = a\.id/);
      assert.deepEqual(params, [target.accountid, shop]);
      return [target];
    },
    async $transaction(fn) { return fn(db); },
    async $executeRawUnsafe(sql, ...args) {
      mutations.push({ sql, args });
      return conflict && sql.includes('INSERT INTO shopify_subscriptions') ? 0 : 1;
    },
  };
  const fetchImpl = async (url, init) => {
    requests.push({ url, headers: init.headers, ...JSON.parse(init.body) });
    if (url.startsWith('https://partners.shopify.com/')) return Response.json(partnerBody);
    return Response.json({ data: { shop: { id: shopId } } });
  };
  return {
    requests, mutations,
    sync: () => syncSubscription({
      prisma: db, accountId: target.accountid, shop, env, fetchImpl,
      resolveCredential: async connection => {
        assert.equal(connection, target);
        return { shop, accessToken: 'shop-fixture' };
      },
    }),
  };
}

test('récupère un Starter à zéro déjà souscrit sans ligne PENDING', async () => {
  const { sync, requests, mutations } = fixture();
  const subscription = await sync();
  assert.equal(subscription.plan_key, 'STARTER');
  assert.equal(subscription.status, 'ACTIVE');
  assert.equal(subscription.price_amount, 0);
  assert.equal(subscription.test_mode, true);
  assert.equal(subscription.shopify_subscription_id, subscriptionId);
  assert.equal(subscription.trial_ends_at, starter.trialEndsAt);
  assert.equal(subscription.cancel_at_end_of_cycle, false);
  assert.equal(requests[0].headers['X-Shopify-Access-Token'], 'shop-fixture');
  assert.equal(requests[1].url, 'https://partners.shopify.com/42/api/2026-10/graphql.json');
  assert.equal(requests[1].headers['X-Shopify-Access-Token'], 'partner-fixture');
  assert.deepEqual(requests[1].variables, { appId, shopId });
  assert.match(mutations[0].sql, /ON CONFLICT \(shopify_subscription_id\)/);
  assert.deepEqual(mutations[0].args.slice(1, 8), ['shopify-owner', shop, subscriptionId, 'STARTER', 0, 'USD', 'EVERY_30_DAYS']);
  assert.deepEqual(mutations[2].args, ['shopify-owner', 'STARTER', false]);
});

test('un contrat Shopify confirmé absent retire les anciens droits du compte Shopify', async () => {
  const { sync, mutations } = fixture({ partnerBody: { data: { activeSubscription: null } } });
  assert.equal(await sync(), null);
  assert.equal(mutations.length, 2);
  assert.match(mutations[0].sql, /status = 'CANCELLED'/);
  assert.deepEqual(mutations[0].args, ['shopify-owner', shop, null]);
  assert.match(mutations[1].sql, /billing_provider = 'SHOPIFY'/);
  assert.match(mutations[1].sql, /NOT EXISTS/);
});

test('des lignes de forfait ambiguës ou sans prix fixe ne modifient pas les droits', async () => {
  for (const items of [
    [...starter.items, { ...starter.items[0], handle: 'pro' }],
    [{ handle: 'starter', price: { currency: 'USD' } }],
  ]) {
    const { sync, mutations } = fixture({ partnerBody: { data: { activeSubscription: { ...starter, items } } } });
    await assert.rejects(sync, /Forfait Shopify App Pricing inconnu ou incomplet/);
    assert.deepEqual(mutations, []);
  }
});

test('une erreur Shopify ou une réponse pour une autre boutique laisse les droits inchangés', async () => {
  const badResponses = [
    { errors: [{ message: 'denied' }] },
    { data: { activeSubscription: { ...starter, shop: { id: 'gid://shopify/Shop/999', myshopifyDomain: shop } } } },
  ];
  for (const partnerBody of badResponses) {
    const { sync, mutations } = fixture({ partnerBody });
    await assert.rejects(sync);
    assert.deepEqual(mutations, []);
  }
});

test('un identifiant lié à un autre compte bloque toute activation', async () => {
  const { sync, mutations } = fixture({ conflict: true });
  await assert.rejects(sync, /autre compte/);
  assert.equal(mutations.length, 1);
  assert.match(mutations[0].sql, /shopify_subscriptions.accountid = EXCLUDED.accountid/);
});

async function getCurrentBilling(sync) {
  const handlers = new Map();
  registerShopifyBillingRoutes({
    get(path, ...chain) { handlers.set(path, chain.at(-1)); },
    post() {},
  }, {
    getPrisma: () => ({}), getPrismaReady: () => true,
    syncShopifyPricing: async args => {
      assert.equal(args.accountId, 'shopify-owner');
      assert.equal(args.shop, shop);
      return sync();
    },
    shopifyBilling: { findActiveSubscriptionForAccount() { assert.fail('Le cache local est vide'); } },
  });
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await handlers.get('/api/v1/billing/shopify/current')({ user: { accountId: 'shopify-owner', shopifyShop: shop } }, response);
  return response;
}

test('Facturation utilise le statut courant confirmé au retour dans FeedPlug', async () => {
  const { sync } = fixture();
  const response = await getCurrentBilling(sync);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.active, true);
  assert.equal(response.body.planKey, 'STARTER');
  assert.equal(response.body.priceAmount, 0);
  assert.equal(response.body.cancelAtEndOfCycle, false);
  assert.equal(response.body.cancellationEndsAt, null);
});

test('une annulation programmée garde le plan actif et expose la fin du cycle ou de l’essai', async () => {
  const paidEnd = '2027-01-16T08:50:00Z';
  for (const [trialEndsAt, currentBillingCycle, expectedEnd] of [
    [starter.trialEndsAt, null, starter.trialEndsAt],
    [null, { endTime: paidEnd }, paidEnd],
    [null, null, null],
  ]) {
    const activeSubscription = { ...starter, cancelAtEndOfCycle: true, trialEndsAt, currentBillingCycle };
    const { sync, requests, mutations } = fixture({ partnerBody: { data: { activeSubscription } } });
    const response = await getCurrentBilling(sync);
    assert.match(requests[1].query, /\bcancelAtEndOfCycle\b/);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.active, true);
    assert.equal(response.body.status, 'ACTIVE');
    assert.equal(response.body.cancelAtEndOfCycle, true);
    assert.equal(response.body.cancellationEndsAt, expectedEnd);
    assert.deepEqual(mutations[2].args, ['shopify-owner', 'STARTER', false]);
  }
});

test('Facturation retire l’annulation affichée après réactivation et masque le plan après échéance', async () => {
  const withoutCancellation = fixture({ partnerBody: { data: { activeSubscription: starter } } });
  const afterEnd = fixture({ partnerBody: { data: { activeSubscription: null } } });
  assert.equal((await getCurrentBilling(withoutCancellation.sync)).body.cancelAtEndOfCycle, false);
  assert.deepEqual((await getCurrentBilling(afterEnd.sync)).body, { active: false });
});

test('Starter → Premium → Starter active et retire le droit IA avec le contrat Shopify', async () => {
  for (const [handle, expected] of [['starter', false], ['premium', true], ['starter', false]]) {
    const activeSubscription = {
      ...starter,
      pendingUpdate: null,
      trialEndsAt: handle === 'starter' ? starter.trialEndsAt : null,
      items: [{ ...starter.items[0], handle }],
    };
    const { sync, mutations } = fixture({ partnerBody: { data: { activeSubscription } } });
    const response = await getCurrentBilling(sync);
    const [accountId, plan, addonia] = mutations[2].args;
    assert.equal(response.body.planKey, handle.toUpperCase());
    assert.equal(plan, response.body.planKey);
    const accountDb = { $queryRawUnsafe: async () => [{ plan, addonia, billing_provider: 'SHOPIFY', billingstatus: 'active' }] };
    assert.equal((await canUseFeature(accountDb, accountId, 'addonIA')).allowed, expected);
  }
});

test('la sélection Shopify est accessible sans créer une souscription en attente', async () => {
  let handler;
  registerShopifyBillingRoutes({
    get() {},
    post(path, ...chain) {
      if (path === '/api/v1/billing/shopify/subscribe') handler = chain.at(-1);
    },
  }, {
    getPrisma: () => ({}), getPrismaReady: () => true,
    findShopifyCredentialForAccount: async (accountId, requestedShop) => {
      assert.equal(accountId, 'shopify-owner');
      assert.equal(requestedShop, shop);
      return { shop };
    },
    isShopifyAppPricingConfigured: () => true,
    shopifyBilling: { upsertShopifySubscription() { assert.fail('Shopify décide du changement de forfait'); } },
    shopifyManagedPricing,
  });
  for (const [body, expected] of [
    [{}, { plan: null, priceAmount: null, currency: null }],
    [{ plan: 'premium' }, { plan: 'premium', priceAmount: 499, currency: 'USD' }],
  ]) {
    const response = { json(data) { this.body = data; } };
    await handler({ user: { accountId: 'shopify-owner', shopifyShop: shop }, body }, response);
    const { confirmationUrl, ...plan } = response.body;
    assert.equal(confirmationUrl, `https://admin.shopify.com/store/test-shop/charges/${shopifyManagedPricing.SHOPIFY_APP_HANDLE}/pricing_plans`);
    assert.deepEqual(plan, expected);
  }
  assert.equal(shopifyManagedPricing.getPlan('premium').trialDays, 0);
});
