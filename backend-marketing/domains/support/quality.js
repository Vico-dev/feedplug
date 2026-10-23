'use strict';
// Normalized server routes/codes only. CSV failures already in ImportAttempt are
// excluded from SupportEvent to avoid counting the same request twice.
const EVENTS = `WITH events AS (
 SELECT e.accountid,e.createdat,e.route,COALESCE(e.httpstatus::text,e.kind) AS code,e.kind AS source,
 md5(e.kind||':'||COALESCE(e.route,'application')||':'||COALESCE(e.httpstatus::text,'')) AS key,
 false AS analyzedlater
 FROM "SupportEvent" e WHERE e.kind IN ('api_error','browser_error')
 AND e.createdat >= NOW()-($1::int*2)*INTERVAL '1 day'
 AND NOT EXISTS (SELECT 1 FROM "ImportAttempt" a WHERE a.accountid=e.accountid AND a.requestid=e.requestid AND a.status='rejected')
 UNION ALL
 SELECT a.accountid,a.createdat,'/api/v1/ingestion/upload-csv',COALESCE(a.errorcode,'INVALID_CSV'),'csv',
 md5('csv:'||COALESCE(a.errorcode,'INVALID_CSV')),
 EXISTS (SELECT 1 FROM "ImportAttempt" b WHERE b.accountid=a.accountid AND b.filekey=a.filekey AND b.status='analyzed' AND b.createdat>a.createdat AND b.createdat<=a.createdat+INTERVAL '7 days')
 FROM "ImportAttempt" a WHERE a.status='rejected' AND a.createdat>=NOW()-($1::int*2)*INTERVAL '1 day'
) `;
function describeIssue(row) {
 const route=row.route || ''; const code=Number(row.code);
 const area= row.source==='csv'||route.includes('/ingestion/') ? 'Imports' : route.includes('/connectors/') ? 'Boutiques' : /enrichment|optimization|visual/.test(route) ? 'Images et optimisation IA' : 'Application';
 const title=row.source==='csv' ? 'Fichier CSV refusé' : row.source==='browser_error' ? 'Erreur d’affichage' : code>=500 ? 'Erreur serveur' : code===429 ? 'Limite atteinte' : code===401 ? 'Session invalide ou expirée' : code===403 ? 'Action non autorisée' : 'Requête refusée';
 const nextStep=row.source==='csv' ? 'Examiner un fichier refusé et vérifier que le message aide à corriger le format.' : code>=500 ? 'Examiner les références techniques des comptes touchés pour identifier la cause.' : code===429 ? 'Vérifier les limites et l’explication affichée avant une nouvelle tentative.' : 'Reproduire l’action et vérifier le message ainsi que la possibilité de réessayer.';
 return {...row,area,title,nextStep};
}
function registerQualityRoutes(app,{authenticateToken,requireStaffAccess,getPrisma,getPrismaReady}) {
 const days=req=>req.query.days==='7'?7:30;
 app.get('/api/v1/admin/quality',authenticateToken,requireStaffAccess,async(req,res)=>{
  if(!getPrismaReady())return res.status(503).json({message:'Suivi indisponible.'});
  try {
   const rows=await getPrisma().$queryRawUnsafe(EVENTS+`SELECT key,route,code,source,
    COUNT(*) FILTER(WHERE createdat>=NOW()-$1::int*INTERVAL '1 day')::int AS occurrences,
    COUNT(DISTINCT accountid) FILTER(WHERE createdat>=NOW()-$1::int*INTERVAL '1 day')::int AS accounts,
    COUNT(DISTINCT accountid) FILTER(WHERE createdat<NOW()-$1::int*INTERVAL '1 day')::int AS previousaccounts,
    COUNT(DISTINCT accountid) FILTER(WHERE analyzedlater AND createdat>=NOW()-$1::int*INTERVAL '1 day')::int AS analyzedaccounts,
    MIN(createdat) AS firstseen,MAX(createdat) AS lastseen
    FROM events GROUP BY key,route,code,source
    HAVING COUNT(*) FILTER(WHERE createdat>=NOW()-$1::int*INTERVAL '1 day')>0
    ORDER BY accounts DESC,occurrences DESC,key LIMIT 50`,days(req));
   res.setHeader('Cache-Control','no-store');res.json({days:days(req),issues:rows.map(describeIssue),limit:50});
  }catch{res.status(503).json({message:'Impossible de charger la qualité produit.'});}
 });
 app.get('/api/v1/admin/quality/:key/accounts',authenticateToken,requireStaffAccess,async(req,res)=>{
  if(!/^[a-f0-9]{32}$/.test(req.params.key))return res.status(400).json({message:'Problème invalide.'});
  if(!getPrismaReady())return res.status(503).json({message:'Suivi indisponible.'});
  try {
   const accounts=await getPrisma().$queryRawUnsafe(EVENTS+`SELECT a.id,a.name,COUNT(*)::int AS occurrences,MAX(e.createdat) AS lastseen
    FROM events e JOIN "Account" a ON a.id=e.accountid
    WHERE e.key=$2 AND e.createdat>=NOW()-$1::int*INTERVAL '1 day'
    GROUP BY a.id,a.name ORDER BY occurrences DESC,a.id LIMIT 50`,days(req),req.params.key);
   res.setHeader('Cache-Control','no-store');res.json({accounts,limit:50});
  }catch{res.status(503).json({message:'Comptes indisponibles.'});}
 });
}
module.exports={registerQualityRoutes,EVENTS,describeIssue};
