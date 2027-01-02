export function isBillingAccessBlocked(user: {
  billingStatus?: string | null;
  trialEndsAt?: string | null;
  paymentGraceUntil?: string | null;
}) {
  const status = user.billingStatus?.trim().toLowerCase();
  const now = Date.now();
  if (status === "pending" || status === "payment_failed") {
    return !user.paymentGraceUntil || !(Date.parse(user.paymentGraceUntil) > now);
  }
  return status !== "active" && !!user.trialEndsAt && Date.parse(user.trialEndsAt) <= now;
}
