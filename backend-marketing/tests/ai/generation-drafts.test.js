const test=require('node:test');const assert=require('node:assert/strict');
const {saveGenerationDraft,registerAiDraftRoutes}=require('../../domains/ai/generation-drafts');
test('draft save is scoped to account, user and product and never applies product fields',async()=>{
 const calls=[];const db={$executeRawUnsafe:async(...args)=>{calls.push(args);return 1;}};
 assert.equal(await saveGenerationDraft(db,{accountId:'a',userId:'u',itemId:'i',platform:'GMC',destinationId:'fr',field:'title',value:'Proposition'}),true);
 assert.deepEqual(calls[0].slice(1),['a','u','i','gmc','fr','title','"Proposition"']);
 assert.match(calls[0][0],/f.accountid=\$1 AND u.id=\$2/);assert.doesNotMatch(calls[0][0],/UPDATE "FeedItem"/);
});
test('save failure is explicit without discarding the generated response',async()=>{
 const input={accountId:'a',userId:'u',itemId:'i',platform:'gmc',field:'title',value:'Title'};
 assert.equal(await saveGenerationDraft({$executeRawUnsafe:async()=>{throw Error('offline');}},input),false);
 assert.equal(await saveGenerationDraft({$executeRawUnsafe:async()=>0},input),false);
});
test('invalid fields and missing user never persist drafts',async()=>{
 let calls=0;const db={$executeRawUnsafe:async()=>{calls++;return 1;}};
 for(const extra of [{field:'price'},{userId:null},{platform:'bad'}])assert.equal(await saveGenerationDraft(db,{accountId:'a',userId:'u',itemId:'i',platform:'gmc',field:'title',value:'Title',...extra}),false);
 assert.equal(calls,0);
});
test('draft retrieval keeps user, account, product and destination boundaries',async()=>{
 let handler;let query;
 registerAiDraftRoutes({get:(_p,...h)=>handler=h.at(-1)},{authenticateToken:()=>{},getPrismaReady:()=>true,getPrisma:()=>({$queryRawUnsafe:async(...args)=>{query=args;return [];}}),resolveItemId:async()=> 'item'});
 const res={setHeader(){},json(value){this.body=value;},status(code){this.code=code;return this;}};
 await handler({accountId:'a',user:{id:'u'},params:{id:'sku'},query:{platform:'meta',destinationId:'fr'}},res);
 assert.deepEqual(query.slice(1),['a','u','item','meta','fr']);
 await handler({accountId:'a',params:{id:'sku'},query:{}},res);assert.equal(res.code,401);
});
