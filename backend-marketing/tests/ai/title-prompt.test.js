const test=require('node:test');const assert=require('node:assert/strict');
const wrapper=require('../../ai/ai-wrapper');let calls=[];
wrapper.callAIWithCache=async(...args)=>{calls.push(args);return {text:'Harcour Tzimo Marine M',cached:false};};
const {optimizeTitleWithAI}=require('../../optimization/title-optimizer');
test('the live title generation path uses natural-order instructions and fact-aware versioned cache',async()=>{
 calls=[];
 await optimizeTitleWithAI(null,{id:'fixture',title:'Harcour Tzimo Marine M',customfields:{size:'M',color:'Marine',google_product_category:212}}, {forceRefresh:true});
 assert.equal(calls.length,1);assert.equal(calls[0][2].promptVersion,'natural-title-v2');
 assert.match(calls[0][4],/Conserve le nom commercial/);assert.match(calls[0][2].context,/Marine/);
 assert(!calls[0][4].includes('Inclure OBLIGATOIREMENT'));
});
