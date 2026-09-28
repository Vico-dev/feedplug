'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeStoredPasswordHash } = require('../../routes/auth');

test('normalise un hash de mot de passe renvoyé comme Buffer par PostgreSQL', () => {
  const hash = '$2a$12$abcdefghijklmnopqrstuv0123456789012345678901234567890';
  assert.equal(normalizeStoredPasswordHash(Buffer.from(hash, 'utf8')), hash);
});

test('normalise aussi la forme JSON sérialisée d’un Buffer', () => {
  const hash = '$2a$12$abcdefghijklmnopqrstuv0123456789012345678901234567890';
  assert.equal(normalizeStoredPasswordHash(Buffer.from(hash).toJSON()), hash);
});

test('refuse une valeur de mot de passe inattendue', () => {
  assert.equal(normalizeStoredPasswordHash({ hash: 'secret' }), null);
  assert.equal(normalizeStoredPasswordHash(null), null);
});
