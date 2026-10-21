'use strict';
// Dedicated additive migration. Run as a one-off job, never during API startup.
const fs = require('node:fs');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');
const db = new PrismaClient();
(async () => {
 try {
  const statements = fs.readFileSync(path.join(__dirname, '../prisma/migrations/080_import_support.sql'), 'utf8').replace(/--[^\n]*/g, '').split(';').filter(s => s.trim());
  await db.$transaction(async tx => {
   for (const sql of statements) await tx.$executeRawUnsafe(sql);
   await tx.$queryRawUnsafe('SELECT id,accountid,requestid,filename,filekey,status,errorcode,errorline,objectkey,expiresat,createdat FROM "ImportAttempt" LIMIT 0');
  });
  console.log('Import support migration verified');
 } catch (error) {
  console.error('Import support migration failed', error.code || 'unknown');
  process.exitCode = 1;
 } finally { await db.$disconnect(); }
})();
