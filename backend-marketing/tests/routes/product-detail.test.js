'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerIngestionRoutes } = require('../../routes/ingestion');

for (const price of [27, 0, null]) {
  test(`product detail preserves canonical price ${price} and identity ahead of raw import fields`, async () => {
    const handlers = new Map();
    const app = Object.fromEntries(['get', 'post', 'put', 'patch', 'delete'].map(method => [method, (path, ...callbacks) => handlers.set(`${method} ${path}`, callbacks.at(-1))]));
    const id = '12345678-1234-1234-1234-123456789012';
    const item = { id, price, title: 'Titre courant', feed: { id: 'feed' }, customfields: { id: 'external-id', price: '27.00 EUR', title: 'Ancien titre', color: 'Bleu', _channelOverrides: { google: false } } };
    registerIngestionRoutes(app, {
      getPrisma: () => ({ $queryRawUnsafe: async () => [item] }),
      getPrismaReady: () => true,
      verifyItemAccess: async () => true,
    });
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await handlers.get('get /api/v1/ingestion/items/:id')({ params: { id }, accountId: 'account' }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.price, price);
    assert.equal(res.body.id, id);
    assert.equal(res.body.title, 'Titre courant');
    assert.equal(res.body.color, 'Bleu');
    assert.equal(res.body.customfields.price, '27.00 EUR');
    assert.equal(res.body._channelOverrides.google, false);
  });
}
