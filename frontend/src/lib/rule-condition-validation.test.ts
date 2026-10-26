import { expect, it } from 'vitest';
import { validateRuleConditions as validate } from './rule-condition-validation';
it('rejects empty or reversed numeric ranges rather than turning them into zero',()=>{
 expect(validate([{field:'price',operator:'between',value:['',10]}])).toBeTruthy();
 expect(validate([{field:'price',operator:'between',value:[10,2]}])).toBeTruthy();
 expect(validate([{field:'price',operator:'gt',value:''}])).toBeTruthy();
 expect(validate([{field:'price',operator:'gt',value:0}])).toBeNull();
});
it('rejects invalid regex and accepts a SKU expression',()=>{
 expect(validate([{field:'sku',operator:'regex',value:'['}])).toBeTruthy();
 expect(validate([{field:'sku',operator:'regex',value:'^SKU-[0-9]+$'}])).toBeNull();
});
