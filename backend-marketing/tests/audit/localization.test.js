const assert = require('node:assert/strict');
const { setImmediate: drainTasks } = require('node:timers/promises');
const test = require('node:test');
const nodemailer = require('nodemailer');
const { registerMarketingRoutes } = require('../../routes/marketing');

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('audit confirmation preserves the requested language in storage, response and email', async (context) => {
  const env = {
    RESEND_API_KEY: '',
    MARKETING_URL: 'https://pro.feedplug.com',
    SMTP_HOST: 'mail.example.test',
    SMTP_USER: 'fixture',
    SMTP_PASS: 'fake',
  };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  context.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const inbox = [];
  context.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async (message) => { inbox.push(message); return { messageId: 'fixture' }; },
  }));
  const inserts = [];
  const routes = new Map();
  const app = {
    post(path, ...handlers) { routes.set(path, handlers.at(-1)); },
    get() {},
    put() {},
  };
  registerMarketingRoutes(app, {
    getPrisma: () => ({ $executeRawUnsafe: async (...entry) => inserts.push(entry) }),
    getPrismaReady: () => true,
    buildLeadTrimmedInput: ({ firstName, company }) => ({ firstName, company }),
    getClientIp: () => '192.0.2.10',
    normalizeTargetChannels: (channels) => channels,
    stringifyEncryptedJson: JSON.stringify,
    validateMarketingSubmission: async () => ({ ok: true }),
    upsertMarketingLeadForAudit: async () => ({ id: 'fixture-lead' }),
    registerLeadInResend: async () => null,
  });
  const submit = routes.get('/api/v1/marketing/audits');
  for (const [locale, prefix, subject, action] of [
    ['en', '/en', /Your FeedPlug audit request is confirmed/, /Open my audit space/],
    ['fr', '', /Votre demande d’audit FeedPlug est confirmée/, /Ouvrir mon espace audit/],
  ]) {
    const email = `audit-${locale}@example.test`;
    const res = response();
    await submit({
      body: { email, locale, firstName: 'Alex', company: 'Fixture Shop', cmsUsed: 'Shopify',
        shopUrl: 'https://shop.example.test', connectorType: 'SHOPIFY', targetChannels: ['google_shopping', 'chatgpt'] },
      headers: {},
    }, res);

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.audit.locale, locale);
    assert.equal(inserts.at(-1)[6], locale);
    const shareUrl = `https://pro.feedplug.com${prefix}/audit-flux/${res.body.audit.shareToken}`;
    assert.equal(res.body.audit.shareUrl, shareUrl);
    await drainTasks();
    const message = inbox.find(item => item.to === email);
    assert.match(message.subject, subject);
    assert.match(message.html, action);
    assert.ok(message.html.includes(`<html lang="${locale}">`));
    assert.ok(message.html.includes(`href="${shareUrl}"`));
    assert.ok(message.html.includes(locale === 'en' ? 'ChatGPT / AI' : 'ChatGPT / IA'));
  }
  const invalid = response();
  await submit({ body: { locale: 'en', email: 'invalid' } }, invalid);
  assert.equal(invalid.statusCode, 400);
  assert.equal(invalid.body.code, 'AUDIT_EMAIL_INVALID');
  assert.equal(inserts.length, 2);
});
