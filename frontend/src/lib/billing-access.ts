type BillingAccess = {
  billingStatus?: string | null;
  trialEndsAt?: string | null;
  paymentGraceUntil?: string | null;
};

/** La facturation et son contact d'assistance restent accessibles en accès restreint. */
export function getBillingAccessRedirect(account: BillingAccess, pathname: string, now = Date.now()): string | null {
  if (/(^|\/)facturation(?:\/|$)/.test(pathname)) return null;
  const status = String(account.billingStatus || '').toLowerCase();
  if (status === 'pending' || status === 'payment_failed') {
    const grace = account.paymentGraceUntil ? new Date(account.paymentGraceUntil).getTime() : 0;
    return grace > now ? null : '/facturation';
  }
  const trial = account.trialEndsAt ? new Date(account.trialEndsAt).getTime() : null;
  return trial !== null && trial <= now ? '/choose-plan' : null;
}
