const fs=require('node:fs');
const path=require('node:path');
const normalize=v=>String(v??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();
const byId=new Map(),byPath=new Map();
for(const locale of ['en','fr']){
 const content=fs.readFileSync(path.join(__dirname,`../data/google-taxonomy-${locale}.txt`),'utf8');
 for(const line of content.split('\n')){
  const match=line.match(/^(\d+) - (.+)$/);if(!match)continue;
  const [,id,label]=match;const entry=byId.get(id)||{id};entry[locale]=label.trim();byId.set(id,entry);byPath.set(normalize(label),id);
 }
}
function resolveGoogleCategory(value){const raw=String(value??'').trim();return byId.get(raw)||byId.get(byPath.get(normalize(raw)))||null;}
function searchGoogleCategories(query, limit=30){
 const q=normalize(query).slice(0,160);if(!q)return [];
 const exact=resolveGoogleCategory(q);const terms=q.split(' ');
 const matches=[...byId.values()].filter(v=>terms.every(term=>normalize(`${v.id} ${v.fr} ${v.en}`).includes(term)));
 return [...(exact?[exact]:[]),...matches.filter(v=>v!==exact)].slice(0,limit).map(v=>({id:v.id,label:v.fr||v.en}));
}
module.exports={resolveGoogleCategory,searchGoogleCategories};
