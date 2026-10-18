// Explicit opt-in, isolated local database only. Never points at DATABASE_URL.
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const {PrismaClient}=require('@prisma/client');
const W=require('../../domains/visuals/workshop');
const {registerVisualWorkshopRoutes}=require('../../routes/visual-workshop');
const enabled=process.env.VISUAL_TEST_DATABASE_URL;
test('visual workshop: tenant isolation, quota reservations, generation, conflict and idempotent application', {skip:!enabled},async()=>{
 assert.match(enabled,/^postgresql:\/\/visual_test@127\.0\.0\.1:15440\/postgres/,'This test requires the disposable local database');
 const db=new PrismaClient({datasources:{db:{url:enabled}}});
 try{
 for(const sql of [
  `CREATE TABLE "Account"(id text PRIMARY KEY,plan text,billingstatus text,paymentgraceuntil timestamptz)`,
  `CREATE TABLE "Feed"(id text PRIMARY KEY,accountid text,name text)`,
  `CREATE TABLE "FeedItem"(id text PRIMARY KEY,feedid text,title text,sku text,imageurl text,customfields jsonb,sourceactive boolean DEFAULT true,updatedat timestamptz)`,
  `CREATE TABLE ai_usage(accountid text,period text,kind text,count int,updatedat timestamptz,UNIQUE(accountid,period,kind))`,
  `CREATE TABLE "FeedItemRevision"(id text,feeditemid text,snapshotjson jsonb,source text,operationid text,createdat timestamptz)`,
 ])await db.$executeRawUnsafe(sql);
 const migration=fs.readFileSync(path.join(__dirname,'../../prisma/migrations/079_visual_workshop.sql'),'utf8');
 for(const statement of migration.split(';').filter(s=>s.trim()))await db.$executeRawUnsafe(statement);
 await db.$executeRawUnsafe(`INSERT INTO "Account" VALUES('a','PROFESSIONAL','active',null),('b','PROFESSIONAL','active',null)`);
 await db.$executeRawUnsafe(`INSERT INTO "Feed" VALUES('fa','a','Boutique A'),('fb','b','Boutique B')`);
 await db.$executeRawUnsafe(`INSERT INTO "FeedItem"(id,feedid,title,imageurl,customfields) VALUES('p1','fa','Crème','https://source.test/1.png','{"color":"red"}'),('p2','fa','Sérum','https://source.test/2.png','{}'),('foreign','fb','Autre','https://source.test/3.png','{}')`);
 const routes=new Map();const auth=()=>{};const app={get:(p,...h)=>routes.set(`GET ${p}`,h),post:(p,...h)=>routes.set(`POST ${p}`,h)};
 let calls=0;
 const storage={bucket:()=>({file:()=>({getSignedUrl:async()=>['https://preview.test/image.png']})})};
 registerVisualWorkshopRoutes(app,{getPrisma:()=>db,authenticateToken:auth,canUseFeature:async()=>({allowed:true}),storage,bucketName:'test-bucket',generator:{generateLifestyleImage:async()=>{calls++;return {url:'https://storage.googleapis.com/test-bucket/generated.png'};}}});
 for(const [route,handlers] of routes)if(!route.includes('/public/'))assert.equal(handlers[0],auth);
 const call=async(method,p,body={},accountId='a',params={},query={})=>{
  const res={code:200,status(c){this.code=c;return this;},json(v){this.body=v;return this;},end(){},setHeader(){},redirect(code,url){this.code=code;this.url=url;}};
  await routes.get(`${method} /api/v1/visual-workshop${p}`).at(-1)({body,accountId,params,query},res);return res;
 };
 let r=await call('POST','/scenes',{name:'Salle de bain',mode:'ai',prompt:'Salle de bain naturelle'});assert.equal(r.code,201);const sceneId=r.body.id;
 r=await call('POST','/scenes',{name:'Intrus',mode:'campaign',asset:'visual-workshop/b/asset.png'});assert.equal(r.code,403);
 r=await call('POST','/batches',{sceneId,itemIds:['foreign'],requestKey:'test-key-foreign-001'});assert.equal(r.code,409);
 r=await call('POST','/batches',{sceneId,itemIds:['p1','p2'],requestKey:'test-key-accepted-001'});assert.equal(r.code,201);const id=r.body.id;
 const repeated=await call('POST','/batches',{sceneId,itemIds:['p1','p2'],requestKey:'test-key-accepted-001'});assert.equal(repeated.body.id,id);
 r=await call('GET','/batches/:id',{},'b',{id});assert.equal(r.code,404);
 r=await call('POST','/batches/:id/next',{},'b',{id});assert.equal(r.code,404);assert.equal(calls,0);
 await Promise.all([call('POST','/batches/:id/next',{},'a',{id}),call('POST','/batches/:id/next',{},'a',{id}),call('POST','/batches/:id/next',{},'a',{id})]);assert.equal(calls,2);
 const batch=await call('GET','/batches/:id',{},'a',{id});assert.equal(batch.body.results.filter(r=>r.status==='generated').length,2);
 const first=batch.body.results.find(r=>r.itemid==='p1');
 r=await call('POST','/results/:id/apply',{target:'primary'},'b',{id:first.id});assert.equal(r.code,404);
 r=await call('GET','/public/:id',{},'a',{id:first.id});assert.equal(r.code,404);
 await db.$executeRawUnsafe(`UPDATE "FeedItem" SET imageurl='https://new.test/image.png' WHERE id='p1'`);
 r=await call('POST','/results/:id/apply',{target:'primary'},'a',{id:first.id});assert.equal(r.code,409);
 r=await call('POST','/results/:id/apply',{target:'additional'},'a',{id:first.id});assert.equal(r.code,200);
 await call('POST','/results/:id/apply',{target:'additional'},'a',{id:first.id});
 const product=(await db.$queryRawUnsafe(`SELECT * FROM "FeedItem" WHERE id='p1'`))[0];
 assert.equal(product.imageurl,'https://new.test/image.png');assert.equal(product.customfields.color,'red');
 assert.equal(product.customfields.additional_image_link.split(',').length,1);
 assert.match(product.customfields.additional_image_link,/\/public\//);
 assert.equal((await db.$queryRawUnsafe(`SELECT COUNT(*)::int AS count FROM "FeedItemRevision" WHERE feeditemid='p1'`))[0].count,1);
 r=await call('GET','/public/:id',{},'a',{id:first.id});assert.equal(r.code,302);
 await db.$executeRawUnsafe(`UPDATE "FeedItem" SET sku='REF-CREME',customfields=customfields || '{"category":"Soins"}'::jsonb WHERE id='p1'`);
 await db.$executeRawUnsafe(`UPDATE "FeedItem" SET customfields='{"category":"Prive"}'::jsonb WHERE id='foreign'`);
 r=await call('GET','/products',{},'a',{},{});assert.equal(r.code,200);assert.equal(r.body.items.length,2);assert.deepEqual(r.body.feeds,[{id:'fa',name:'Boutique A'}]);assert.deepEqual(r.body.categories,['Soins']);
 r=await call('GET','/products',{},'a',{},{search:'REF-CREME',feed:'fa',category:'Soins'});assert.equal(r.code,200);assert.deepEqual(r.body.items.map(p=>p.id),['p1']);
 r=await call('GET','/products',{},'a',{},{feed:'fb'});assert.equal(r.code,200);assert.equal(r.body.items.length,0);assert.equal(r.body.categories.length,0);
 // Validate application -> persisted gallery -> actual GMC CSV builder.
 const second=batch.body.results.find(r=>r.itemid==='p2');
 r=await call('POST','/results/:id/apply',{target:'primary'},'a',{id:second.id});assert.equal(r.code,200);
 const saved=(await db.$queryRawUnsafe(`SELECT * FROM "FeedItem" WHERE id='p2'`))[0];
 assert.match(saved.imageurl,/\/public\//);
 assert.equal(saved.customfields._visualOriginalImage,'https://source.test/2.png');
 assert.ok(saved.customfields.additional_image_link.includes('https://source.test/2.png'));
 const {buildFeedExport}=require('../../domains/exports/build-export');
 const exported=await buildFeedExport({
  prisma:{$queryRawUnsafe:async(sql)=>sql.includes('FROM "Rule"')?[]:[{...saved,imageUrl:saved.imageurl,price:10,currency:'EUR',url:'https://example.test/product'}],aBTest:{findMany:async()=>[]},aBTestAssignment:{findMany:async()=>[]}},
  feed:{id:'fa',accountId:'a'},platform:'gmc',format:'csv',deps:{AMAZON_CHANNEL_CONFIG:{},escapeCsvCell:v=>JSON.stringify(String(v??'')),filterItemsForDestinationActivation:async items=>items,getOptimizedContentForPlatform:i=>({title:i.title,description:'Description',highlights:[]}),normalizeAvailabilityForGMC:()=> 'in_stock',normalizeConditionForGMC:()=> 'new'},
 });
 const csv=require('csv-parse/sync').parse(exported.body,{columns:true});
 assert.equal(csv[0].image_link,saved.imageurl);
 assert.ok(csv[0].additional_image_link.includes('https://source.test/2.png'));
 const period=(await W.quota(db,'a')).period;
 await db.$executeRawUnsafe(`UPDATE ai_usage SET count=99 WHERE accountid='a' AND kind='image'`);
 const reservations=await Promise.allSettled([W.reserve(db,'a'),W.reserve(db,'a'),W.reserve(db,'a')]);
 assert.equal(reservations.filter(x=>x.status==='fulfilled').length,1);assert.equal((await W.quota(db,'a')).used,100);
 await W.refund(db,'a',period);assert.equal((await W.quota(db,'a')).used,99);
 // Both unitary and batch generation must compete for the same final credit.
 await db.$executeRawUnsafe(`UPDATE "Account" SET plan='STARTER' WHERE id='a'`);
 const {reserveAiQuota,releaseAiQuota}=require('../../lib/ai-caps');
 const mixed=await Promise.allSettled([reserveAiQuota(db,'a','image'),W.reserve(db,'a'),reserveAiQuota(db,'a','image')]);
 assert.equal(mixed.filter(x=>x.status==='fulfilled').length,1);
 assert.equal((await W.quota(db,'a')).used,100);
 const reservation=mixed.find(x=>x.status==='fulfilled').value;
 if(typeof reservation==='string')await W.refund(db,'a',reservation);else await releaseAiQuota(db,'a',reservation);
 assert.equal((await W.quota(db,'a')).used,99);

 }finally{await db.$disconnect();}
});
