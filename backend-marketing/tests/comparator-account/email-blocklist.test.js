'use strict';
const test = require('node:test');
const assert = require('node:assert');
const {
  DISPOSABLE_DOMAINS,
  isDisposableEmail,
  blockDisposableEmail,
} = require('../../domains/comparator-account/email-blocklist');

test('isDisposableEmail : true pour plusieurs domaines de la blocklist', () => {
  assert.strictEqual(isDisposableEmail('bob@mailinator.com'), true);
  assert.strictEqual(isDisposableEmail('alice@yopmail.com'), true);
  assert.strictEqual(isDisposableEmail('x@guerrillamail.com'), true);
  assert.strictEqual(isDisposableEmail('y@10minutemail.com'), true);
  assert.strictEqual(isDisposableEmail('z@temp-mail.org'), true);
});

test('isDisposableEmail : true pour un sous-domaine d’un domaine bloqué', () => {
  assert.strictEqual(isDisposableEmail('foo@sub.mailinator.com'), true);
  assert.strictEqual(isDisposableEmail('foo@a.b.yopmail.com'), true);
});

test('isDisposableEmail : false pour les fournisseurs légitimes et un domaine d’entreprise', () => {
  assert.strictEqual(isDisposableEmail('victor@gmail.com'), false);
  assert.strictEqual(isDisposableEmail('victor@outlook.com'), false);
  assert.strictEqual(isDisposableEmail('victor@proton.me'), false);
  assert.strictEqual(isDisposableEmail('victor@agence-inconnu.fr'), false);
  // Un domaine qui contient le nom mais n'est pas un sous-domaine ne matche pas.
  assert.strictEqual(isDisposableEmail('victor@notmailinator.com'), false);
});

test('isDisposableEmail : insensible à la casse et aux espaces', () => {
  assert.strictEqual(isDisposableEmail('  BOB@MailInator.COM  '), true);
  assert.strictEqual(isDisposableEmail('Alice@YOPMAIL.com'), true);
});

test('isDisposableEmail : false sans @ / entrée vide (ne juge pas la validité)', () => {
  assert.strictEqual(isDisposableEmail('pas-un-email'), false);
  assert.strictEqual(isDisposableEmail(''), false);
  assert.strictEqual(isDisposableEmail(null), false);
  assert.strictEqual(isDisposableEmail(undefined), false);
  assert.strictEqual(isDisposableEmail('bob@'), false);
});

test('isDisposableEmail : prend en compte DISPOSABLE_EMAIL_EXTRA (env)', () => {
  const prev = process.env.DISPOSABLE_EMAIL_EXTRA;
  process.env.DISPOSABLE_EMAIL_EXTRA = 'jetable-perso.com , Autre-Domaine.NET';
  assert.strictEqual(isDisposableEmail('a@jetable-perso.com'), true);
  assert.strictEqual(isDisposableEmail('a@autre-domaine.net'), true);       // normalisé (casse)
  assert.strictEqual(isDisposableEmail('a@sub.jetable-perso.com'), true);   // sous-domaine extra
  assert.strictEqual(isDisposableEmail('a@gmail.com'), false);
  if (prev !== undefined) process.env.DISPOSABLE_EMAIL_EXTRA = prev; else delete process.env.DISPOSABLE_EMAIL_EXTRA;
});

test('blockDisposableEmail : actif par défaut (ON), désactivable via env', () => {
  const prev = process.env.BLOCK_DISPOSABLE_EMAIL;
  delete process.env.BLOCK_DISPOSABLE_EMAIL;
  assert.strictEqual(blockDisposableEmail(), true); // défaut ON
  process.env.BLOCK_DISPOSABLE_EMAIL = 'false';
  assert.strictEqual(blockDisposableEmail(), false);
  process.env.BLOCK_DISPOSABLE_EMAIL = 'true';
  assert.strictEqual(blockDisposableEmail(), true);
  process.env.BLOCK_DISPOSABLE_EMAIL = '1';
  assert.strictEqual(blockDisposableEmail(), true);
  process.env.BLOCK_DISPOSABLE_EMAIL = 'off';
  assert.strictEqual(blockDisposableEmail(), false);
  if (prev !== undefined) process.env.BLOCK_DISPOSABLE_EMAIL = prev; else delete process.env.BLOCK_DISPOSABLE_EMAIL;
});

test('blocklist : curatée, non vide, entièrement en minuscules', () => {
  assert.ok(DISPOSABLE_DOMAINS instanceof Set);
  assert.ok(DISPOSABLE_DOMAINS.size >= 40);
  for (const d of DISPOSABLE_DOMAINS) {
    assert.strictEqual(d, d.toLowerCase(), `domaine non minuscule: ${d}`);
    assert.ok(d.includes('.'), `domaine sans TLD: ${d}`);
  }
});
