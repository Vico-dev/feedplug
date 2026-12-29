const Stripe = require('stripe');

function createStripeClient() {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  return new Stripe(process.env.STRIPE_SECRET_KEY, { timeout: 9000, maxNetworkRetries: 1 });
}

function stripeId(value) {
  return typeof value === 'string' ? value : value?.id || null;
}

function invoiceSubscriptionId(invoice) {
  return stripeId(invoice?.parent?.subscription_details?.subscription) || stripeId(invoice?.subscription);
}

function invoiceTaxCents(invoice) {
  if (Array.isArray(invoice.total_taxes)) {
    return invoice.total_taxes.reduce((total, tax) => total + tax.amount, 0);
  }
  return typeof invoice.tax === 'number' ? invoice.tax : null;
}

function subscriptionPeriod(subscription) {
  const items = subscription?.items?.data || [];
  const periods = items.filter(item => Number.isFinite(item.current_period_end));
  return periods.length ? {
    start: periods[0].current_period_start || null,
    // Stripe ends a scheduled cancellation when the last item period ends.
    end: Math.max(...periods.map(item => item.current_period_end)),
  } : {
    start: subscription?.current_period_start || null,
    end: subscription?.current_period_end || null,
  };
}

function isTerminalStripeSubscription(status) {
  return ['canceled', 'cancelled', 'incomplete_expired'].includes(status);
}

const STRIPE_TRANSACTION_OPTIONS = { timeout: 60000, maxWait: 10000 };

async function lockStripeAccount(tx, accountId) {
  const [account] = await tx.$queryRawUnsafe(
    'SELECT * FROM "Account" WHERE id = $1 FOR UPDATE', accountId
  );
  const [billing] = account ? await tx.$queryRawUnsafe(
    'SELECT * FROM "Billing" WHERE accountid = $1 LIMIT 1', accountId
  ) : [];
  return { account, billing };
}

async function withStripeAccountLock(prisma, accountId, work) {
  return prisma.$transaction(async tx => {
    const { account, billing } = await lockStripeAccount(tx, accountId);
    return work(tx, account, billing);
  }, STRIPE_TRANSACTION_OPTIONS);
}

module.exports = {
  createStripeClient, stripeId, invoiceSubscriptionId, invoiceTaxCents, subscriptionPeriod,
  isTerminalStripeSubscription, lockStripeAccount, withStripeAccountLock, STRIPE_TRANSACTION_OPTIONS,
};
