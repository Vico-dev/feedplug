const test=require('node:test');const assert=require('node:assert/strict');
const {createImportSupport}=require('../../domains/support/import-attempts');
function fixture(metadata={iamConfiguration:{publicAccessPrevention:'enforced',uniformBucketLevelAccess:{enabled:true}},lifecycle:{rule:[{action:{type:'Delete'},condition:{age:7}}]}}){
 const writes=[],uploads=[];const db={$executeRawUnsafe:async(...a)=>writes.push(a),$queryRawUnsafe:async()=>[]};
 const storage={bucket:()=>({getMetadata:async()=>[metadata],file:key=>({save:async b=>uploads.push([key,b]),download:async()=>[Buffer.from('csv')]})})};
 return {writes,uploads,db,service:createImportSupport({getPrisma:()=>db,storage,bucketName:'private',now:()=>0})};
}
const input={accountId:'own',requestId:'request',file:{originalname:'../../catalogue.csv',buffer:Buffer.from('private row')},error:{code:'CSV_QUOTE_NOT_CLOSED',lines:24}};
test('rejected file stored only in private expiring bucket; metadata excludes content',async()=>{
 const f=fixture();await f.service.record(input);assert.equal(f.uploads.length,1);assert.match(f.uploads[0][0],/^rejected\/[\w-]+\.csv$/);
 const values=f.writes[0];assert.equal(values[2],'own');assert.equal(values[4],'catalogue.csv');assert.equal(values[6],'rejected');assert.equal(values[8],24);assert.equal(values[10].getTime(),7*86400000);assert.ok(!JSON.stringify(values).includes('private row'));
});
test('public or non-expiring bucket never receives rejected file, but metadata is retained',async()=>{
 const f=fixture({});await f.service.record(input);assert.equal(f.uploads.length,0);assert.equal(f.writes.length,1);assert.equal(f.writes[0][9],null);
});
test('successful analysis records retry identity without retaining another copy',async()=>{
 const f=fixture();await f.service.record({...input,error:null});assert.equal(f.uploads.length,0);assert.equal(f.writes[0][6],'analyzed');
});
test('download requires account and unexpired metadata; no object fetched for mismatch',async()=>{
 const f=fixture();let args;f.db.$queryRawUnsafe=async(...a)=>{args=a;return [];};assert.equal(await f.service.download('other','id'),null);assert.deepEqual(args.slice(1),['id','other']);assert.match(args[0],/expiresat>NOW\(\)/);
});
