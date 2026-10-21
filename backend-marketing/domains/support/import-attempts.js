'use strict';
const { randomUUID, createHash } = require('crypto');
const RETENTION_MS = 7 * 86400000;
function fileIdentity(name) {
 const filename = String(name || 'catalogue.csv').split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f]/g, '').slice(0, 200) || 'catalogue.csv';
 return { filename, filekey: createHash('sha256').update(filename.normalize('NFC').toLowerCase()).digest('hex') };
}
function createImportSupport({ getPrisma, storage, bucketName, now = () => Date.now(), warn = () => {} }) {
 return {
  async record({ accountId, requestId, file, error }) {
   if (!accountId || !file?.buffer) return;
   const id = randomUUID(); const { filename, filekey } = fileIdentity(file.originalname);
   let objectkey = null; let expiresat = null;
   try {
    const db = getPrisma(); if (!db) return;
    // Fail closed: never fall back to the public product-image bucket.
    if (error && bucketName) {
     try {
     const bucket = storage.bucket(bucketName);
     const [metadata] = await bucket.getMetadata();
     if (metadata.iamConfiguration?.publicAccessPrevention !== 'enforced' || !metadata.iamConfiguration?.uniformBucketLevelAccess?.enabled || !(metadata.lifecycle?.rule || []).some(r => r.action?.type === 'Delete' && r.condition?.age <= 7 && Object.keys(r.condition).length === 1)) {
      throw new Error('Private retention bucket is not configured');
     }
     objectkey = `rejected/${id}.csv`; expiresat = new Date(now() + RETENTION_MS);
     await bucket.file(objectkey).save(file.buffer, { resumable:false, metadata:{ contentType:'application/octet-stream', cacheControl:'no-store' } });
     } catch { objectkey = null; expiresat = null; warn('Rejected file retention unavailable'); }
    }
    await db.$executeRawUnsafe(`INSERT INTO "ImportAttempt" (id,accountid,requestid,filename,filekey,status,errorcode,errorline,objectkey,expiresat)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,id,accountId,requestId || null,filename,filekey,error ? 'rejected':'analyzed',error?.code || null,Number.isSafeInteger(error?.lines) ? error.lines:null,objectkey,expiresat);
   } catch {
    // File persistence must not prevent import or reveal CSV contents in logs.
    warn('Import support recording unavailable');
   }
  },
  async download(accountId, id) {
   const rows = await getPrisma().$queryRawUnsafe(`SELECT objectkey FROM "ImportAttempt" WHERE id=$1 AND accountid=$2 AND expiresat>NOW() AND objectkey IS NOT NULL`,id,accountId);
   if (!rows.length || !bucketName) return null;
   const [buffer] = await storage.bucket(bucketName).file(rows[0].objectkey).download();
   return buffer;
  },
 };
}
module.exports = { createImportSupport, fileIdentity };
