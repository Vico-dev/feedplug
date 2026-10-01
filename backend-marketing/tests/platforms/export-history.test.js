const test = require('node:test');
const assert = require('node:assert/strict');
const {registerPlatformsRoutes} = require('../../routes/platforms');
function handler(prisma) {
  let route;
  const app = new Proxy({}, {get:()=>(path,...handlers)=>{if(path==='/api/v1/platforms/export-logs') route=handlers.at(-1);}});
  registerPlatformsRoutes(app, {getPrisma:()=>prisma, getPrismaReady:()=>true});
  return route;
}
test('extended history scopes every selection to the authenticated account', async()=>{
  let query,params,body;
  const records=[{id:'old-failure',feedid:'feed-a'}];
  const route=handler({$queryRawUnsafe:async(sql,...args)=>{query=sql;params=args;return records;}});
  await route({accountId:'account-a',query:{includeFeedHistory:'true'}},{json:value=>{body=value;}});
  assert.deepEqual(params,['account-a']);
  assert.match(query,/SELECT \* FROM "ExportLog" WHERE accountid = \$1::text/);
  assert.match(query,/DISTINCT ON \(feedid, platform\)/);
  assert.match(query,/failed > 0 OR LOWER\(status\)/);
  assert.match(query,/FROM account_logs/g);
  assert.deepEqual(body,records);
});
test('default history retains the existing twenty-entry response', async()=>{
  let query;
  await handler({$queryRawUnsafe:async(sql)=>{query=sql;return [];}})({accountId:'a',query:{}},{json:()=>{}});
  assert.match(query,/LIMIT 20/);
  assert.doesNotMatch(query,/WITH account_logs/);
});
