const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createSupportTracking } = require('../../domains/support/tracking');
function fixture() {
 const calls = []; const logs = [];
 const db = { $executeRawUnsafe: async (...args) => { calls.push(args); } };
 const tracker = createSupportTracking({ getPrisma: () => db, getPrismaReady: () => true, log: { warn: (...args) => logs.push(args), info: (...args) => logs.push(args) } });
 return { calls, logs, db, tracker };
}
test('successful login updates the matching user/account and records method without credentials', async () => {
 const { calls, tracker } = fixture();
 await tracker.login({ id: 'user', accountid: 'account', password: 'SECRET', email: 'private@test' }, 'Google');
 assert.match(calls[0][0], /WHERE id = \$1 AND accountid = \$2/);
 assert.deepEqual(calls[0].slice(1), ['user', 'account']);
 assert.equal(calls[1][4], 'login');
 assert.equal(JSON.stringify(calls).includes('SECRET'), false);
 assert.equal(JSON.stringify(calls).includes('private@test'), false);
});
test('tracking failure cannot block sign-in', async () => {
 const { db, tracker, logs } = fixture(); db.$executeRawUnsafe = async () => { throw new Error('db down'); };
 await assert.doesNotReject(() => tracker.login({ id: 'user', accountid: 'account' }, 'Google'));
 assert.equal(logs.length, 1);
});
test('failed request stores only trusted route template and request reference', async () => {
 const { calls, tracker, logs } = fixture();
 const res = new EventEmitter(); res.statusCode = 500; res.setHeader = () => {};
 tracker.middleware({ accountId: 'a', user: { id: 'u' }, route: { path: '/api/v1/ingestion/items/:id' }, originalUrl: '/secret?token=SECRET', body: { password: 'SECRET' } }, res, () => {});
 res.emit('finish'); await new Promise(resolve => setImmediate(resolve));
 assert.equal(calls.length, 1); assert.equal(calls[0][6], '/api/v1/ingestion/items/:id');
 assert.equal(JSON.stringify({ calls, logs }).includes('SECRET'), false);
});
test('activity upsert throttles writes in the database across instances', async () => {
 const { calls, tracker } = fixture(); await tracker.activity('a');
 assert.match(calls[0][0], /INTERVAL '5 minutes'/); assert.equal(calls[0][1], 'a');
});
