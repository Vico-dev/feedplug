const test = require('node:test');
const assert = require('node:assert/strict');
const { registerSupportRoutes } = require('../../routes/support');
function fixture() {
 const routes = new Map(); const calls = []; const writes = [];
 const db = { $queryRawUnsafe: async (sql, ...args) => {
   calls.push([sql, ...args]);
   if (sql.startsWith('SELECT id, name')) return [{ id: args[0], name: 'Client' }];
   if (sql.includes('FROM events')) return [];
   return [];
 }, $executeRawUnsafe: async (...args) => writes.push(args) };
 const auth = (req, res, next) => req.user ? next() : res.status(401).json({});
 const staff = (req, res, next) => req.user?.isStaff ? next() : res.status(403).json({});
 const recorded = [];
 registerSupportRoutes(Object.fromEntries(['get', 'post', 'patch'].map(method => [method, (path, ...handlers) => routes.set(`${method} ${path}`, handlers)])), { getPrisma: () => db, getPrismaReady: () => true, authenticateToken: auth, requireStaffAccess: staff, supportTracking: { activity: async () => true, record: async data => { recorded.push(data); return true; } } });
 const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(data) { this.body = data; return this; }, end() { return this; } };
 async function admin(method, req) {
   const path = method === 'get' ? 'activity' : 'incidents';
   const handlers = routes.get(`${method} /api/v1/admin/accounts/:accountId/${path}`);
   let index = 0;
   await handlers[index](req, res, async function next() { index++; if (handlers[index]) return handlers[index](req, res, next); });
 }
 return { routes, db, res, calls, writes, admin, recorded };
}
for (const user of [null, { id: 'customer', role: 'OWNER', isStaff: false }]) test('non-staff cannot read or resolve account incidents', async () => {
 for (const method of ['get', 'patch']) {
  const f = fixture(); await f.admin(method, { user, params: { accountId: 'other' }, query: {}, body: {} });
  assert.equal(f.res.statusCode, user ? 403 : 401); assert.equal(f.calls.length, 0); assert.equal(f.writes.length, 0);
 }
});
test('staff timeline is bounded and all sources are scoped to the requested account', async () => {
 const f = fixture(); await f.admin('get', { user: { id: 'admin', isStaff: true }, params: { accountId: 'target' }, query: { page: '-1', filter: 'injected' } });
 assert.equal(f.res.statusCode, 200);
 for (const query of f.calls) assert.equal(query[1], 'target');
 const timeline = f.calls.find(c => c[0].includes('FROM events'));
 assert.deepEqual(timeline.slice(2), ['all', 0]);
 assert.match(timeline[0], /f.accountid = \$1/); assert.match(timeline[0], /LIMIT 51/);
 assert.equal(f.res.body.hasMore, false);
});
test('cannot resolve an event belonging to a different account', async () => {
 const f = fixture(); await f.admin('patch', { user: { id: 'admin', isStaff: true }, params: { accountId: 'target' }, body: { eventKey: 'event:foreign', status: 'resolved' } });
 assert.equal(f.res.statusCode, 404); assert.equal(f.writes.length, 0);
});
test('resolution records the staff actor and remains scoped to the account', async () => {
 const f = fixture(); f.db.$queryRawUnsafe = async () => [{ key: 'event:mine' }];
 await f.admin('patch', { user: { id: 'admin', isStaff: true }, params: { accountId: 'target' }, body: { eventKey: 'event:mine', status: 'resolved' } });
 assert.equal(f.res.statusCode, 200); assert.deepEqual(f.writes[0].slice(1), ['target', 'event:mine', 'resolved', 'admin']);
});
test('client incident cannot spoof another account or send an arbitrary message', async () => {
 const f = fixture();
 await f.routes.get('post /api/v1/accounts/client-incident').at(-1)({ accountId: 'own', user: { id: 'u' }, body: { kind: 'error', accountId: 'foreign', section: '/secret?token=SECRET', message: 'SECRET' } }, f.res);
 assert.equal(f.recorded[0].accountId, 'own'); assert.equal(f.recorded[0].route, 'application');
 assert.equal(JSON.stringify(f.recorded).includes('SECRET'), false);
});
for (const suffix of ['import-attempts', 'import-attempts/:id/file']) {
 for (const user of [null, { id: 'customer', isStaff: false }]) test(`${suffix} denies non-staff`, async () => {
  const f = fixture(); const handlers = f.routes.get(`get /api/v1/admin/accounts/:accountId/${suffix}`);
  let index = 0;
  await handlers[0]({ user, params: { accountId: 'target', id: 'file' } }, f.res, async function next() { index++; if(handlers[index]) return handlers[index]({user}, f.res, next); });
  assert.equal(f.res.statusCode, user ? 403 : 401); assert.equal(f.calls.length, 0);
 });
}
test('import history and subsequent analysis are scoped without resolving incidents', async () => {
 const f = fixture();
 await f.routes.get('get /api/v1/admin/accounts/:accountId/import-attempts').at(-1)({params:{accountId:'target'}}, f.res);
 assert.equal(f.calls[0][1], 'target'); assert.match(f.calls[0][0], /b.accountid=a.accountid/);
 assert.match(f.calls[0][0], /LIMIT 50/); assert.equal(f.writes.length,0);
});
