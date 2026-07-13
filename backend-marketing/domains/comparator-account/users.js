'use strict';
// Find-or-create d'un utilisateur conso (email vérifié par le magic-link consommé).
const crypto = require('crypto');
const { normalizeEmail } = require('./magic-link');

async function findOrCreateUser(prisma, { email, countryCode = 'FR', locale = 'fr', signupIpHash = null }) {
  const e = normalizeEmail(email);
  const existing = await prisma.$queryRawUnsafe(
    `SELECT id, email, countrycode, locale, emailverified, marketingoptin, firstname, status
     FROM "ComparatorUser" WHERE lower(email) = $1::text LIMIT 1`,
    e,
  );
  if (existing && existing[0]) {
    await prisma.$executeRawUnsafe(
      `UPDATE "ComparatorUser" SET emailverified = true, lastloginat = now(), updatedat = now() WHERE id = $1::text`,
      existing[0].id,
    );
    return { ...existing[0], created: false };
  }
  const id = crypto.randomUUID();
  const cc = /^[A-Za-z]{2}$/.test(countryCode) ? countryCode.toUpperCase() : 'FR';
  const loc = /^[a-z]{2}$/.test(locale) ? locale : 'fr';
  // Hash d'IP d'inscription (anti-fraude parrainage, migration 069) : posé UNIQUEMENT
  // à la création, jamais réécrit sur un compte existant. NULL toléré.
  const sip = signupIpHash ? String(signupIpHash) : null;
  await prisma.$executeRawUnsafe(
    `INSERT INTO "ComparatorUser" (id, email, emailverified, countrycode, locale, status, signupiphash, lastloginat, createdat, updatedat)
     VALUES ($1::text, $2::text, true, $3::text, $4::text, 'active', $5::text, now(), now(), now())`,
    id, e, cc, loc, sip,
  );
  return { id, email: e, countrycode: cc, locale: loc, emailverified: true, marketingoptin: false, firstname: null, status: 'active', created: true };
}

module.exports = { findOrCreateUser };
