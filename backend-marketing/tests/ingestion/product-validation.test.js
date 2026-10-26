const {test}=require('node:test');const assert=require('node:assert/strict');
const {inspectImportedProduct}=require('../../ingestion/product-validation');
test('source diagnostics report missing, malformed and negative values without mutating the row',()=>{
 const item={title:'',price:'-3 EUR',url:'javascript:alert(1)',imageUrl:''};const original=structuredClone(item);
 const issues=inspectImportedProduct(item);assert.equal(issues.length,4);assert.deepEqual(item,original);
});
test('accepts zero, decimal comma and HTTP URLs; rejects non-finite and ambiguous prices',()=>{
 const item={title:'Crème',url:'https://example.test/cream',imageUrl:'https://example.test/image.jpg'};
 for(const price of [0,'12,50 EUR','12.50'])assert.deepEqual(inspectImportedProduct({...item,price}),[]);
 for(const price of ['NaN','1,200.99 EUR','12abc',Infinity])assert.ok(inspectImportedProduct({...item,price}).some(i=>i.field==='price'));
});
