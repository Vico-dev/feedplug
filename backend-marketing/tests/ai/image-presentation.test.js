const test=require('node:test');const assert=require('node:assert/strict');
const {presentationPrompt}=require('../../optimization/image-presentation');
test('worn presentation requires a person regardless of decor and defaults to an adult',()=>{
 const prompt=presentationPrompt('worn','none');assert.match(prompt,/MUST be worn/);assert.match(prompt,/adult human/);assert.match(prompt,/takes precedence/);
});
test('dummy, hanger and flat lay do not inherit a human model',()=>{
 for(const mode of ['mannequin','hanger','flatlay']) {const p=presentationPrompt(mode,'woman');assert.doesNotMatch(p,/adult female/);assert.match(p,/No (real )?person/);}
});
test('invalid presentation is rejected',()=>assert.throws(()=>presentationPrompt('bad'),{status:400}));
