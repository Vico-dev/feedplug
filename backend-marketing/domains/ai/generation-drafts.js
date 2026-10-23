'use strict';
function platformKey(value){const p=String(value||'gmc').toLowerCase().replace('google','gmc');return ['gmc','meta','amazon','chatgpt'].includes(p)?p:null;}
async function saveGenerationDraft(db,{accountId,userId,itemId,platform,destinationId,field,value}){
 const key=platformKey(platform);
 if(!db||!accountId||!userId||!itemId||!key||!['title','description','highlights','imageUrl'].includes(field)||value==null)return false;
 try{
  const encoded=JSON.stringify(value);if(encoded.length>100000)return false;
  // Ownership rechecked at persistence time, including user membership.
  const written=await db.$executeRawUnsafe(`INSERT INTO "AiGenerationDraft" (accountid,userid,itemid,platform,destinationid,field,value)
   SELECT $1,$2,i.id,$4,$5,$6,$7::jsonb FROM "FeedItem" i JOIN "Feed" f ON f.id=i.feedid JOIN "User" u ON u.accountid=f.accountid
   WHERE i.id=$3 AND f.accountid=$1 AND u.id=$2
   ON CONFLICT(accountid,userid,itemid,platform,destinationid,field) DO UPDATE SET value=EXCLUDED.value,updatedat=NOW()`,accountId,userId,itemId,key,destinationId||'',field,encoded);
  return written===1;
 }catch{return false;}
}
function registerAiDraftRoutes(app,{getPrisma,getPrismaReady,authenticateToken,resolveItemId,storage,bucketName}){
 app.get('/api/v1/enrichment/items/:id/drafts',authenticateToken,async(req,res)=>{
  if(!req.user?.id||!req.accountId)return res.status(401).json({message:'Connexion requise.'});
  const key=platformKey(req.query.platform);if(!key)return res.status(400).json({message:'Canal invalide.'});
  if(!getPrismaReady())return res.status(503).json({message:'Propositions indisponibles.'});
  try{const db=getPrisma();const itemId=await resolveItemId(db,req.params.id,req.accountId);if(!itemId)return res.status(404).json({message:'Produit introuvable.'});
   const drafts=await db.$queryRawUnsafe(`SELECT d.field,d.value,d.updatedat FROM "AiGenerationDraft" d JOIN "FeedItem" i ON i.id=d.itemid JOIN "Feed" f ON f.id=i.feedid
    WHERE d.accountid=$1 AND d.userid=$2 AND d.itemid=$3 AND d.platform=$4 AND d.destinationid=$5 AND f.accountid=$1 ORDER BY d.field`,req.accountId,req.user.id,itemId,key,typeof req.query.destinationId==='string'?req.query.destinationId:'');
   for(const draft of drafts){
    const prefix=`https://storage.googleapis.com/${bucketName}/`;
    if(draft.field==='imageUrl'&&typeof draft.value==='string'&&bucketName&&draft.value.startsWith(prefix)){
     const objectPath=draft.value.slice(prefix.length).split('?')[0];
     const [url]=await storage.bucket(bucketName).file(objectPath).getSignedUrl({version:'v4',action:'read',expires:Date.now()+2*60*60*1000});
     draft.value=url;
    }
   }
   res.setHeader('Cache-Control','no-store');res.json({drafts});
  }catch{res.status(503).json({message:'Impossible de récupérer les dernières propositions.'});}
 });
}
module.exports={saveGenerationDraft,registerAiDraftRoutes,platformKey};
