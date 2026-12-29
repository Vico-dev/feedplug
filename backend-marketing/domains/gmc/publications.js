'use strict';

const { createHash, randomUUID } = require('node:crypto');

const PUBLICATION_TIMEOUT_MS = 12 * 60_000;

function publicationKeys({ accountId, feedId, destinationId, merchantId, contentLanguage, feedLabel }) {
  const lease = JSON.stringify([merchantId, contentLanguage, feedLabel]);
  const scope = createHash('sha256').update(JSON.stringify([lease, accountId, feedId, destinationId || ''])).digest('hex');
  return { lease, scope, displayName: `FeedPlug ${scope.slice(0, 20)}` };
}

function productPath(contentLanguage, feedLabel, offerId) {
  return Buffer.from(`${contentLanguage}~${feedLabel}~${offerId}`).toString('base64url');
}

function createPublicationStore(prisma, scope) {
  return {
    async lock(key) {
      const owner = randomUUID();
      const [row] = await prisma.$queryRawUnsafe(`
        INSERT INTO gmc_push_leases (leasekey, owner, expiresat) VALUES ($1,$2,NOW() + INTERVAL '20 minutes')
        ON CONFLICT (leasekey) DO UPDATE SET owner = EXCLUDED.owner, expiresat = EXCLUDED.expiresat
        WHERE gmc_push_leases.expiresat < NOW() RETURNING owner
      `, key, owner);
      return row?.owner || null;
    },
    async release(key, owner) {
      await prisma.$executeRawUnsafe('DELETE FROM gmc_push_leases WHERE leasekey = $1 AND owner = $2', key, owner);
    },
    async source() {
      const [row] = await prisma.$queryRawUnsafe('SELECT datasource FROM gmc_publication_scopes WHERE scopekey = $1', scope.scope);
      return row?.datasource || null;
    },
    async saveSource(dataSource) {
      await prisma.$executeRawUnsafe('INSERT INTO gmc_publication_scopes (scopekey, datasource) VALUES ($1,$2)', scope.scope, dataSource);
    },
    async offers() {
      return prisma.$queryRawUnsafe('SELECT offerid, confirmed FROM gmc_publications WHERE scopekey = $1', scope.scope);
    },
    async hasPublication(offerId) {
      const [row] = await prisma.$queryRawUnsafe(`
        SELECT EXISTS (SELECT 1 FROM gmc_publications
          WHERE merchantid = $1 AND contentlanguage = $2 AND feedlabel = $3 AND offerid = $4) AS tracked
      `, scope.merchantId, scope.contentLanguage, scope.feedLabel, offerId);
      return row?.tracked === true;
    },
    async isManagedSource(dataSource) {
      const [row] = await prisma.$queryRawUnsafe(
        'SELECT EXISTS (SELECT 1 FROM gmc_publication_scopes WHERE datasource = $1) AS tracked', dataSource,
      );
      return row?.tracked === true;
    },
    async reserve(offerId) {
      const rows = await prisma.$queryRawUnsafe(`
        INSERT INTO gmc_publications (merchantid, contentlanguage, feedlabel, offerid, scopekey)
        VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT DO NOTHING RETURNING offerid
      `, scope.merchantId, scope.contentLanguage, scope.feedLabel, offerId, scope.scope);
      return rows.length > 0;
    },
    async confirm(offerId) {
      await prisma.$executeRawUnsafe('UPDATE gmc_publications SET confirmed = TRUE WHERE scopekey = $1 AND offerid = $2', scope.scope, offerId);
    },
    async forget(offerId) {
      await prisma.$executeRawUnsafe('DELETE FROM gmc_publications WHERE scopekey = $1 AND offerid = $2', scope.scope, offerId);
    },
  };
}

module.exports = { createPublicationStore, publicationKeys, productPath, PUBLICATION_TIMEOUT_MS };
