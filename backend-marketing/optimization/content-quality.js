const TITLE_STYLE = `Améliore légèrement le titre fourni, dans une langue naturelle.
Conserve le nom commercial, le modèle et les informations de variante (couleur, taille, capacité).
Ne réordonne pas les mots uniquement pour placer la marque en tête. Ne remplace pas le modèle par une catégorie générique.
Ajoute uniquement des caractéristiques explicitement présentes dans les données. N'invente ni bénéfice, ni certification, ni matière.
Ne répète pas la marque ou une caractéristique déjà présente. Pas de prix, promotion, slogan ou liste de mots-clés.
Si le titre est clair, garde-le. Réponds uniquement avec le titre, sans explication.`;
function titleContext(product) {
 const cf=product.customfields || product.customFields || {};
 return JSON.stringify({title:product.title,brand:product.brand || cf.brand,description:String(product.descriptiontext || product.descriptionText || product.description || '').slice(0,2000), color:cf.color,size:cf.size,material:cf.material,capacity:cf.capacity,model:cf.model,product_type:cf.product_type});
}
function key(text) {return String(text).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();}
function sameFact(a,b) {
 const x=key(a), y=key(b);
 if(x===y) return true;
 const tokens=v=>new Set(v.split(' ').filter(w=>!['de','du','des','le','la','les','en','avec','et','un','une','a','the','with','of','in'].includes(w)));
 const xs=tokens(x),ys=tokens(y);
 const nums=v=>(v.match(/\d+(?:[.,]\d+)?/g)||[]).join('|');
 if(nums(a)!==nums(b)) return false;
 const shared=[...xs].filter(v=>ys.has(v)).length;
 return Math.min(xs.size,ys.size)>=2 && shared/Math.min(xs.size,ys.size)>=0.85;
}
function uniqueFacts(values) {const out=[];for(const value of values) if(value && !out.some(old=>sameFact(old,value)))out.push(value);return out;}
module.exports={TITLE_STYLE,titleContext,uniqueFacts};
