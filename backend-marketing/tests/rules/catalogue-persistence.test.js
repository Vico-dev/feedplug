const test = require('node:test');
const assert = require('node:assert/strict');
const { registerRulesRoutes } = require('../../rules/routes');
const { FEED_ITEM_COLUMNS } = require('../../rules/engine');
const { PrismaClient } = require('@prisma/client');

test('règles : persistance catalogue et historique sur plus de 2000 produits, isolation compte', {skip: !process.env.RULES_TEST_DATABASE_URL}, async () => {
 const schema = `rules_test_${Date.now()}`;
 const url = new URL(process.env.RULES_TEST_DATABASE_URL); url.searchParams.set('schema',schema);
 const db = new PrismaClient({datasources:{db:{url:url.toString()}}});
 try {
  await db.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  await db.$executeRawUnsafe('CREATE TABLE "Feed" (id text PRIMARY KEY, accountid text)');
  await db.$executeRawUnsafe(`CREATE TABLE "FeedItem" (id text PRIMARY KEY, feedid text, sourceactive boolean DEFAULT true,
   ${FEED_ITEM_COLUMNS.map(c=>`"${c}" ${c==='price'?'numeric':c==='inventory'?'integer':'text'}`).join(',')}, customfields jsonb, updatedat timestamptz)`);
  await db.$executeRawUnsafe('CREATE TABLE "Rule" (id text, name text, accountid text, conditionjson jsonb, actionjson jsonb, feedids text[], channelids text[], priority int, isactive boolean, startdate timestamptz, enddate timestamptz)');
  await db.$executeRawUnsafe('CREATE TABLE "FeedItemRevision" (id text, feeditemid text, snapshotjson jsonb, source text, operationid text, createdat timestamptz)');
  await db.$executeRawUnsafe(`INSERT INTO "Feed" VALUES ('f','owner'),('other','foreign')`);
  await db.$executeRawUnsafe(`INSERT INTO "FeedItem"(id,feedid,title,price,inventory,descriptiontext,customfields)
   SELECT 'i'||lpad(n::text,5,'0'),'f','Original',12.5,4,'Description conservée','{"date":"2026-10-20"}'::jsonb FROM generate_series(1,2101) n`);
  await db.$executeRawUnsafe(`INSERT INTO "FeedItem"(id,feedid,title,customfields) VALUES ('foreign','other','Intact','{}')`);
  const condition={operator:'AND',conditions:[{field:'customfields.date',operator:'date_before',value:'2026-10-23'}]};
  const action={type:'set_value',params:{field:'customfields.score',value:'42',valueType:'number'}};
  await db.$executeRawUnsafe(`INSERT INTO "Rule" VALUES ('r','Score','owner',$1::jsonb,$2::jsonb,'{}','{}',0,true,null,null)`,JSON.stringify(condition),JSON.stringify(action));
  let handler;
  const app={patch(){},get(){},put(){},delete(){},post(path,fn){if(path==='/api/v1/rules/apply')handler=fn;}};
  registerRulesRoutes(app,db,()=>true);
  let cursor=null,total=0,calls=0;
  do {
   let response,status=200;
   const res={status(code){status=code;return this;},json(body){response=body;}};
   await handler({accountId:'owner',body:{batchMode:true,cursor}},res);
   assert.equal(status,200,JSON.stringify(response));
   total+=response.itemsProcessed;cursor=response.nextCursor;calls++;
   assert.ok(calls<10,'pagination doit terminer');
  }while(cursor);
  assert.equal(total,2101);assert.equal(calls,5);
  const rows=await db.$queryRawUnsafe(`SELECT * FROM "FeedItem" WHERE id='i02101'`);
  assert.equal(rows[0].customfields.score,42);
  assert.equal(rows[0].customfields._ruleHistory[0].ruleName,'Score');
  assert.equal(Number(rows[0].price),12.5);assert.equal(rows[0].inventory,4);
  const rev=await db.$queryRawUnsafe(`SELECT snapshotjson FROM "FeedItemRevision" WHERE feeditemid='i02101'`);
  assert.equal(rev[0].snapshotjson.descriptionText,'Description conservée');
  const foreign=await db.$queryRawUnsafe(`SELECT * FROM "FeedItem" WHERE id='foreign'`);
  assert.equal(foreign[0].title,'Intact');assert.deepEqual(foreign[0].customfields,{});
 }finally{await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await db.$disconnect();}
});
