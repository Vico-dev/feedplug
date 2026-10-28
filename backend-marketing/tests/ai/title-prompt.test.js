const test=require('node:test');const assert=require('node:assert/strict');
const wrapper=require('../../ai/ai-wrapper');let calls=[];let reply='Harcour Tzimo Marine M';
wrapper.callAIWithCache=async(...args)=>{calls.push(args);return {text:reply,cached:false};};
const {optimizeTitleWithAI}=require('../../optimization/title-optimizer');
test('the live title generation path uses natural-order instructions and fact-aware versioned cache',async()=>{
 calls=[];
 await optimizeTitleWithAI(null,{id:'fixture',title:'Harcour Tzimo Marine M',customfields:{size:'M',color:'Marine',google_product_category:212}}, {forceRefresh:true});
 assert.equal(calls.length,1);assert.equal(calls[0][2].promptVersion,'natural-title-v3');
 assert.match(calls[0][4],/Conserve le nom commercial/);assert.match(calls[0][2].context,/Marine/);
 assert(!calls[0][4].includes('Inclure OBLIGATOIREMENT'));
});

test('rejects loss of collection FW25 and reference changes after rewriting',async()=>{
 for(const generated of ['Pantalon Samshield Adèle Feather','Pantalon Samshield Adèle FW250']){
  reply=generated;
  const result=await optimizeTitleWithAI(null,{id:'reference',title:'Pantalon Samshield Adèle FW25'}, {forceRefresh:true});
  assert.equal(result.optimizedTitle,'Pantalon Samshield Adèle FW25');
  assert.ok(result.validationWarnings.length);
 }
 reply='Casque Samshield 2.0 Noir';
 assert.equal((await optimizeTitleWithAI(null,{id:'version',title:'Casque Samshield 2.0'}, {forceRefresh:true})).optimizedTitle,reply);
});

test('does not lose a trailing source reference when the platform truncates the proposal',async()=>{
 const original='Pantalon Samshield Adèle FW25';
 reply='Pantalon '+ 'caractéristique '.repeat(15)+'FW25';
 const result=await optimizeTitleWithAI(null,{id:'length',title:original},{forceRefresh:true});
 assert.equal(result.optimizedTitle,original);assert.equal(result.skipped,true);
});
