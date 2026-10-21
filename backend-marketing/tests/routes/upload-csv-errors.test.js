const test = require('node:test');
const assert = require('node:assert/strict');
const { registerIngestionRoutes } = require('../../routes/ingestion');
function handler() {
  const handlers = new Map();
  const app = Object.fromEntries(['get','post','put','patch','delete'].map(method => [method, (path,...cb) => handlers.set(`${method} ${path}`,cb.at(-1))]));
  registerIngestionRoutes(app,{getPrisma:()=>null,getPrismaReady:()=>true,hasXxePayload:()=>false});
  return handlers.get('post /api/v1/ingestion/upload-csv');
}
for (const value of ['"a"invalid,b', '"unclosed,b']) {
  test(`invalid CSV returns actionable 400 without exposing content: ${value}`,async()=>{
    const res={statusCode:200,status(code){this.statusCode=code;return this;},json(body){this.body=body;return this;}};
    await handler()({file:{buffer:Buffer.from('title,price\n'+value),originalname:'test.csv'}},res);
    assert.equal(res.statusCode,400);
    assert.equal(res.body.code,'INVALID_CSV');
    assert.equal(res.body.line,2);
    assert.match(res.body.message,/guillemets/);
    assert.ok(!res.body.message.includes(value));
  });
}
test('unexpected upload failure remains a sanitized server error',async()=>{
 const res={statusCode:200,status(code){this.statusCode=code;return this;},json(body){this.body=body;return this;}};
 await handler()({file:{buffer:{toString(){throw new Error('private storage detail');}}}},res);
 assert.equal(res.statusCode,500);assert.ok(!res.body.message.includes('private storage detail'));
});
