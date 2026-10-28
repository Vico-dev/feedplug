const test=require('node:test');
const assert=require('node:assert/strict');
const wrapper=require('../../ai/ai-wrapper');
let reply='';
wrapper.callAIWithCache=async()=>({text:reply,provider:'fixture'});
const {generateHighlightsWithAI}=require('../../optimization/highlights-generator');
const {missingTitleReferences}=require('../../optimization/content-quality');
const generate=product=>generateHighlightsWithAI(null,{id:'fixture',...product},{platform:'GMC',forceRefresh:true});
test('valid AI facts are never filled with repeated raw descriptions',async()=>{
 reply='Fabriqué en cuir doublé résistant';
 const result=await generate({title:'Bridon Canter Mylord',descriptiontext:'Fabriqué en cuir doublé, il est conçu pour la durabilité et le confort. La muserolle possède un passant amovible.'});
 assert.deepEqual(result.highlights,['Fabriqué en cuir doublé résistant']);
});
test('fallback preserves decimals and excludes interface text and truncated prose',async()=>{
 reply='';
 const result=await generate({title:'Casque',descriptiontext:'Configurer mon produit Miss Shield 2.0. Coque polycarbonate version 2.0. '+ 'Coque polycarbonate très longue '.repeat(10)});
 assert.deepEqual(result.highlights,['Coque polycarbonate version 2.0']);
});
test('rejects ungrounded superiority rather than interpreting a letter as a unit',async()=>{
 reply='Fil acrylique français de qualité supérieure\nÉlégance féminine et style exceptionnel';
 assert.deepEqual((await generate({title:'Bandes',descriptiontext:''})).highlights,[]);
});
test('keeps useful facts beyond the old 400-character cutoff in the prompt',()=>{
 const {buildUserPrompt}=require('../../optimization/highlights-generator');
 assert.match(buildUserPrompt({title:'Veste',descriptiontext:'Texte. '.repeat(65)+'Lavable à 30°C'},'GMC',5,150),/Lavable à 30°C/);
});
test('reference matching uses token boundaries and accepts unit whitespace',()=>{
 assert.deepEqual(missingTitleReferences('Bandes 3m FW25 2.0','Bandes 3 m FW25 version 2.0'),[]);
 assert.deepEqual(missingTitleReferences('Casque 52','Casque 520'),['52']);
 assert.deepEqual(missingTitleReferences('Modèle X-200','Modèle X-201'),['X-200']);
});

test('French articles are not mistaken for measurement units',async()=>{
 reply="Adaptées à l'équitation quotidienne\nCoupe ajustée et élégante, adaptable à chaque morphologie\nConçues en cuir de vachette pleine fleur";
 assert.deepEqual((await generate({title:'Mini-chaps'})).highlights,['Conçues en cuir de vachette pleine fleur']);
});
