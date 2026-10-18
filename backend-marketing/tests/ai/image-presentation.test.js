const test=require('node:test');const assert=require('node:assert/strict');
const {presentationPrompt}=require('../../optimization/image-presentation');
test('worn presentation requires a person regardless of decor and defaults to an adult',()=>{
 const prompt=presentationPrompt('worn','none');assert.match(prompt,/MUST be worn/);assert.match(prompt,/adult human/);assert.match(prompt,/takes precedence/);
});
test('dummy, hanger and flat lay do not inherit a human model',()=>{
 for(const mode of ['mannequin','hanger','flatlay']) {const p=presentationPrompt(mode,'woman');assert.doesNotMatch(p,/adult female/);assert.match(p,/No (real )?person/);}
});
test('invalid presentation is rejected',()=>assert.throws(()=>presentationPrompt('bad'),{status:400}));
test('provider prompt treats product identity as metadata and prohibits added captions',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),{createRequire}=require('node:module');
 const filename=require.resolve('../../optimization/lifestyle-image-generator');
 const realRequire=createRequire(filename);let captured;
 const mockSdk={Modality:{TEXT:'TEXT',IMAGE:'IMAGE'},GoogleGenAI:class{constructor(){this.models={generateContent:async request=>{captured=request;return {candidates:[{content:{parts:[{inlineData:{data:'AA==',mimeType:'image/png'}}]}}]};}};}}};
 const mockStorage={Storage:class{bucket(){return {file:()=>({save:async()=>{},makePublic:async()=>{}})}}}};
 const mod={exports:{}};
 vm.runInNewContext(fs.readFileSync(filename,'utf8'),{require:n=>n==='@google/genai'?mockSdk:n==='@google-cloud/storage'?mockStorage:realRequire(n),module:mod,exports:mod.exports,process,console,Buffer,URL},{filename});
 await mod.exports.generateLifestyleImageVertex(null,presentationPrompt('worn','woman'),{base64:'AA==',mimeType:'image/png'},{},{productContext:'Harcour — Coeur Sweatshirt'});
 const prompt=captured.contents[0].parts.find(p=>p.text).text;
 assert.match(prompt,/never render these words/);
 assert.match(prompt,/Do not add captions/);
 assert.match(prompt,/Preserve only text and logos physically visible/);
 assert.doesNotMatch(prompt,/keep this exact on the pack/);
});
