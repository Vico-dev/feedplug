const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../../domains/visuals/workshop');
const sharp = require('sharp');
test('scene validates modes, bounds, free context and immutable campaign requirements',()=>{
 assert.equal(W.validateScene({name:'Selles',mode:'ai',prompt:'Selle sur un cheval'}).prompt,'Selle sur un cheval');
 assert.throws(()=>W.validateScene({name:'Campagne',mode:'campaign'}),/fond/);
 assert.throws(()=>W.validateScene({name:'Campagne',mode:'campaign',asset:'x',placement:{x:90,y:0,width:50,height:50}}),/zone/);
 assert.throws(()=>W.validateScene({name:'Scène',mode:'ai',prompt:'x'.repeat(2001)}),/2 000/);
 assert.deepEqual(W.validateSelection(['a','a','b']),['a','b']);
 assert.throws(()=>W.validateSelection(Array(51).fill('a')),/50/);
});
test('uploads reject non-image data and normalize campaign assets to PNG',async()=>{
 await assert.rejects(W.imageBuffer(Buffer.from('<svg/>').toString('base64')));
 const jpeg=await sharp({create:{width:10,height:20,channels:3,background:'red'}}).jpeg().toBuffer();
 const out=await W.imageBuffer(jpeg.toString('base64'));
 assert.equal((await sharp(out).metadata()).format,'png');
});
test('campaign composition preserves background outside the product zone and rejects opaque packshots',async()=>{
 const background=await sharp({create:{width:1500,height:1500,channels:3,background:'#123456'}}).png().toBuffer();
 const transparent=await sharp({create:{width:100,height:100,channels:4,background:'#00000000'}}).composite([{input:await sharp({create:{width:60,height:60,channels:4,background:'#ff0000ff'}}).png().toBuffer(),left:20,top:20}]).png().toBuffer();
 const loader=async()=>({base64:transparent.toString('base64')});
 const output=await W.compositeCampaign(background,'unused',{x:25,y:25,width:50,height:50},loader);
 const meta=await sharp(output).metadata();assert.equal(meta.width,1500);assert.equal(meta.height,1500);
 const corner=await sharp(output).extract({left:0,top:0,width:1,height:1}).removeAlpha().raw().toBuffer();assert.deepEqual([...corner],[0x12,0x34,0x56]);
 await assert.rejects(W.compositeCampaign(background,'unused',{x:0,y:0,width:50,height:50},async()=>({base64:background.toString('base64')})),/transparent/);
});
