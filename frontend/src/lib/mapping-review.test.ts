import { expect, it } from 'vitest';
import { mappedPreview, reviewMapping } from './mapping-review';
it('updates the preview with the current mapping and keeps zero', () => {
 const rows = [{old:'Ancien', fresh:'Nouveau', cost:0}];
 expect(mappedPreview(rows,{title:'fresh',price:'cost'})).toEqual([{title:'Nouveau',price:0}]);
 expect(mappedPreview(rows,{})).toEqual([{}]);
 expect(rows[0].old).toBe('Ancien');
});
it('accepts decimal commas and currencies, but flags missing and invalid amounts', () => {
 expect(reviewMapping([{p:'12,50 EUR'},{p:0}],{price:'p'})).toEqual([]);
 expect(reviewMapping([{p:''},{p:'NaN'},{p:'-2'}],{price:'p'})).toHaveLength(3);
});
it('checks promotional prices, links and duplicate identifiers without inferring unmapped data', () => {
 const issues=reviewMapping([{p:10,s:12,id:'a',url:'javascript:alert(1)'},{id:'a'}],{price:'p',sale_price:'s',id:'id',link:'url'});
 expect(issues.map(i=>i.message)).toContain('Prix promotionnel supérieur au prix normal');
 expect(issues.map(i=>i.message)).toContain('Identifiant répété dans cet échantillon');
 expect(issues.map(i=>i.message)).toContain('URL produit invalide');
 expect(reviewMapping([{p:'bad'}],{})).toEqual([]);
});
