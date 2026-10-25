const test = require('node:test');
const assert = require('node:assert/strict');
const { registerIngestionRoutes } = require('../../routes/ingestion');
const { normalizeCostTaxBasis } = require('../../lib/cost-tax-basis');
function setup(access=true, changed=1) {
 const handlers = new Map(), writes=[];
 const tx = { $executeRawUnsafe: async (...args) => { writes.push(args); return changed; } };
 const prisma = { $queryRawUnsafe:async()=>[{id:'feed',sourceid:'source'}], $transaction: async fn => fn(tx) };
 const app = Object.fromEntries(['get','post','put','patch','delete'].map(method=>[method,(path,...cb)=>handlers.set(`${method} ${path}`,cb.at(-1))]));
 registerIngestionRoutes(app,{getPrisma:()=>prisma,getPrismaReady:()=>true,verifyFeedAccess:async()=>access});
 const res={statusCode:200,status(code){this.statusCode=code;return this;},json(body){this.body=body;return this;}};
 return {handler:handlers.get('put /api/v1/ingestion/feeds/:id'),res,writes};
}
test('validates tax annotation without defaulting to a tax basis',()=>{
 assert.deepEqual(normalizeCostTaxBasis({}),{});
 assert.deepEqual(normalizeCostTaxBasis({shipping:'TTC'}),{shipping:'TTC'});
 for(const invalid of [null,[],{price:'HT'},{shipping:'net'}]) assert.throws(()=>normalizeCostTaxBasis(invalid));
});
test('persists source annotation and mapping together, with account constraint',async()=>{
 const {handler,res,writes}=setup();
 await handler({params:{id:'feed'},accountId:'tenant',body:{mappingJson:{price:'Prix'},costTaxBasis:{shipping:'TTC'}}},res);
 assert.equal(res.statusCode,200);assert.equal(writes.length,2);
 assert.deepEqual(JSON.parse(writes[0][1]),{costTaxBasis:{shipping:'TTC'}});
 assert.equal(writes[0][3],'tenant');assert.match(writes[0][0],/COALESCE\(configjson/);
 assert.match(writes[1][0],/UPDATE "Feed"/);
});
test('refuses cross-account or invalid values without writing',async()=>{
 for(const [access,basis,status] of [[false,{},403],[true,{shipping:'invalid'},400]]){
 const {handler,res,writes}=setup(access);
 await handler({params:{id:'feed'},accountId:'other',body:{mappingJson:{},costTaxBasis:basis}},res);
 assert.equal(res.statusCode,status);assert.equal(writes.length,0);
 }
});
test('upload returns raw source columns for live remapping, bounded to 20 rows',async()=>{
 const handlers=new Map();
 const app=Object.fromEntries(['get','post','put','patch','delete'].map(method=>[method,(path,...cb)=>handlers.set(`${method} ${path}`,cb.at(-1))]));
 registerIngestionRoutes(app,{getPrisma:()=>null,getPrismaReady:()=>true,hasXxePayload:()=>false,bucketName:'test-bucket',storage:{bucket:()=>({file:()=>({save:async()=>{}})})}});
 const res={statusCode:200,status(code){this.statusCode=code;return this;},json(body){this.body=body;return this;}};
 const csv='title,price,autre\n'+Array.from({length:25},(_,i)=>`Titre ${i},12.5,Autre ${i}`).join('\n');
 await handlers.get('post /api/v1/ingestion/upload-csv')({file:{buffer:Buffer.from(csv),originalname:'test.csv'},accountId:'a'},res);
 assert.equal(res.statusCode,200);assert.equal(res.body.rawPreview.length,20);
 assert.equal(res.body.rawPreview[0].autre,'Autre 0');
 assert.equal(res.body.rawPreview.at(-1).title,'Titre 19');
});
