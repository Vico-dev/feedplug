'use strict';
// Anti-fraude (couche n°2) : blocage des fournisseurs d'e-mails jetables.
// Objectif — renchérir le farming de comptes conso (parrainage/cashback) en
// refusant les demandes de magic-link depuis des domaines jetables connus.
// PUR : ne juge pas la validité d'un e-mail, seulement son caractère jetable.

// Blocklist curatée (minuscules). Domaines de fournisseurs d'e-mails jetables
// réputés. Le match couvre le domaine exact ET ses sous-domaines (cf. isDisposableEmail).
const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
  'guerrillamail.com',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamail.biz',
  'guerrillamailblock.com',
  'sharklasers.com',
  'grr.la',
  'spam4.me',
  '10minutemail.com',
  '10minutemail.net',
  '20minutemail.com',
  'temp-mail.org',
  'tempmail.com',
  'tempmail.net',
  'tempmailo.com',
  'tempr.email',
  'tmpmail.org',
  'tmpmail.net',
  'trashmail.com',
  'trashmail.de',
  'trashmail.net',
  'getnada.com',
  'nada.email',
  'dispostable.com',
  'maildrop.cc',
  'mailnesia.com',
  'throwawaymail.com',
  'throwaway.email',
  'fakeinbox.com',
  'mohmal.com',
  'moakt.com',
  'moakt.cc',
  'emailondeck.com',
  'mailcatch.com',
  'discard.email',
  'discardmail.com',
  'maileater.com',
  'inboxbear.com',
  'mailexpire.com',
  'mytemp.email',
  'mintemail.com',
  'spamgourmet.com',
  'jetable.org',
  'mailtemp.net',
  'burnermail.io',
  'fakemail.net',
  'incognitomail.com',
  'mailforspam.com',
  'spambox.us',
  'trbvm.com',
  'anonbox.net',
  'getairmail.com',
  'wegwerfmail.de',
  'einrot.com',
  'harakirimail.com',
]);

/** Découpe un env CSV en domaines normalisés (minuscules, sans espaces). */
function parseExtraDomains() {
  const raw = process.env.DISPOSABLE_EMAIL_EXTRA;
  if (raw == null || String(raw).trim() === '') return [];
  return String(raw)
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter((d) => d.length > 0);
}

/**
 * true si l'e-mail provient d'un fournisseur jetable connu. PUR.
 * - normalise (trim/lowercase), extrait le domaine après le dernier `@` ;
 * - match si le domaine est dans la blocklist (ou l'extra env) OU en est un
 *   sous-domaine (ex. `foo.mailinator.com`) ;
 * - retourne false si pas de `@` / domaine absent (ne juge pas la validité).
 */
function isDisposableEmail(email) {
  const e = String(email == null ? '' : email).trim().toLowerCase();
  const at = e.lastIndexOf('@');
  if (at < 0) return false;
  const domain = e.slice(at + 1);
  if (!domain) return false;

  const blocked = [...DISPOSABLE_DOMAINS, ...parseExtraDomains()];
  for (const bad of blocked) {
    if (domain === bad || domain.endsWith('.' + bad)) return true;
  }
  return false;
}

/**
 * true si le blocage des e-mails jetables est actif. Lit BLOCK_DISPOSABLE_EMAIL.
 * Défaut true (ON) — même convention de parsing true/1/yes/on que le reste du repo.
 */
function blockDisposableEmail() {
  const raw = process.env.BLOCK_DISPOSABLE_EMAIL;
  if (raw == null || String(raw).trim() === '') return true;
  const v = String(raw).trim().toLowerCase();
  return v === 'true' || v === '1' || v === 'yes' || v === 'on';
}

module.exports = {
  DISPOSABLE_DOMAINS,
  isDisposableEmail,
  blockDisposableEmail,
};
