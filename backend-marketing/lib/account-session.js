'use strict';

const ACCOUNT_ROLES = new Set(['OWNER', 'MANAGER', 'AGENCY', 'VIEWER']);
const WRITE_AREAS = /^\/api\/v1\/(?:account|ingestion|enrichment|optimization|rules|platforms|markets|connectors|onboarding|performance|embedded|visual-workshop|ab-tests|scoring-canaux)(?:\/|$)/;
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const READ_ONLY_POSTS = new Set([
  '/api/v1/enrichment/filter-items',
  '/api/v1/enrichment/proxy-image',
  '/api/v1/enrichment/scores',
  '/api/v1/enrichment/sign-lifestyle-url',
  '/api/v1/rules/preview',
  '/api/v1/ab-tests/preconditions',
]);

async function loadAccountSession(prisma, token) {
  if (!token?.id || !token.accountId || typeof token.iat !== 'number') return null;
  const [member] = await prisma.$queryRawUnsafe(
    `SELECT u.id, u.accountid, u.email, u.role, u.status, u.passwordchangedat,
            EXISTS (SELECT 1 FROM "RevokedJti" WHERE jti = $3::text AND expiresat > NOW()) AS revoked
     FROM "User" u WHERE u.id = $1::text AND u.accountid = $2::text`,
    token.id, token.accountId, token.jti || null
  );
  if (!member || member.revoked || member.status !== 'ACTIVE' || !ACCOUNT_ROLES.has(member.role)) return null;
  if (member.passwordchangedat && token.iat < Math.floor(new Date(member.passwordchangedat).getTime() / 1000)) return null;
  return { ...token, email: member.email, role: member.role, accountId: member.accountid };
}

function canUseAccountRoute({ method, originalUrl, path }, user) {
  const pathName = (originalUrl || path || '').split('?')[0].replace(/\/+$/, '').toLowerCase();
  if (/^\/api\/v1\/billing(?:\/|$)/.test(pathName)) {
    return user.role === 'OWNER' || (user.authSource === 'shopify_session' && pathName.startsWith('/api/v1/billing/shopify/'));
  }
  if (method === 'PUT' && pathName === '/api/v1/account/comparator-optin') return user.role === 'OWNER';
  if (user.role !== 'VIEWER') return true;
  if (method === 'POST' && READ_ONLY_POSTS.has(pathName)) return true;
  if (READ_METHODS.has(method)) {
    return !/^\/api\/v1\/platforms\/(?:gmc|amazon|google-ads)\/(?:auth-url|connect|connect-init)$/.test(pathName);
  }
  return !WRITE_AREAS.test(pathName) && pathName !== '/api/v1/accounts';
}

module.exports = { loadAccountSession, canUseAccountRoute };
