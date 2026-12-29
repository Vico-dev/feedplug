const crypto = require('node:crypto');
const { hashAuthActionToken } = require('./security');

const REGISTRATION_LINK_LIFETIME_MS = 24 * 60 * 60 * 1000;

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function isValidEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isActiveUser(user) {
  return Boolean(user && (user.status == null || user.status === 'ACTIVE'));
}

function isGoogleMailboxAuthoritative({ email, hd }) {
  return normalizeEmail(email).endsWith('@gmail.com') || (typeof hd === 'string' && hd.length > 0);
}

function isUniqueConflict(error) {
  return error?.code === 'P2002' || error?.code === '23505' || error?.meta?.code === '23505';
}

async function requestRegistration(prisma, email) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashAuthActionToken(token);
  const expiry = new Date(Date.now() + REGISTRATION_LINK_LIFETIME_MS);

  await prisma.$executeRaw`
    DELETE FROM "PendingRegistration" WHERE email IN (
      SELECT email FROM "PendingRegistration" WHERE expiresat <= NOW() ORDER BY expiresat LIMIT 100
    ) AND expiresat <= NOW()
  `;
  const rows = await prisma.$queryRaw`
    INSERT INTO "PendingRegistration" (email, tokenhash, expiresat)
    SELECT ${email}::text, ${tokenHash}::text, ${expiry}::timestamptz
    WHERE NOT EXISTS (SELECT 1 FROM "User" WHERE lower(email) = ${email}::text)
    ON CONFLICT (email) DO UPDATE
      SET tokenhash = EXCLUDED.tokenhash, expiresat = EXCLUDED.expiresat, requestedat = NOW()
    WHERE "PendingRegistration".requestedat <= NOW() - INTERVAL '60 seconds'
    RETURNING email
  `;
  return rows.length ? { token, tokenHash } : null;
}

async function revokeRegistrationRequest(prisma, email, tokenHash) {
  await prisma.$executeRaw`
    DELETE FROM "PendingRegistration" WHERE email = ${email}::text AND tokenhash = ${tokenHash}::text
  `;
}

async function consumeRegistrationRequest(prisma, tokenHash) {
  const rows = await prisma.$queryRaw`
    DELETE FROM "PendingRegistration"
    WHERE tokenhash = ${tokenHash}::text AND expiresat > NOW()
    RETURNING email
  `;
  return rows[0]?.email || null;
}

async function findAccountEmail(prisma, email) {
  const rows = await prisma.$queryRaw`
    SELECT id, provider, providerid, password, status, emailverifiedat FROM "User"
    WHERE lower(email) = ${email}::text LIMIT 2
  `;
  return { account: rows.length === 1 ? rows[0] : null, emailInUse: rows.length > 0 };
}

async function findGoogleSubject(prisma, googleId) {
  const rows = await prisma.$queryRaw`
    SELECT id FROM "User"
    WHERE providerid = ${googleId}::text
      AND (provider = 'google' OR (provider = 'local' AND emailverifiedat IS NOT NULL))
    LIMIT 2
  `;
  return rows.length === 1 ? rows[0].id : null;
}

async function linkGoogleSubject(prisma, { userId, googleId, passwordHash }) {
  return prisma.$executeRaw`
    UPDATE "User" SET providerid = ${googleId}::text, updatedat = NOW()
    WHERE id = ${userId}::text AND provider = 'local' AND providerid IS NULL
      AND emailverifiedat IS NOT NULL AND status = 'ACTIVE' AND password = ${passwordHash}::text
  `;
}

async function createVerifiedAccount(prisma, { email, passwordHash, firstName, lastName, accountName, googleId = null }) {
  const accountId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const trialEndsAt = new Date();
  trialEndsAt.setDate(trialEndsAt.getDate() + 30);
  const provider = googleId ? 'google' : 'local';
  await prisma.$executeRaw`
    INSERT INTO "Account" (id, name, plan, email, trialendsat, createdat, updatedat)
    VALUES (${accountId}::text, ${accountName}::text, 'STARTER', ${email}::text, ${trialEndsAt}, NOW(), NOW())
  `;
  await prisma.$executeRaw`
    INSERT INTO "User" (
      id, email, password, firstname, lastname, role, accountid, provider, providerid,
      emailverifiedat, status, createdat, updatedat
    )
    VALUES (
      ${userId}::text, ${email}::text, ${passwordHash}::text, ${firstName}::text, ${lastName}::text,
      'OWNER', ${accountId}::text, ${provider}::text, ${googleId}::text, NOW(), 'ACTIVE', NOW(), NOW()
    )
  `;
  return {
    id: userId,
    email,
    firstname: firstName,
    lastname: lastName,
    role: 'OWNER',
    accountid: accountId,
    accountname: accountName,
    accountplan: 'STARTER',
    trialendsat: trialEndsAt,
    status: 'ACTIVE',
  };
}

module.exports = {
  normalizeEmail,
  isValidEmail,
  isActiveUser,
  isGoogleMailboxAuthoritative,
  isUniqueConflict,
  requestRegistration,
  revokeRegistrationRequest,
  consumeRegistrationRequest,
  findAccountEmail,
  findGoogleSubject,
  linkGoogleSubject,
  createVerifiedAccount,
};
