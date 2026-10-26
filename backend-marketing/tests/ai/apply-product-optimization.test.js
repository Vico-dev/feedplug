const { test } = require('node:test');
const assert = require('node:assert/strict');
const { applyProductOptimization } = require('../../lib/apply-product-optimization');
function database(failUpdate = false) {
  let state = { id: 'p', title: 'Original', descriptiontext: 'Description', imageurl: 'https://example.test/original.jpg', customfields: { collection: 'été', optimized: { gmc: { title: 'Ancien Google' } } } };
  let revisions = [];
  return { get state() { return state; }, get revisions() { return revisions; }, async $transaction(callback) {
    let pending = structuredClone(state), audit = [];
    const result = await callback({
      async $queryRawUnsafe(sql) { assert.match(sql, /FOR UPDATE/); return [pending]; },
      async $executeRawUnsafe(sql, ...args) {
        if (sql.includes('INSERT INTO')) audit.push(JSON.parse(args[2]));
        else { if (failUpdate) throw new Error('write failed'); pending = { ...pending, customfields: JSON.parse(args[0]), title: args[1], descriptiontext: args[2], imageurl: args[3] }; }
      },
    });
    state = pending; revisions.push(...audit); return result;
  } };
}
test('one transaction saves catalogue, platform and image without dropping unrelated fields, recording both before/after scopes', async () => {
  const db = database();
  await applyProductOptimization(db, 'p', { platform: 'gmc', content: { title: 'Nouveau', description: 'Nouveau texte', highlights: ['Coton'] }, applyToProduct: true, imageUrl: 'https://example.test/new.jpg' });
  assert.equal(db.state.title, 'Nouveau'); assert.equal(db.state.customfields.optimized.gmc.title, 'Nouveau');
  assert.equal(db.state.customfields.collection, 'été');
  assert.equal(db.state.customfields._visualOriginalImage, 'https://example.test/original.jpg');
  assert.equal(db.revisions[0].customfields.optimized.gmc.title, 'Ancien Google');
  const changes = db.state.customfields._aiHistory[0].changes;
  assert.ok(changes.some(c => c.scope === 'catalogue' && c.before === 'Original' && c.after === 'Nouveau'));
  assert.ok(changes.some(c => c.scope === 'diffusion' && c.before === 'Ancien Google'));
});
test('failed write leaves neither partial optimization nor orphan revision', async () => {
  const db = database(true), original = structuredClone(db.state);
  await assert.rejects(applyProductOptimization(db, 'p', { platform: 'gmc', content: { title: 'Nouveau' }, applyToProduct: true }), /write failed/);
  assert.deepEqual(db.state, original); assert.equal(db.revisions.length, 0);
});
test('destination-only content preserves global catalogue and other platform content', async () => {
  const db = database();
  await applyProductOptimization(db, 'p', { platform: 'gmc', content: { title: 'Italiano' }, destination: { id: 'it', marketCode: 'IT' } });
  assert.equal(db.state.title, 'Original'); assert.equal(db.state.customfields.optimized.gmc.title, 'Ancien Google');
  assert.equal(db.state.customfields.optimizedDestinations.it.title, 'Italiano');
  assert.equal(db.state.customfields._aiHistory[0].destinationId, 'it');
  await assert.rejects(applyProductOptimization(db, 'p', { platform: 'gmc', content: {}, destination: { id: 'it' }, applyToProduct: true }), /globale/);
});
test('successive applications retain distinct before/after entries', async () => {
 const db=database();
 for(const title of ['Version 1','Version 2'])await applyProductOptimization(db,'p',{platform:'gmc',content:{title},applyToProduct:true});
 const history=db.state.customfields._aiHistory;
 assert.equal(history.length,2);assert.notEqual(history[0].id,history[1].id);
 assert.ok(history[1].changes.some(c=>c.scope==='catalogue'&&c.before==='Version 1'&&c.after==='Version 2'));
});
