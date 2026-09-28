'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerAdminRoutes } = require('../../routes/admin');

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function makeHandler({ existing = [], sendEmail = async () => ({ id: 'email-1' }) } = {}) {
  const writes = [];
  let sentEmail = null;
  const tx = {
    async $executeRawUnsafe(sql, ...params) {
      writes.push({ sql, params });
      return 1;
    },
  };
  const prisma = {
    async $queryRawUnsafe() { return existing; },
    async $transaction(callback) { return callback(tx); },
  };
  const handlers = new Map();
  const app = {
    get() {},
    patch() {},
    post(path, ...callbacks) { handlers.set(path, callbacks.at(-1)); },
  };
  registerAdminRoutes(app, {
    getPrisma: () => prisma,
    getPrismaReady: () => true,
    authenticateToken: (_req, _res, next) => next(),
    requireStaffAccess: (_req, _res, next) => next(),
    cryptoModule: {
      randomUUID: (() => { const ids = ['account-1', 'user-1']; return () => ids.shift(); })(),
      randomBytes: () => Buffer.from('invitation-token'),
    },
    hashAuthActionTokenFn: (token) => `hash:${token}`,
    sendProspectInvitationEmailFn: async (payload) => {
      sentEmail = payload;
      return sendEmail(payload);
    },
  });
  return {
    handler: handlers.get('/api/v1/admin/prospect-invitations'),
    writes,
    sentEmail: () => sentEmail,
  };
}

test('une invitation prospect crée un espace indépendant avec essai puis envoie le mail', async () => {
  const { handler, writes, sentEmail } = makeHandler();
  const res = responseRecorder();
  const before = Date.now();

  await handler({ body: {
    email: ' Client@Example.com ',
    firstName: 'Claire',
    lastName: 'Martin',
    accountName: 'Boutique Claire',
    plan: 'professional',
    trialMonths: 2,
    addonIA: true,
  } }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.account.id, 'account-1');
  assert.equal(res.body.account.email, 'client@example.com');
  assert.equal(res.body.account.plan, 'PROFESSIONAL');
  assert.equal(res.body.account.addonIA, true);
  assert.equal(writes.length, 2);
  assert.match(writes[0].sql, /INSERT INTO "Account"/);
  assert.deepEqual(writes[0].params.slice(0, 4), ['account-1', 'Boutique Claire', 'PROFESSIONAL', 'client@example.com']);
  assert.match(writes[1].sql, /INSERT INTO "User"/);
  assert.match(writes[1].sql, /'OWNER'/);
  assert.match(writes[1].sql, /'INACTIVE'/);
  assert.equal(writes[1].params[5], 'hash:696e7669746174696f6e2d746f6b656e');
  assert.equal(sentEmail().email, 'client@example.com');
  assert.equal(sentEmail().accountName, 'Boutique Claire');
  assert.equal(sentEmail().invitationToken, '696e7669746174696f6e2d746f6b656e');
  const trialEnd = new Date(res.body.account.trialEndsAt).getTime();
  assert.ok(trialEnd > before + 50 * 24 * 60 * 60 * 1000);
  assert.ok(trialEnd < before + 70 * 24 * 60 * 60 * 1000);
});

test('une invitation prospect refuse un email déjà utilisé sans créer de compte', async () => {
  const { handler, writes, sentEmail } = makeHandler({ existing: [{ id: 'existing-user' }] });
  const res = responseRecorder();

  await handler({ body: {
    email: 'client@example.com',
    accountName: 'Boutique Claire',
    plan: 'PROFESSIONAL',
    trialMonths: 2,
  } }, res);

  assert.equal(res.statusCode, 409);
  assert.equal(writes.length, 0);
  assert.equal(sentEmail(), null);
});
