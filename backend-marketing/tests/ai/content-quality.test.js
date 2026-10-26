const test=require('node:test');const assert=require('node:assert/strict');
const {optimizeTitleWithRules}=require('../../optimization/title-optimizer');
const {uniqueFacts,titleContext}=require('../../optimization/content-quality');
const {parseHighlightsResponse,buildUserPrompt}=require('../../optimization/highlights-generator');
const {resolveGoogleCategory,searchGoogleCategories}=require('../../lib/google-taxonomy');
const {validateOrMapGoogleCategory}=require('../../enrichment/auto-categorization');
test('fallback preserves names and variant order instead of extracting a guessed type',()=>{
 for(const title of ['Harcour Tzimo – Marine – M','Crème de jour Éclat 50 ml','Casque Studio X200 noir']){
  assert.equal(optimizeTitleWithRules({title,brand:'Marque',customfields:{color:'bleu',size:'L'}}).optimizedTitle,title);
 }
});
test('changed facts produce a different cache context',()=>{
 assert.notEqual(titleContext({title:'Crème',customfields:{size:'50 ml'}}),titleContext({title:'Crème',customfields:{size:'100 ml'}}));
});
test('removes repeated facts but retains distinct numeric specifications',()=>{
 assert.deepEqual(uniqueFacts(['Matière coton biologique','En coton biologique','Capacité 50 ml','Capacité 100 ml']),['Matière coton biologique','Capacité 50 ml','Capacité 100 ml']);
});
test('highlights stay short, never cut in the middle of a word and never require filler',()=>{
 const points=parseHighlightsResponse('1. Matière coton biologique\n2. En coton biologique\n3. Lavable en machine à trente degrés avec un programme délicat',5,40);
 assert.equal(points.length,2);assert(points.every(p=>p.length<=40));assert(!points[1].endsWith('degr'));
 assert.match(buildUserPrompt({title:'Crème'},'GMC',5,150),/au maximum 5/);
});
test('taxonomy recognizes real IDs and complete French paths without generalizing them',()=>{
 const results=searchGoogleCategories('robes');assert(results.length>0);
 const category=results.find(r=>r.label.endsWith('Robes'))||results[0];
 assert.equal(resolveGoogleCategory(category.id).fr,category.label);
 assert.equal(validateOrMapGoogleCategory(category.label,{}).shouldEnrich,false);
 assert.equal(validateOrMapGoogleCategory(Number(category.id),{}).shouldEnrich,false);
 assert.equal(resolveGoogleCategory('999999999'),null);
 assert.notEqual(validateOrMapGoogleCategory('Inventé > Catégorie fictive',{}).source,'exact');
});
test('copy reference value once preserves zero and false on subsequent rule runs',()=>{
 const {applyAction}=require('../../rules/engine');
 for(const saved of [0,false,42]){
  const item={price:99,customfields:{reference:saved}};
  applyAction({type:'copy_field',params:{sourceField:'price',field:'customfields.reference',onlyIfEmpty:true}},item);
  assert.equal(item.customfields.reference,saved);
 }
 const item={price:99,customfields:{}};
 applyAction({type:'copy_field',params:{sourceField:'price',field:'customfields.reference',onlyIfEmpty:true}},item);
 assert.equal(item.customfields.reference,99);
});
