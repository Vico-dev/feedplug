'use strict';
// Endpoint conso du wallet cashback (authentifié par cookie cmp_session via requireComparatorAuth).
// Logique pure dans domains/cashback/wallet.js ; ici uniquement le HTTP.
const { getWallet, splitByUnlock, listTransactions } = require('../domains/cashback/wallet');
const { getReferralStatus } = require('../domains/comparator-account/referrals');

function registerCashbackAccountRoutes(app, { getPrisma, getPrismaReady, requireComparatorAuth }) {
  app.get('/api/v1/comparator/account/cashback', requireComparatorAuth, async (req, res) => {
    const prisma = getPrisma();
    if (!getPrismaReady() || !prisma) return res.status(503).json({ message: 'Service indisponible' });
    try {
      const userId = req.comparatorUser.id;
      const [baseWallet, transactions, referral] = await Promise.all([
        getWallet(prisma, userId),
        listTransactions(prisma, userId, 50),
        getReferralStatus(prisma, userId),
      ]);
      // Répartit le validé entre retirable et verrouillé selon l'état de déblocage.
      const wallet = splitByUnlock(baseWallet, referral.unlock.unlocked);
      const payoutThreshold = Number(process.env.CASHBACK_PAYOUT_THRESHOLD) || 10;
      return res.json({
        wallet,
        transactions,
        payoutThreshold,
        // Retrait possible seulement si débloqué ET au-dessus du seuil.
        payoutAvailable: wallet.unlocked && wallet.withdrawable >= payoutThreshold,
        unlock: referral.unlock,          // { unlocked, reason, remaining }
        referral: {
          code: referral.code,
          confirmedCount: referral.confirmedCount, // qualifiés (anti-fraude) → débloque
          signedUpCount: referral.signedUpCount,   // inscrits (transparence UX)
          qualifiedCount: referral.qualifiedCount,
          required: referral.required,
          remaining: referral.remaining,
        },
      });
    } catch (e) {
      console.error('[cashback] wallet error:', e.message);
      return res.status(500).json({ message: 'Erreur' });
    }
  });

  // Détail parrainage seul (code + progression) — sert au widget de partage.
  app.get('/api/v1/comparator/account/referral', requireComparatorAuth, async (req, res) => {
    const prisma = getPrisma();
    if (!getPrismaReady() || !prisma) return res.status(503).json({ message: 'Service indisponible' });
    try {
      const referral = await getReferralStatus(prisma, req.comparatorUser.id);
      return res.json({
        code: referral.code,
        confirmedCount: referral.confirmedCount,
        signedUpCount: referral.signedUpCount,
        qualifiedCount: referral.qualifiedCount,
        required: referral.required,
        remaining: referral.remaining,
        unlock: referral.unlock,
      });
    } catch (e) {
      console.error('[cashback] referral error:', e.message);
      return res.status(500).json({ message: 'Erreur' });
    }
  });
}

module.exports = { registerCashbackAccountRoutes };
