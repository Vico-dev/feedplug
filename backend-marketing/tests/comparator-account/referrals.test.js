'use strict';
const test = require('node:test');
const assert = require('node:assert');
const {
  REFERRALS_REQUIRED,
  CODE_ALPHABET,
  formatReferralCode,
  normalizeRefCode,
  isWithdrawalsOpen,
  referralRequireClick,
  referralBlockSameIp,
  parseCap,
  referralMaxAttributionsPerDay,
  computeUnlock,
  attachReferrer,
  countReferrals,
  getReferralStatus,
} = require('../../domains/comparator-account/referrals');

test('formatReferralCode : 8 chars, alphabet non ambigu, déterministe', () => {
  const code = formatReferralCode(Buffer.from([0, 1, 2, 3, 4, 5, 6, 7]));
  assert.strictEqual(code.length, 8);
  for (const ch of code) assert.ok(CODE_ALPHABET.includes(ch), `char ${ch}`);
  assert.strictEqual(code, formatReferralCode(Buffer.from([0, 1, 2, 3, 4, 5, 6, 7])));
  assert.doesNotMatch(code, /[01OIL]/); // pas de caractères ambigus
});

test('normalizeRefCode : majuscule, alphanumérique, longueur bornée', () => {
  assert.strictEqual(normalizeRefCode(' ab-cd12 '), 'ABCD12');
  assert.strictEqual(normalizeRefCode('xy'), '');           // trop court
  assert.strictEqual(normalizeRefCode('a'.repeat(20)), '');  // trop long
  assert.strictEqual(normalizeRefCode(null), '');
});

test('computeUnlock : lancement débloque tout le monde', () => {
  const u = computeUnlock({ launched: true, confirmedCount: 0 });
  assert.deepStrictEqual(u, { unlocked: true, reason: 'launch', remaining: 5 });
});

test('computeUnlock : parrainage débloque au seuil, sinon reste verrouillé', () => {
  assert.deepStrictEqual(
    computeUnlock({ launched: false, confirmedCount: 5 }),
    { unlocked: true, reason: 'referrals', remaining: 0 },
  );
  assert.deepStrictEqual(
    computeUnlock({ launched: false, confirmedCount: 2 }),
    { unlocked: false, reason: null, remaining: 3 },
  );
});

test('computeUnlock : déblocage sticky via unlockedAt même si le compte redescend', () => {
  const u = computeUnlock({ launched: false, confirmedCount: 1, unlockedAt: '2026-07-10T00:00:00Z' });
  assert.strictEqual(u.unlocked, true);
  assert.strictEqual(u.reason, 'referrals');
});

test('isWithdrawalsOpen : lit le flag env', () => {
  const prev = process.env.CASHBACK_WITHDRAWALS_OPEN;
  process.env.CASHBACK_WITHDRAWALS_OPEN = 'true';
  assert.strictEqual(isWithdrawalsOpen(), true);
  process.env.CASHBACK_WITHDRAWALS_OPEN = 'false';
  assert.strictEqual(isWithdrawalsOpen(), false);
  delete process.env.CASHBACK_WITHDRAWALS_OPEN;
  assert.strictEqual(isWithdrawalsOpen(), false);
  if (prev !== undefined) process.env.CASHBACK_WITHDRAWALS_OPEN = prev;
});

// ── Fonctions DB avec prisma mocké ──────────────────────────────────────────

function mockPrisma(handlers) {
  return {
    async $queryRawUnsafe(sql, ...params) {
      for (const [pattern, fn] of handlers) {
        if (pattern.test(sql)) return fn(params, sql);
      }
      return [];
    },
    async $executeRawUnsafe() { return 1; },
  };
}

test('attachReferrer : attache un parrain valide au nouveau filleul', async () => {
  const calls = [];
  const prisma = mockPrisma([
    [/SELECT id FROM "ComparatorUser" WHERE referralcode/, () => [{ id: 'sponsor-1' }]],
    [/UPDATE "ComparatorUser" SET referredby/, (p) => { calls.push(p); return [{ id: 'filleul-1' }]; }],
  ]);
  const ok = await attachReferrer(prisma, 'filleul-1', ' abcd-12 ');
  assert.strictEqual(ok, true);
  assert.strictEqual(calls[0][0], 'ABCD12'); // code normalisé passé à l'UPDATE
});

test('attachReferrer : refuse l’auto-parrainage et les codes inconnus', async () => {
  const self = mockPrisma([[/SELECT id FROM "ComparatorUser" WHERE referralcode/, () => [{ id: 'u1' }]]]);
  assert.strictEqual(await attachReferrer(self, 'u1', 'ABCD12'), false); // sponsor == user

  const unknown = mockPrisma([[/SELECT id FROM "ComparatorUser" WHERE referralcode/, () => []]]);
  assert.strictEqual(await attachReferrer(unknown, 'u1', 'ZZZZ99'), false);

  const empty = mockPrisma([]);
  assert.strictEqual(await attachReferrer(empty, 'u1', 'xy'), false); // code trop court
});

test('parseCap : <=0 / non numérique / vide => 0 (désactivé), sinon entier positif', () => {
  assert.strictEqual(parseCap('5', 10), 5);
  assert.strictEqual(parseCap('0', 10), 0);      // 0 => désactivé
  assert.strictEqual(parseCap('-3', 10), 0);     // négatif => désactivé
  assert.strictEqual(parseCap('abc', 10), 0);    // non numérique => désactivé
  assert.strictEqual(parseCap('7.9', 10), 7);    // tronqué
  assert.strictEqual(parseCap('', 10), 10);      // vide => défaut
  assert.strictEqual(parseCap(null, 10), 10);    // absent => défaut
  assert.strictEqual(parseCap(null, 0), 0);      // défaut désactivé
});

test('referralMaxAttributionsPerDay : défaut 10, lit l’env, 0 = désactivé', () => {
  const prev = process.env.REFERRAL_MAX_ATTRIBUTIONS_PER_DAY;
  delete process.env.REFERRAL_MAX_ATTRIBUTIONS_PER_DAY;
  assert.strictEqual(referralMaxAttributionsPerDay(), 10);
  process.env.REFERRAL_MAX_ATTRIBUTIONS_PER_DAY = '3';
  assert.strictEqual(referralMaxAttributionsPerDay(), 3);
  process.env.REFERRAL_MAX_ATTRIBUTIONS_PER_DAY = '0';
  assert.strictEqual(referralMaxAttributionsPerDay(), 0);
  if (prev !== undefined) process.env.REFERRAL_MAX_ATTRIBUTIONS_PER_DAY = prev; else delete process.env.REFERRAL_MAX_ATTRIBUTIONS_PER_DAY;
});

test('attachReferrer : sous le cap → attache ; au-dessus du cap → refuse ; cap=0 → toujours', async () => {
  const prev = process.env.REFERRAL_MAX_ATTRIBUTIONS_PER_DAY;

  function build(recentCount) {
    const calls = [];
    const prisma = mockPrisma([
      [/SELECT id FROM "ComparatorUser" WHERE referralcode/, () => [{ id: 'sponsor-1' }]],
      [/count\(\*\)::int AS n FROM "ComparatorUser"\s+WHERE referredby/, () => [{ n: recentCount }]],
      [/UPDATE "ComparatorUser" SET referredby/, (p) => { calls.push(p); return [{ id: 'filleul-1' }]; }],
    ]);
    return { prisma, calls };
  }

  // Cap = 3, 2 attributions récentes (< 3) → attache.
  process.env.REFERRAL_MAX_ATTRIBUTIONS_PER_DAY = '3';
  let b = build(2);
  assert.strictEqual(await attachReferrer(b.prisma, 'filleul-1', 'ABCD12'), true);
  assert.strictEqual(b.calls.length, 1);

  // Cap = 3, 3 attributions récentes (>= 3) → refuse, pas d'UPDATE.
  b = build(3);
  assert.strictEqual(await attachReferrer(b.prisma, 'filleul-1', 'ABCD12'), false);
  assert.strictEqual(b.calls.length, 0);

  // Cap désactivé (0) → attache même avec 999 attributions récentes.
  process.env.REFERRAL_MAX_ATTRIBUTIONS_PER_DAY = '0';
  b = build(999);
  assert.strictEqual(await attachReferrer(b.prisma, 'filleul-1', 'ABCD12'), true);
  assert.strictEqual(b.calls.length, 1);

  if (prev !== undefined) process.env.REFERRAL_MAX_ATTRIBUTIONS_PER_DAY = prev; else delete process.env.REFERRAL_MAX_ATTRIBUTIONS_PER_DAY;
});

test('referralRequireClick : anti-fraude actif par défaut, désactivable', () => {
  const prev = process.env.REFERRAL_REQUIRE_CLICK;
  delete process.env.REFERRAL_REQUIRE_CLICK;
  assert.strictEqual(referralRequireClick(), true); // défaut = exiger un clic
  process.env.REFERRAL_REQUIRE_CLICK = 'false';
  assert.strictEqual(referralRequireClick(), false);
  if (prev !== undefined) process.env.REFERRAL_REQUIRE_CLICK = prev; else delete process.env.REFERRAL_REQUIRE_CLICK;
});

test('countReferrals : distingue inscrits (signedUp) et activés (qualified)', async () => {
  const prisma = mockPrisma([[/FROM "ComparatorUser" u\s+WHERE u\.referredby/, () => [{ signedup: 5, qualified: 2 }]]]);
  assert.deepStrictEqual(await countReferrals(prisma, 'ABCD12'), { signedUp: 5, qualified: 2 });
  assert.deepStrictEqual(await countReferrals(prisma, ''), { signedUp: 0, qualified: 0 });
});

test('referralBlockSameIp : anti-fraude IP actif par défaut, désactivable', () => {
  const prev = process.env.REFERRAL_BLOCK_SAME_IP;
  delete process.env.REFERRAL_BLOCK_SAME_IP;
  assert.strictEqual(referralBlockSameIp(), true); // défaut ON
  process.env.REFERRAL_BLOCK_SAME_IP = 'false';
  assert.strictEqual(referralBlockSameIp(), false);
  if (prev !== undefined) process.env.REFERRAL_BLOCK_SAME_IP = prev; else delete process.env.REFERRAL_BLOCK_SAME_IP;
});

// Simule le FILTER SQL côté mock : qualified = filleuls qui ont cliqué ET (pas
// d'exclusion, ou signupiphash DISTINCT du hash exclu — NULL compte comme distinct).
function simulateReferrals(filleuls) {
  return (params) => {
    const exclude = params[1]; // $2 = excludeIpHash (null quand non appliqué)
    const qualified = filleuls.filter(
      (f) => f.clicked && (exclude == null || f.signupiphash !== exclude),
    ).length;
    return [{ signedup: filleuls.length, qualified }];
  };
}

test('countReferrals : excludeIpHash retire du QUALIFIÉ le filleul à l’IP du parrain (NULL-safe)', async () => {
  const filleuls = [
    { clicked: true, signupiphash: 'SPONSOR_IP' }, // même IP que le parrain → exclu
    { clicked: true, signupiphash: 'autre-ip' },   // IP différente → compté
    { clicked: true, signupiphash: null },          // hash absent → compté (NULL-safe)
  ];
  const prisma = mockPrisma([
    [/FROM "ComparatorUser" u\s+WHERE u\.referredby/, simulateReferrals(filleuls)],
  ]);
  // Avec exclusion sur l'IP du parrain : le signedUp reste complet, 1 seul retiré du qualifié.
  assert.deepStrictEqual(
    await countReferrals(prisma, 'ABCD12', { excludeIpHash: 'SPONSOR_IP' }),
    { signedUp: 3, qualified: 2 },
  );
  // Sans exclusion (hash parrain absent) : tous les cliqueurs comptent.
  assert.deepStrictEqual(
    await countReferrals(prisma, 'ABCD12'),
    { signedUp: 3, qualified: 3 },
  );
});

function statusPrismaWithIp(sponsorIpHash, filleuls) {
  return mockPrisma([
    [/SELECT referralcode FROM "ComparatorUser"/, () => [{ referralcode: 'MYCODE12' }]],
    [/SELECT withdrawunlockedat.*FROM "ComparatorUser"/, () => [{ withdrawunlockedat: null, signupiphash: sponsorIpHash }]],
    [/FROM "ComparatorUser" u\s+WHERE u\.referredby/, simulateReferrals(filleuls)],
    [/UPDATE "ComparatorUser" SET withdrawunlockedat = now\(\)/, () => [{ withdrawunlockedat: '2026-07-13T00:00:00Z' }]],
  ]);
}

test('getReferralStatus : flag ON → filleul à l’IP du parrain non compté en qualifié', async () => {
  const prev = process.env.CASHBACK_WITHDRAWALS_OPEN;
  const prevBlock = process.env.REFERRAL_BLOCK_SAME_IP;
  delete process.env.CASHBACK_WITHDRAWALS_OPEN;
  delete process.env.REFERRAL_BLOCK_SAME_IP; // défaut ON
  const prisma = statusPrismaWithIp('SPONSOR_IP', [
    { clicked: true, signupiphash: 'SPONSOR_IP' },
    { clicked: true, signupiphash: 'autre-ip' },
  ]);
  const status = await getReferralStatus(prisma, 'user-1');
  assert.strictEqual(status.signedUpCount, 2);   // inscrits inchangés (transparence)
  assert.strictEqual(status.qualifiedCount, 1);  // 1 exclu (même IP)
  assert.strictEqual(status.confirmedCount, 1);
  if (prev !== undefined) process.env.CASHBACK_WITHDRAWALS_OPEN = prev;
  if (prevBlock !== undefined) process.env.REFERRAL_BLOCK_SAME_IP = prevBlock; else delete process.env.REFERRAL_BLOCK_SAME_IP;
});

test('getReferralStatus : flag OFF → filleul à l’IP du parrain compté normalement', async () => {
  const prev = process.env.CASHBACK_WITHDRAWALS_OPEN;
  const prevBlock = process.env.REFERRAL_BLOCK_SAME_IP;
  delete process.env.CASHBACK_WITHDRAWALS_OPEN;
  process.env.REFERRAL_BLOCK_SAME_IP = 'false';
  const prisma = statusPrismaWithIp('SPONSOR_IP', [
    { clicked: true, signupiphash: 'SPONSOR_IP' },
    { clicked: true, signupiphash: 'autre-ip' },
  ]);
  const status = await getReferralStatus(prisma, 'user-1');
  assert.strictEqual(status.qualifiedCount, 2); // rien d'exclu, flag off
  if (prev !== undefined) process.env.CASHBACK_WITHDRAWALS_OPEN = prev;
  if (prevBlock !== undefined) process.env.REFERRAL_BLOCK_SAME_IP = prevBlock; else delete process.env.REFERRAL_BLOCK_SAME_IP;
});

test('getReferralStatus : parrain sans hash d’IP (NULL) → aucun filleul exclu', async () => {
  const prev = process.env.CASHBACK_WITHDRAWALS_OPEN;
  const prevBlock = process.env.REFERRAL_BLOCK_SAME_IP;
  delete process.env.CASHBACK_WITHDRAWALS_OPEN;
  delete process.env.REFERRAL_BLOCK_SAME_IP; // flag ON mais hash parrain NULL
  const prisma = statusPrismaWithIp(null, [
    { clicked: true, signupiphash: 'SPONSOR_IP' },
    { clicked: true, signupiphash: null },
  ]);
  const status = await getReferralStatus(prisma, 'user-1');
  assert.strictEqual(status.qualifiedCount, 2); // hash parrain NULL → pas d'exclusion
  if (prev !== undefined) process.env.CASHBACK_WITHDRAWALS_OPEN = prev;
  if (prevBlock !== undefined) process.env.REFERRAL_BLOCK_SAME_IP = prevBlock; else delete process.env.REFERRAL_BLOCK_SAME_IP;
});

test('getReferralStatus : anti-fraude ON → 5 inscrits mais 2 activés ne débloque PAS', async () => {
  const prisma = mockPrisma([
    [/SELECT referralcode FROM "ComparatorUser"/, () => [{ referralcode: 'MYCODE12' }]],
    [/SELECT withdrawunlockedat.*FROM "ComparatorUser"/, () => [{ withdrawunlockedat: null, signupiphash: null }]],
    [/FROM "ComparatorUser" u\s+WHERE u\.referredby/, () => [{ signedup: 5, qualified: 2 }]],
  ]);
  const prev = process.env.CASHBACK_WITHDRAWALS_OPEN;
  const prevClick = process.env.REFERRAL_REQUIRE_CLICK;
  delete process.env.CASHBACK_WITHDRAWALS_OPEN;
  delete process.env.REFERRAL_REQUIRE_CLICK; // défaut ON
  const status = await getReferralStatus(prisma, 'user-1');
  assert.strictEqual(status.confirmedCount, 2);   // seuls les activés comptent
  assert.strictEqual(status.signedUpCount, 5);
  assert.strictEqual(status.qualifiedCount, 2);
  assert.strictEqual(status.unlock.unlocked, false);
  assert.strictEqual(status.remaining, 3);
  if (prev !== undefined) process.env.CASHBACK_WITHDRAWALS_OPEN = prev;
  if (prevClick !== undefined) process.env.REFERRAL_REQUIRE_CLICK = prevClick;
});

test('getReferralStatus : 5 activés → débloque et persiste (sticky)', async () => {
  let unlockedPersisted = false;
  const prisma = mockPrisma([
    [/SELECT referralcode FROM "ComparatorUser"/, () => [{ referralcode: 'MYCODE12' }]],
    [/SELECT withdrawunlockedat.*FROM "ComparatorUser"/, () => [{ withdrawunlockedat: null, signupiphash: null }]],
    [/FROM "ComparatorUser" u\s+WHERE u\.referredby/, () => [{ signedup: 6, qualified: 5 }]],
    [/UPDATE "ComparatorUser" SET withdrawunlockedat = now\(\)/, () => { unlockedPersisted = true; return [{ withdrawunlockedat: '2026-07-13T00:00:00Z' }]; }],
  ]);
  const prev = process.env.CASHBACK_WITHDRAWALS_OPEN;
  delete process.env.CASHBACK_WITHDRAWALS_OPEN;
  const status = await getReferralStatus(prisma, 'user-1');
  assert.strictEqual(status.confirmedCount, 5);
  assert.strictEqual(status.unlock.unlocked, true);
  assert.strictEqual(status.unlock.reason, 'referrals');
  assert.ok(unlockedPersisted, 'withdrawunlockedat doit être persisté au seuil');
  if (prev !== undefined) process.env.CASHBACK_WITHDRAWALS_OPEN = prev;
});

test('getReferralStatus : REQUIRE_CLICK=false → les inscrits suffisent', async () => {
  const prisma = mockPrisma([
    [/SELECT referralcode FROM "ComparatorUser"/, () => [{ referralcode: 'MYCODE12' }]],
    [/SELECT withdrawunlockedat.*FROM "ComparatorUser"/, () => [{ withdrawunlockedat: null, signupiphash: null }]],
    [/FROM "ComparatorUser" u\s+WHERE u\.referredby/, () => [{ signedup: 5, qualified: 0 }]],
    [/UPDATE "ComparatorUser" SET withdrawunlockedat = now\(\)/, () => [{ withdrawunlockedat: '2026-07-13T00:00:00Z' }]],
  ]);
  const prev = process.env.CASHBACK_WITHDRAWALS_OPEN;
  const prevClick = process.env.REFERRAL_REQUIRE_CLICK;
  delete process.env.CASHBACK_WITHDRAWALS_OPEN;
  process.env.REFERRAL_REQUIRE_CLICK = 'false';
  const status = await getReferralStatus(prisma, 'user-1');
  assert.strictEqual(status.confirmedCount, 5); // signedUp utilisé
  assert.strictEqual(status.unlock.unlocked, true);
  if (prev !== undefined) process.env.CASHBACK_WITHDRAWALS_OPEN = prev;
  if (prevClick !== undefined) process.env.REFERRAL_REQUIRE_CLICK = prevClick; else delete process.env.REFERRAL_REQUIRE_CLICK;
});
