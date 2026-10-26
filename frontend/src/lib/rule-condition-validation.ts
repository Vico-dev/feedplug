export function validateRuleConditions(conditions: { field?: string; operator: string; value?: unknown }[]): string | null {
 if(!conditions.length)return 'Ajoutez au moins une condition.';
 const number=(v:unknown)=>v!==null && v!==undefined && String(v).trim()!=='' && Number.isFinite(Number(v));
 for(const c of conditions){
  if(!c.field)return 'Choisissez un champ pour chaque condition.';
  if(['lt','lte','gt','gte','length_gt','length_lt','date_older_than'].includes(c.operator)&&!number(c.value))return 'Renseignez une valeur numérique pour chaque comparaison.';
  if(c.operator==='between'){
   if(!Array.isArray(c.value)||c.value.length!==2||!c.value.every(number))return 'Renseignez les deux bornes numériques de l’intervalle.';
   if(Number(c.value[0])>Number(c.value[1]))return 'La borne minimale doit être inférieure ou égale à la borne maximale.';
  }
  if(c.operator==='regex'){
   if(typeof c.value!=='string'||!c.value.trim())return 'Renseignez une expression régulière.';
   try{new RegExp(c.value);}catch{return 'Expression régulière invalide : vérifiez les parenthèses et les caractères spéciaux.';}
  }
 }
 return null;
}
