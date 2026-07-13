'use strict';

/**
 * domains/comparator-account/referrals.js
 *
 * Parrainage conso + déblocage du retrait cashback.
 *
 * Règle produit (cf. migration 067) :
 *   - Le cashback s'accumule dès le jour 1 ; seul le cashback VALIDÉ est retirable.
 *   - Le retrait est verrouillé jusqu'à l'une des deux voies :
 *       (a) ouverture globale au lancement  → flag env CASHBACK_WITHDRAWALS_OPEN
 *       (b) déblocage anticipé              → >= REFERRALS_REQUIRED filleuls confirmés
 *   - « Filleul confirmé » = compte conso créé via le code du parrain (email vérifié,
 *     ce qui est garanti par le flux magic-link). L'auto-parrainage est bloqué.
 *
 * Le parrainage NE FINANCE PAS le cashback (seules les commissions AWIN le font) :
 * c'est un accélérateur d'accès + un levier de croissance, jamais une condition
 * suspendant de l'argent déjà gagné (la voie « lancement » garantit l'accès à tous).
 *
 * Fonctions pures exportées pour test ; les fonctions DB prennent `prisma`.
 */

const crypto = require('crypto');

const REFERRALS_REQUIRED = 5;
const CODE_LENGTH = 8;
// Alphabet sans caractères ambigus (pas de 0/O/1/I/L) — codes dictés/partagés à l'oral.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Formate un code de parrainage à partir d'octets aléatoires. PUR. */
function formatReferralCode(bytes) {
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    const b = bytes[i % bytes.length];
    out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  }
  return out;
}

/** Génère un nouveau code aléatoire. (Non pur : entropie.) */
function generateReferralCode() {
  return formatReferralCode(crypto.randomBytes(CODE_LENGTH));
}

/** Normalise un code fourni par l'utilisateur (lien ?ref=). PUR. Retourne '' si invalide. */
function normalizeRefCode(raw) {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length < 4 || s.length > 16) return '';
  return s;
}

function envFlag(name, defaultValue) {
  const raw = process.env[name];
  if (raw == null || String(raw).trim() === '') return defaultValue;
  const v = String(raw).trim().toLowerCase();
  return v === 'true' || v === '1' || v === 'yes' || v === 'on';
}

/** true si les retraits sont globalement ouverts (lancement officiel). Lit l'env. */
function isWithdrawalsOpen() {
  return envFlag('CASHBACK_WITHDRAWALS_OPEN', false);
}

/**
 * Anti-fraude : true si un filleul ne compte QUE s'il a réellement utilisé le produit
 * (≥ 1 clic sortant authentifié). Défaut true — rend le farming d'emails jetables
 * bien plus coûteux (il faut se connecter ET cliquer par faux compte).
 */
function referralRequireClick() {
  return envFlag('REFERRAL_REQUIRE_CLICK', true);
}

/**
 * Anti-fraude (couche n°1) : true si un filleul inscrit depuis la MÊME IP que son
 * parrain ne compte pas comme QUALIFIÉ (auto-farming depuis un seul poste).
 * Défaut true. NULL-safe : ne joue que sur une égalité réelle de hash non-nuls
 * (compromis assumé : possibles faux positifs sur foyers / NAT partagés).
 */
function referralBlockSameIp() {
  return envFlag('REFERRAL_BLOCK_SAME_IP', true);
}

/**
 * Parse/valide un cap numérique d'env. PUR.
 * Règle : toute valeur <= 0, non finie ou non numérique => 0 (= cap DÉSACTIVÉ / illimité).
 * Les valeurs positives sont tronquées à l'entier inférieur (Math.floor).
 */
function parseCap(raw, defaultValue) {
  if (raw == null || String(raw).trim() === '') {
    const d = Number(defaultValue);
    return Number.isFinite(d) && d > 0 ? Math.floor(d) : 0;
  }
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n) || n <= 0) return 0; // désactivé
  return Math.floor(n);
}

/**
 * Anti-fraude (couche n°3) : nombre MAX de filleuls qu'un même code parrain peut
 * recruter sur une fenêtre glissante de 24 h. Défaut 10 (large, non gênant en usage
 * légitime). Une valeur <= 0 / non numérique => 0 = DÉSACTIVÉ (aucun cap, illimité).
 * Lit REFERRAL_MAX_ATTRIBUTIONS_PER_DAY.
 */
function referralMaxAttributionsPerDay() {
  return parseCap(process.env.REFERRAL_MAX_ATTRIBUTIONS_PER_DAY, 10);
}

/**
 * Calcule l'état de déblocage du retrait. PUR.
 * @returns { unlocked, reason: 'launch'|'referrals'|null, remaining }
 * `remaining` = nombre de filleuls encore nécessaires pour le déblocage anticipé.
 */
function computeUnlock({ launched, confirmedCount = 0, unlockedAt = null, required = REFERRALS_REQUIRED } = {}) {
  const remaining = Math.max(0, required - (Number(confirmedCount) || 0));
  if (launched) return { unlocked: true, reason: 'launch', remaining };
  if (unlockedAt || (Number(confirmedCount) || 0) >= required) {
    return { unlocked: true, reason: 'referrals', remaining: 0 };
  }
  return { unlocked: false, reason: null, remaining };
}

/**
 * Garantit qu'un user possède un code de parrainage ; le crée sinon (retry sur collision).
 * Retourne le code.
 */
async function ensureReferralCode(prisma, userId) {
  const existing = await prisma.$queryRawUnsafe(
    `SELECT referralcode FROM "ComparatorUser" WHERE id = $1::text LIMIT 1`, userId,
  );
  if (existing && existing[0] && existing[0].referralcode) return existing[0].referralcode;

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateReferralCode();
    try {
      const rows = await prisma.$queryRawUnsafe(
        `UPDATE "ComparatorUser" SET referralcode = $1::text, updatedat = now()
         WHERE id = $2::text AND referralcode IS NULL
         RETURNING referralcode`,
        code, userId,
      );
      if (rows && rows[0]) return rows[0].referralcode;
      // referralcode déjà posé entre-temps (course) → relire.
      const reread = await prisma.$queryRawUnsafe(
        `SELECT referralcode FROM "ComparatorUser" WHERE id = $1::text LIMIT 1`, userId,
      );
      if (reread && reread[0] && reread[0].referralcode) return reread[0].referralcode;
    } catch (e) {
      // Collision d'unicité sur le code → nouvel essai avec un autre code.
      if (!/unique|duplicate|23505/i.test(e && e.message || '')) throw e;
    }
  }
  throw new Error('Impossible de générer un code de parrainage');
}

/**
 * Attache un parrain à un NOUVEL user (à la création uniquement). No-op si :
 * code vide/inexistant, auto-parrainage, ou user déjà parrainé.
 * Retourne true si un parrain a été attaché.
 */
async function attachReferrer(prisma, userId, rawRefCode) {
  const code = normalizeRefCode(rawRefCode);
  if (!code) return false;

  const sponsor = await prisma.$queryRawUnsafe(
    `SELECT id FROM "ComparatorUser" WHERE referralcode = $1::text LIMIT 1`, code,
  );
  if (!sponsor || !sponsor[0]) return false;
  if (sponsor[0].id === userId) return false; // auto-parrainage interdit

  // Anti-fraude n°3 : cap de vélocité sur fenêtre glissante 24 h. Si le cap est actif
  // (> 0) et déjà atteint pour ce code, on n'attribue PAS ce filleul au parrain
  // (le filleul peut quand même utiliser le service, il n'est juste pas crédité).
  const cap = referralMaxAttributionsPerDay();
  if (cap > 0) {
    const recent = await prisma.$queryRawUnsafe(
      `SELECT count(*)::int AS n FROM "ComparatorUser"
       WHERE referredby = $1::text AND createdat >= now() - interval '24 hours'`,
      code,
    );
    const n = (recent && recent[0] && Number(recent[0].n)) || 0;
    if (n >= cap) return false;
  }

  const rows = await prisma.$queryRawUnsafe(
    `UPDATE "ComparatorUser" SET referredby = $1::text, updatedat = now()
     WHERE id = $2::text AND referredby IS NULL
     RETURNING id`,
    code, userId,
  );
  return !!(rows && rows[0]);
}

/**
 * Compte les filleuls d'un parrain, en distinguant :
 *  - signedUp  : comptes actifs créés via le code (inscrits) — INCHANGÉ, transparence.
 *  - qualified : parmi eux, ceux ayant ≥ 1 clic sortant authentifié (activés = anti-fraude),
 *                ET (option) inscrits depuis une IP DIFFÉRENTE de celle du parrain.
 * Une seule requête (FILTER + EXISTS sur l'index partiel ClickEvent(userid)).
 * @param {string} [opts.excludeIpHash] hash d'IP d'inscription du parrain : les filleuls
 *   dont `signupiphash` vaut EXACTEMENT ce hash (non-nul) sortent du compte QUALIFIÉ.
 *   NULL-safe : si null, ou si le filleul n'a pas de hash, aucune exclusion.
 */
async function countReferrals(prisma, referralCode, { excludeIpHash = null } = {}) {
  if (!referralCode) return { signedUp: 0, qualified: 0 };
  const rows = await prisma.$queryRawUnsafe(
    `SELECT
       count(*)::int AS signedup,
       count(*) FILTER (
         WHERE EXISTS (SELECT 1 FROM "ClickEvent" ce WHERE ce.userid = u.id)
           AND ($2::text IS NULL OR u.signupiphash IS DISTINCT FROM $2::text)
       )::int AS qualified
     FROM "ComparatorUser" u
     WHERE u.referredby = $1::text AND u.status = 'active'`,
    referralCode, excludeIpHash || null,
  );
  const r = (rows && rows[0]) || {};
  return { signedUp: Number(r.signedup) || 0, qualified: Number(r.qualified) || 0 };
}

/**
 * Stats de parrainage + état de déblocage pour un user.
 * Le déblocage anticipé s'appuie sur le compte QUALIFIÉ (anti-fraude, cf. countReferrals) :
 * seuls les filleuls ayant réellement utilisé le produit comptent. Persiste
 * `withdrawunlockedat` (sticky) au premier passage du seuil.
 * @returns { code, confirmedCount, signedUpCount, qualifiedCount, required, remaining, unlock }
 */
async function getReferralStatus(prisma, userId) {
  const code = await ensureReferralCode(prisma, userId);
  const row = await prisma.$queryRawUnsafe(
    `SELECT withdrawunlockedat, signupiphash FROM "ComparatorUser" WHERE id = $1::text LIMIT 1`, userId,
  );
  let unlockedAt = row && row[0] ? row[0].withdrawunlockedat : null;

  // Anti-fraude n°1 : exclut du compte QUALIFIÉ les filleuls inscrits depuis l'IP du
  // parrain. On ne passe le hash que si le flag est ON et si le parrain en a un.
  const sponsorIpHash = row && row[0] ? row[0].signupiphash : null;
  const excludeIpHash = referralBlockSameIp() ? (sponsorIpHash || null) : null;
  const { signedUp, qualified } = await countReferrals(prisma, code, { excludeIpHash });
  // Le compte qui débloque = qualifié (par défaut) ; relâché à `signedUp` si REFERRAL_REQUIRE_CLICK=false.
  const confirmedCount = referralRequireClick() ? qualified : signedUp;

  // Fige le déblocage anticipé une fois le seuil atteint.
  if (!unlockedAt && confirmedCount >= REFERRALS_REQUIRED) {
    const upd = await prisma.$queryRawUnsafe(
      `UPDATE "ComparatorUser" SET withdrawunlockedat = now(), updatedat = now()
       WHERE id = $1::text AND withdrawunlockedat IS NULL
       RETURNING withdrawunlockedat`,
      userId,
    );
    if (upd && upd[0]) unlockedAt = upd[0].withdrawunlockedat;
  }

  const unlock = computeUnlock({
    launched: isWithdrawalsOpen(),
    confirmedCount,
    unlockedAt,
    required: REFERRALS_REQUIRED,
  });
  return {
    code,
    confirmedCount,
    signedUpCount: signedUp,
    qualifiedCount: qualified,
    required: REFERRALS_REQUIRED,
    remaining: unlock.remaining,
    unlock,
  };
}

module.exports = {
  REFERRALS_REQUIRED,
  CODE_ALPHABET,
  formatReferralCode,
  generateReferralCode,
  normalizeRefCode,
  isWithdrawalsOpen,
  referralRequireClick,
  referralBlockSameIp,
  parseCap,
  referralMaxAttributionsPerDay,
  computeUnlock,
  ensureReferralCode,
  attachReferrer,
  countReferrals,
  getReferralStatus,
};
