'use strict';
const crypto = require('crypto');
const W = require('../domains/visuals/workshop');
const { categorySql } = require('../lib/catalogue-readiness');
const images = require('../optimization/lifestyle-image-generator');
const { buildItemSnapshot, createRevision } = require('../lib/revisions');
function registerVisualWorkshopRoutes(app, { getPrisma, authenticateToken, canUseFeature, storage, bucketName, generator = images }) {
 const base = '/api/v1/visual-workshop';
 const assetPrefix = account => `visual-workshop/${account}/`;
 const ownAsset = (asset, account) => typeof asset === 'string' && asset.startsWith(assetPrefix(account)) && !asset.includes('..');
 async function sign(asset) {
  if (!asset) return null;
  const path = asset.startsWith(`https://storage.googleapis.com/${bucketName}/`) ? asset.slice(`https://storage.googleapis.com/${bucketName}/`.length) : asset;
  if (path.startsWith('https://')) return asset;
  const [url] = await storage.bucket(bucketName).file(path).getSignedUrl({version:'v4',action:'read',expires:Date.now()+3600000});
  return url;
 }
 async function putAsset(account, buffer) {
  const asset = `${assetPrefix(account)}${crypto.randomUUID()}.png`;
  await storage.bucket(bucketName).file(asset).save(buffer,{resumable:false,metadata:{contentType:'image/png'}});
  return asset;
 }
 // Only explicitly applied images are published; the permanent URL renews its storage signature.
 app.get(base+'/public/:id',async(req,res)=>{
  try {
   const rows=await getPrisma().$queryRawUnsafe("SELECT resulturl FROM visual_results WHERE id=$1 AND status='applied'",req.params.id);
   if(!rows.length) return res.status(404).end();
   res.setHeader('Cache-Control','no-store');res.redirect(302,await sign(rows[0].resulturl));
  } catch {res.status(503).end();}
 });
 const route = (method,path,handler,paid=false) => app[method](base+path,authenticateToken,async(req,res)=>{
  try {
   const db=getPrisma(); if(!db) throw W.fail('Atelier indisponible.',503);
   if(paid) {const access=await canUseFeature(db,req.accountId,'addonIA');if(!access.allowed) throw W.fail(access.message,403);}
   await handler(req,res,db);
  } catch(e) {console.error('Visual workshop:',e.message);res.status(e.status || 500).json({message:e.status ? e.message : 'L’opération a échoué. Vos résultats enregistrés restent disponibles.'});}
 });
 route('get','/scenes',async(req,res,db)=>{
  const rows=await db.$queryRawUnsafe('SELECT * FROM visual_scenes WHERE accountid=$1 ORDER BY createdat DESC LIMIT 100',req.accountId);
  res.json({scenes:await Promise.all(rows.map(async s=>({...s,preview:s.config.asset ? await sign(s.config.asset) : null}))),quota:await W.quota(db,req.accountId)});
 });
 route('post','/assets',async(req,res)=>{
  const buffer=await W.imageBuffer(req.body.base64);
  const asset=await putAsset(req.accountId,buffer);
  res.json({asset,url:await sign(asset)});
 },true);
 route('post','/background',async(req,res,db)=>{
  const prompt=String(req.body.prompt || '').trim();
  if(!prompt || prompt.length>2000) throw W.fail('Décrivez le décor souhaité (2 000 caractères maximum).');
  const period=await W.reserve(db,req.accountId);
  let generated=false;
  try {
   const result=await generator.generateLifestyleImageVertex(null,prompt,null,{}, {backgroundOnly:true});generated=true;
   const prefix=`https://storage.googleapis.com/${bucketName}/`;
   if(!result.url.startsWith(prefix)) throw W.fail('Fond généré mais stockage indisponible.',502);
   const [buffer]=await storage.bucket(bucketName).file(result.url.slice(prefix.length)).download();
   const asset=await putAsset(req.accountId,buffer);
   res.json({asset,url:await sign(asset)});
  } catch(e) {if(!generated) await W.refund(db,req.accountId,period);throw e;}
 },true);
 route('post','/scenes',async(req,res,db)=>{
  const config=W.validateScene(req.body);
  if(config.asset && !ownAsset(config.asset,req.accountId)) throw W.fail('Fond inaccessible.',403);
  const id=crypto.randomUUID();
  await db.$executeRawUnsafe('INSERT INTO visual_scenes(id,accountid,name,config) VALUES($1,$2,$3,$4::jsonb)',id,req.accountId,config.name,JSON.stringify(config));
  res.status(201).json({id,name:config.name,config,preview:config.asset ? await sign(config.asset):null});
 },true);
 route('get','/products',async(req,res,db)=>{
  const search=String(req.query.search || '').slice(0,150);const category=String(req.query.category || '').slice(0,300);
  const feed=String(req.query.feed || '').slice(0,200);
  const offset=Math.max(0,Math.min(100000,parseInt(req.query.offset,10)||0));
  const items=await db.$queryRawUnsafe(`SELECT i.id,i.title,i.imageurl,${categorySql()} AS category,COUNT(*) OVER()::int AS total
   FROM "FeedItem" i JOIN "Feed" f ON f.id=i.feedid WHERE f.accountid=$1 AND i.sourceactive=true
   AND ($2='' OR i.title ILIKE '%'||$2||'%' OR i.sku ILIKE '%'||$2||'%') AND ($3='' OR ${categorySql()}=$3)
   AND ($5='' OR f.id=$5) ORDER BY i.title,i.id LIMIT 50 OFFSET $4`,req.accountId,search,category,offset,feed);
  const categories=await db.$queryRawUnsafe(`SELECT DISTINCT ${categorySql()} AS category FROM "FeedItem" i JOIN "Feed" f ON f.id=i.feedid WHERE f.accountid=$1 AND i.sourceactive=true AND ($2='' OR f.id=$2) ORDER BY category LIMIT 500`,req.accountId,feed);
  const feeds=await db.$queryRawUnsafe('SELECT id,name FROM "Feed" WHERE accountid=$1 ORDER BY name,id',req.accountId);
  res.json({items,feeds,total:items[0]?.total || 0,categories:categories.map(r=>r.category).filter(Boolean)});
 });
 route('post','/batches',async(req,res,db)=>{
  const ids=W.validateSelection(req.body.itemIds);const key=String(req.body.requestKey || '');
  if(!/^[a-zA-Z0-9-]{16,80}$/.test(key)) throw W.fail('Identifiant de lot invalide.');
  const previous=await db.$queryRawUnsafe('SELECT id FROM visual_batches WHERE accountid=$1 AND requestkey=$2',req.accountId,key);
  if(previous.length) return res.json(previous[0]);
  const scenes=await db.$queryRawUnsafe('SELECT config FROM visual_scenes WHERE id=$1 AND accountid=$2',req.body.sceneId,req.accountId);
  if(!scenes.length) throw W.fail('Scène introuvable.',404);
  const scene=scenes[0].config;
  const items=await db.$queryRawUnsafe(`SELECT i.id,i.title,i.imageurl FROM "FeedItem" i JOIN "Feed" f ON f.id=i.feedid WHERE f.accountid=$1 AND i.id=ANY($2::text[]) AND i.sourceactive=true`,req.accountId,ids);
  if(items.length!==ids.length) throw W.fail('Certains produits ne sont plus accessibles.',409);
  if(items.some(i=>!i.imageurl)) throw W.fail('Chaque produit doit avoir une image source.');
  if(scene.mode==='ai') {const q=await W.quota(db,req.accountId);if(ids.length>q.remaining) throw W.fail(`Ce lot nécessite ${ids.length} générations ; il en reste ${q.remaining}.`,429);}
  const id=crypto.randomUUID();
  await db.$transaction(async tx=>{
   await tx.$executeRawUnsafe('INSERT INTO visual_batches(id,accountid,requestkey,scene) VALUES($1,$2,$3,$4::jsonb)',id,req.accountId,key,JSON.stringify(scene));
   for(const item of items) await tx.$executeRawUnsafe('INSERT INTO visual_results(id,batchid,itemid,title,sourceurl) VALUES($1,$2,$3,$4,$5)',crypto.randomUUID(),id,item.id,item.title,item.imageurl);
  });
  res.status(201).json({id});
 },true);
 route('get','/batches',async(req,res,db)=>res.json(await db.$queryRawUnsafe(`SELECT b.id,b.scene,b.createdat,COUNT(r.id)::int AS total,COUNT(r.id) FILTER(WHERE r.status IN ('generated','applied'))::int AS completed FROM visual_batches b LEFT JOIN visual_results r ON r.batchid=b.id WHERE b.accountid=$1 GROUP BY b.id ORDER BY b.createdat DESC LIMIT 30`,req.accountId)));
 route('get','/batches/:id',async(req,res,db)=>{
  const batch=await db.$queryRawUnsafe('SELECT * FROM visual_batches WHERE id=$1 AND accountid=$2',req.params.id,req.accountId);
  if(!batch.length) throw W.fail('Lot introuvable.',404);
  const results=await db.$queryRawUnsafe('SELECT * FROM visual_results WHERE batchid=$1 ORDER BY createdat,id',req.params.id);
  res.json({...batch[0],results:await Promise.all(results.map(async r=>({...r,preview:r.resulturl ? await sign(r.resulturl):null})))});
 });
 route('post','/batches/:id/next',async(req,res,db)=>{
  // Cross-instance claim: at most one provider call per result, never auto-retry an uncertain call.
  const batches=await db.$queryRawUnsafe('SELECT * FROM visual_batches WHERE id=$1 AND accountid=$2',req.params.id,req.accountId);
  if(!batches.length) throw W.fail('Lot introuvable.',404);
  const scene=batches[0].scene;
  const claimed=await db.$queryRawUnsafe(`UPDATE visual_results SET status='processing',startedat=NOW() WHERE id=(SELECT id FROM visual_results WHERE batchid=$1 AND status='pending' ORDER BY createdat,id LIMIT 1 FOR UPDATE SKIP LOCKED) AND status='pending' RETURNING *`,req.params.id);
  if(!claimed.length) return res.json({done:true});
  const item=claimed[0];let period=null;let result=null;
  try {
   const live=await db.$queryRawUnsafe(`SELECT i.id FROM "FeedItem" i JOIN "Feed" f ON f.id=i.feedid WHERE i.id=$1 AND f.accountid=$2 AND i.sourceactive=true AND i.imageurl=$3`,item.itemid,req.accountId,item.sourceurl);
   if(!live.length) throw W.fail('Le produit ou son image a changé. Préparez un nouveau lot.',409);
   const background=scene.asset ? (await storage.bucket(bucketName).file(scene.asset).download())[0] : null;
   if(scene.mode==='campaign') {
    const buffer=await W.compositeCampaign(background,item.sourceurl,scene.placement);
    const asset=await putAsset(req.accountId,buffer);result={url:`https://storage.googleapis.com/${bucketName}/${asset}`};
   } else {
    period=await W.reserve(db,req.accountId);
    result=await generator.generateLifestyleImage(item.sourceurl,scene.prompt,{provider:'vertex',productContext:item.title,backgroundImage:background?.toString('base64'),accountId:req.accountId,prisma:db});
   }
   if(period && result.cached) {await W.refund(db,req.accountId,period);period=null;}
   await db.$executeRawUnsafe("UPDATE visual_results SET status='generated',resulturl=$2 WHERE id=$1",item.id,result.url);
   res.json({done:false,id:item.id});
  } catch(e) {
   if(period && !result) await W.refund(db,req.accountId,period);
   await db.$executeRawUnsafe("UPDATE visual_results SET status='failed',error=$2 WHERE id=$1",item.id,e.status ? e.message:'La génération a échoué. Créez un nouveau lot pour réessayer.');
   res.status(e.status===429 ? 429 : 200).json({done:false,id:item.id,error:e.status ? e.message:'La génération a échoué.'});
  }
 },true);
 route('post','/results/:id/apply',async(req,res,db)=>{
  const target=req.body.target;if(!['primary','additional'].includes(target)) throw W.fail('Choisissez image principale ou supplémentaire.');
  await db.$transaction(async tx=>{
   const rows=await tx.$queryRawUnsafe(`SELECT r.* FROM visual_results r JOIN visual_batches b ON b.id=r.batchid WHERE r.id=$1 AND b.accountid=$2 FOR UPDATE OF r`,req.params.id,req.accountId);
   const r=rows[0];if(!r) throw W.fail('Visuel introuvable.',404);
   if(r.status==='applied') return;
   if(r.status!=='generated' || !r.resulturl) throw W.fail('Le visuel n’est pas prêt.',409);
   const items=await tx.$queryRawUnsafe(`SELECT i.* FROM "FeedItem" i JOIN "Feed" f ON f.id=i.feedid WHERE i.id=$1 AND f.accountid=$2 FOR UPDATE OF i`,r.itemid,req.accountId);
   if(!items.length) throw W.fail('Produit inaccessible.',404);
   if(target==='primary' && items[0].imageurl!==r.sourceurl) throw W.fail('L’image principale a changé depuis la génération. Ajoutez ce visuel comme image supplémentaire.',409);
   const row=items[0];
   await createRevision(tx,r.itemid,buildItemSnapshot({...row,imageUrl:row.imageurl,descriptionHtml:row.descriptionhtml,descriptionText:row.descriptiontext}), 'manual');
   const fields=typeof row.customfields==='object' && row.customfields && !Array.isArray(row.customfields) ? {...row.customfields} : {};
   const old=fields.additional_image_link;
   const links=Array.isArray(old) ? old : typeof old==='string' ? old.split(',').map(x=>x.trim()).filter(Boolean) : [];
   const previous=items[0].imageurl;
   const publicBase=(process.env.API_PUBLIC_URL || 'https://api.feedplug.com').replace(/\/$/,'');
   const publishedUrl=`${publicBase}${base}/public/${r.id}`;
   const additions=target==='primary' ? [previous] : [publishedUrl];
   fields.additional_image_link=[...new Set([...links,...additions].filter(Boolean))].join(',');
   const original=fields._visualOriginalImage || previous;
   fields._visualOriginalImage=original;
   // Preserve other attributes under a row lock; never replace them from browser state.
   await tx.$executeRawUnsafe('UPDATE "FeedItem" SET imageurl=$2,customfields=$3::jsonb,updatedat=NOW() WHERE id=$1',r.itemid,target==='primary'?publishedUrl:previous,JSON.stringify(fields));
   await tx.$executeRawUnsafe("UPDATE visual_results SET status='applied',appliedas=$2 WHERE id=$1",r.id,target);
  });
  res.json({ok:true});
 });
}
module.exports={registerVisualWorkshopRoutes};
