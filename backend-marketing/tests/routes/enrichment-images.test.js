'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {registerEnrichmentRoutes}=require('../../routes/enrichment');
function setup({cached=false,fail=false,reserveAllowed=true,stored=false}={}) {
 const calls={generate:[],refund:0,tracked:[],reserve:0,drafts:[]};
 const prisma={async $queryRawUnsafe(sql){
  if(sql.includes('FROM "Account"'))return [{plan:'STARTER',billingstatus:'active'}];
  if(sql.includes('INSERT INTO ai_usage')){calls.reserve++;return reserveAllowed?[{count:1}]:[];}
  return [];
 },async $executeRawUnsafe(sql,...args){if(sql.includes('INSERT INTO "AiGenerationDraft"')){calls.drafts.push(args);return 1;}calls.refund++;}};
 const handlers=new Map();const file={save:async()=>{},exists:async()=>[stored],download:async()=>[Buffer.from('source')]};
 registerEnrichmentRoutes({get:(p,h)=>handlers.set(p,h),post:(p,h)=>handlers.set(p,h)}, {
  getPrisma:()=>prisma,getPrismaReady:()=>true,canUseFeature:async()=>({allowed:true}),
  storage:{bucket:()=>({file:()=>file})},bucketName:'test',resolveItemId:async (_db,id)=>id,verifyItemAccess:async()=>true,
  trackAiUsage:(...args)=>{calls.tracked.push(args);},generateLifestyleImage:async(...args)=>{calls.generate.push(args);if(fail)throw new Error('provider failed');return {url:'https://example.test/result.png',cached};},
 });
 const run=async body=>{const res={statusCode:200,status(n){this.statusCode=n;return this;},json(x){this.body=x;return this;}};await handlers.get('/api/v1/enrichment/generate-lifestyle-image')({accountId:'a',user:{id:'u'},body},res);return res;};
 return {calls,run};
}
for(const stored of [false,true]) test(`image settings survive ${stored?'stored source':'uploaded reference'}`,async()=>{
 const {calls,run}=setup({stored});
 const result=await run({feedItemId:'p',...(stored?{imageUrl:'https://example.test/original.png'}:{imageBase64:'AA=='}),presentation:'worn',mannequinProfile:'woman',model:'gemini-2.5-flash-image',provider:'vertex',productTitle:'Sweat',ratio:'1:1'});
 assert.equal(result.statusCode,200);
 assert.equal(calls.generate.length,1);
 assert.equal(calls.generate[0][2].accountId,'a');assert.equal(calls.generate[0][2].productContext,'Sweat');
 assert.equal(calls.generate[0][2].model,'gemini-2.5-flash-image');assert.equal(calls.generate[0][2].mannequin,'woman');
 assert.equal(calls.generate[0][2].ratio,'1:1');assert.ok(calls.generate[0][2].prisma);
 assert.equal(calls.reserve,1);assert.equal(calls.tracked.length,1);assert.equal(calls.tracked[0][3].alreadyCounted,true);assert.equal(calls.refund,0);
});
test('releases the reservation for cache hits and provider failure',async()=>{
 for(const options of [{cached:true},{fail:true}]){const {calls,run}=setup(options);const res=await run({imageBase64:'AA=='});assert.equal(calls.refund,1);assert.equal(res.statusCode,options.fail?500:200);}
});
test('rejects a lost quota race before any paid call',async()=>{
 const {calls,run}=setup({reserveAllowed:false});const res=await run({imageBase64:'AA=='});
 assert.equal(res.statusCode,429);assert.equal(calls.generate.length,0);assert.equal(calls.refund,0);
});

test('image generation persists a separate recovery proposal before its response',async()=>{
 const {calls,run}=setup();const result=await run({feedItemId:'p',imageBase64:'AA==',retainDraft:true,draftPlatform:'meta'});
 assert.equal(result.statusCode,200);assert.equal(result.body.draftSaved,true);
 assert.deepEqual(calls.drafts[0],['a','u','p','meta','','imageUrl','"https://example.test/result.png"']);
});
