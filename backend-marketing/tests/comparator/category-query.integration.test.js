'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { getCategoryProducts } = require('../../routes/comparateur');
const url = process.env.COMPARATOR_TEST_DATABASE_URL;

test('category SQL: account/country/approval, merchant threshold and stable paging', { skip: !url }, async () => {
  const { PrismaClient } = require('@prisma/client');
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    await db.$transaction(async (tx) => {
      // Temporary tables shadow real tables and disappear with this connection.
      for (const sql of [
        'CREATE TEMP TABLE "Account" (id text, comparatoroptin boolean)',
        'CREATE TEMP TABLE "ProductGroup" (id text, accountid text, canonicaltitle text, brand text, imageurl text)',
        'CREATE TEMP TABLE "ProductGroupCategory" (groupid text PRIMARY KEY, categoryid text)',
        'CREATE TEMP TABLE "Feed" (id text, sourceid text, accountid text)',
        'CREATE TEMP TABLE "FeedSource" (id text, approvalstatus text, countrycode text)',
        'CREATE TEMP TABLE "FeedItem" (groupid text, feedid text, price double precision, currency text, customfields jsonb)',
        `INSERT INTO "Account" VALUES ('comparator',false),('private',false),('optin',true)`,
        `INSERT INTO "ProductGroup" SELECT id, account, id, NULL, NULL FROM (VALUES ('a','comparator'),('b','comparator'),('c','comparator'),('other','comparator'),('private','private')) x(id,account)`,
        `INSERT INTO "ProductGroupCategory" VALUES ('a','mode'),('b','mode'),('c','mode'),('other','sport'),('private','mode')`,
        `INSERT INTO "FeedSource" VALUES ('s1','approved','FR'),('s2','approved','FR'),('gb','approved','GB'),('denied','rejected','FR')`,
        `INSERT INTO "Feed" VALUES ('f1','s1','comparator'),('f2','s2','comparator'),('fgb','gb','comparator'),('bad','denied','comparator'),('private','s1','private'),('opt','s2','optin')`,
        `INSERT INTO "FeedItem" VALUES ('a','f1',10,'EUR','{}'),('a','f2',20,'EUR','{}'),('a','bad',1,'EUR','{}'),('a','private',2,'EUR','{}'),('a','fgb',3,'GBP','{}'),('b','f1',10,'EUR','{}'),('b','f2',20,'EUR','{}'),('c','opt',30,'EUR','{}'),('other','f1',1,'EUR','{}'),('private','f1',1,'EUR','{}'),('a','f1',0,'EUR','{}')`,
      ]) await tx.$executeRawUnsafe(sql);
      const opts = { country: 'FR', categoryId: 'mode', limit: 24, offset: 0, minMerchants: 1 };
      const result = await getCategoryProducts(tx, 'comparator', opts);
      assert.deepEqual(result.items.map(x => [x.id,x.lowestPrice,x.merchantCount]), [['a',10,2],['b',10,2],['c',30,1]]);
      assert.equal(result.total, 3);
      const page = await getCategoryProducts(tx, 'comparator', { ...opts, limit: 1, offset: 1 });
      assert.equal(page.items[0].id, 'b'); assert.equal(page.total, 3);
      const strict = await getCategoryProducts(tx, 'comparator', { ...opts, minMerchants: 2 });
      assert.equal(strict.total, 2);
      const gb = await getCategoryProducts(tx, 'comparator', { ...opts, country: 'GB' });
      assert.deepEqual(gb.items.map(x => [x.id,x.lowestPrice,x.currency]), [['a',3,'GBP']]);
      assert.deepEqual(await getCategoryProducts(tx, 'comparator', { ...opts, categoryId: 'empty' }), { items: [], total: 0 });
    }, { timeout: 20000 });
  } finally { await db.$disconnect(); }
});
