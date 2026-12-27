'use strict';

const MESSAGE = 'L’essai gratuit permet de préparer votre catalogue. Choisissez un abonnement pour exporter ou diffuser vos produits.';
class DistributionAccessError extends Error {
  constructor(status = 402, message = MESSAGE) {
    super(message);
    this.status = this.statusCode = status;
    this.code = status === 402 ? 'SUBSCRIPTION_REQUIRED_FOR_DISTRIBUTION' : 'BILLING_CHECK_UNAVAILABLE';
  }
}

function canDistribute(account) {
  if (!account) return false;
  const status = String(account.billingstatus || '').toLowerCase();
  if (status === 'pending' || status === 'payment_failed') return false;
  if (status === 'active') return true;
  // Preserve existing non-trial/legacy accounts; a dated trial never grants distribution.
  return !account.trialendsat && !status;
}

async function requireDistributionAccess(prisma, accountId) {
  if (!prisma || !accountId) throw new DistributionAccessError(503, 'Vérification de l’abonnement indisponible. Réessayez.');
  let rows;
  try {
    rows = await prisma.$queryRawUnsafe('SELECT id, trialendsat, billingstatus FROM "Account" WHERE id = $1::text LIMIT 1', accountId);
  } catch {
    throw new DistributionAccessError(503, 'Vérification de l’abonnement indisponible. Réessayez.');
  }
  if (!rows?.[0] || rows[0].id !== accountId) throw new DistributionAccessError(503, 'Compte indisponible. Réessayez.');
  if (!canDistribute(rows[0])) throw new DistributionAccessError();
}
module.exports = { canDistribute, requireDistributionAccess, DistributionAccessError };
