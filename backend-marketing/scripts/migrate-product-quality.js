'use strict';
// One-off deployment job. Concurrent indexes avoid blocking customer writes.
const fs = require('node:fs');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');
const db = new PrismaClient();
(async () => {
 try {
  const statements = fs.readFileSync(path.join(__dirname, '../prisma/migrations/081_product_quality_indexes.sql'), 'utf8')
   .replace(/--[^\n]*/g, '').split(';').filter(s => s.trim());
  for (const sql of statements) await db.$executeRawUnsafe(sql.replace('CREATE INDEX IF NOT EXISTS', 'CREATE INDEX CONCURRENTLY IF NOT EXISTS'));
  const rows = await db.$queryRawUnsafe(`SELECT c.relname,i.indisvalid FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname=current_schema() AND c.relname IN ('support_event_quality_date','import_attempt_rejected_date','import_attempt_request')`);
  if (rows.length !== 3 || rows.some(row => !row.indisvalid)) throw new Error('Indexes not valid');
  console.log('Product quality indexes verified');
 } catch (error) {
  console.error('Product quality migration failed', error.code || 'verification failed');
  process.exitCode = 1;
 } finally { await db.$disconnect(); }
})();
