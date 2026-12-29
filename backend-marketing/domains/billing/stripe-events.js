const {
  invoiceSubscriptionId, isTerminalStripeSubscription, lockStripeAccount, stripeId, STRIPE_TRANSACTION_OPTIONS,
} = require('./stripe-contract');
const { clearStripeCheckout } = require('./stripe-checkout');

const TRACKED_EVENTS = new Set([
  'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
  'customer.subscription.paused', 'customer.subscription.resumed',
  'checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed',
  'checkout.session.expired', 'invoice.paid', 'invoice.payment_failed',
]);
const SEPA_GRACE_MS = 10 * 24 * 60 * 60 * 1000;

function getPaymentState(subscription, account, event) {
  const { status, latest_invoice: latestInvoice } = subscription;
  const paymentEvent = event.data.object;
  const checkout = event.type.startsWith('checkout.session.');
  const invoice = event.type.startsWith('invoice.');
  const latestInvoiceId = stripeId(latestInvoice);
  const eventInvoiceId = invoice ? paymentEvent.id : stripeId(paymentEvent.invoice);
  const appliesToLatestInvoice = !latestInvoiceId || eventInvoiceId === latestInvoiceId;
  const checkoutPaid = checkout && (
    paymentEvent.payment_status === 'paid' || event.type === 'checkout.session.async_payment_succeeded'
  );
  const checkoutFailed = event.type === 'checkout.session.async_payment_failed';
  const invoicePaid = event.type === 'invoice.paid';
  const invoiceFailed = event.type === 'invoice.payment_failed';
  const eligible = status === 'active' || status === 'trialing';

  if (eligible && (latestInvoice?.status === 'paid' ||
    (appliesToLatestInvoice && (checkoutPaid || invoicePaid)))) {
    return { status: 'active', graceUntil: null };
  }

  if (isTerminalStripeSubscription(status)) {
    if (status === 'incomplete_expired' && !account.billingstatus &&
      new Date(account.trialendsat).getTime() > Date.now()) return null;
    return { status: 'payment_failed', graceUntil: null };
  }

  const existingGrace = account.paymentgraceuntil ? new Date(account.paymentgraceuntil) : null;
  const graceValid = existingGrace && existingGrace.getTime() > Date.now();
  const pendingCheckout = checkout && event.type === 'checkout.session.completed' && paymentEvent.payment_status === 'unpaid';
  if ((pendingCheckout || checkoutFailed) && appliesToLatestInvoice && status !== 'unpaid' && status !== 'paused') {
    if (account.billingstatus === 'active' && pendingCheckout) return null;
    const startedAt = Number.isFinite(event.created) ? event.created * 1000 : Date.now();
    const graceUntil = existingGrace || new Date(startedAt + SEPA_GRACE_MS);
    if (graceUntil.getTime() > Date.now()) {
      return { status: checkoutFailed ? 'payment_failed' : 'pending', graceUntil };
    }
    return { status: 'payment_failed', graceUntil: null };
  }

  if ((invoiceFailed && appliesToLatestInvoice) || ['past_due', 'unpaid', 'paused'].includes(status)) {
    return { status: 'payment_failed', graceUntil: graceValid ? existingGrace : null };
  }
  return null;
}

async function markApprovedRetentionPause(tx, accountId, subscriptionId) {
  // Older installations may be receiving Stripe events while retention is still disabled.
  const [schema] = await tx.$queryRawUnsafe(`
    SELECT EXISTS (
      SELECT 1 FROM pg_attribute
      WHERE attrelid = to_regclass('"SubscriptionRetentionRequest"')
        AND attname = 'reviewstatus' AND NOT attisdropped
    ) AS ready
  `);
  if (!schema?.ready) return false;
  const updated = await tx.$executeRawUnsafe(`
    UPDATE "SubscriptionRetentionRequest" SET status = 'paused', updatedat = NOW()
    WHERE accountid = $1 AND stripesubscriptionid = $2 AND action = 'pause'
      AND reviewstatus = 'approved' AND status IN ('scheduled', 'paused')
  `, accountId, subscriptionId);
  return updated > 0;
}

async function applyAccountPaymentState(tx, account, subscription, payment) {
  const retentionPause = ['canceled', 'cancelled'].includes(subscription.status) &&
    await markApprovedRetentionPause(tx, account.id, subscription.id);
  if (retentionPause) payment = { status: 'retention_pause', graceUntil: null };
  const entitledPlan = payment.status === 'active' || payment.graceUntil;
  const { metadata } = subscription;
  const plan = entitledPlan ? metadata?.plan || account.plan || 'STARTER' : 'STARTER';
  const addonIA = Boolean(entitledPlan && (metadata?.addonIA == null ? account.addonia : metadata.addonIA === 'true'));
  const channelCount = Number(metadata?.channelCount);
  const maxChannels = entitledPlan ? (Number.isInteger(channelCount) && channelCount >= 1 && channelCount <= 5 ? channelCount : null) : 5;
  const trialEndsAt = payment.graceUntil || (payment.status === 'payment_failed' ? new Date() : null);
  await tx.$executeRawUnsafe(`
    UPDATE "Account" SET plan = $1, addonia = $2, max_channels = COALESCE($3::int, max_channels),
      trialendsat = $4, billingstatus = $5, paymentgraceuntil = $6, updatedat = NOW()
    WHERE id = $7
  `, plan, addonIA, maxChannels, trialEndsAt, payment.status, payment.graceUntil, account.id);
}

async function mayApplySubscription(stripe, billing, subscription, accountId) {
  if (billing.stripe_subscription_id === subscription.id) return true;
  if (subscription.metadata?.accountId !== accountId) return false;
  if (billing.stripe_checkout_attempt_id) {
    if (subscription.metadata.checkoutAttemptId !== billing.stripe_checkout_attempt_id) return false;
  } else if (billing.stripe_subscription_id || subscription.metadata.checkoutAttemptId) {
    // An earlier checkout or an unrelated subscription must not supersede the current one.
    return false;
  } else if (isTerminalStripeSubscription(subscription.status)) {
    // Older builds cleared the reference on cancellation. Do not relink a
    // terminated legacy subscription to an account that now has no reference.
    return false;
  }

  if (!billing.stripe_subscription_id) return true;
  const previous = await stripe.subscriptions.retrieve(billing.stripe_subscription_id);
  if (stripeId(previous.customer) !== billing.stripe_customer_id) return false;
  return isTerminalStripeSubscription(previous.status);
}

async function processStripeBillingEvent(prisma, stripe, event) {
  if (!TRACKED_EVENTS.has(event.type)) return {};
  const object = event.data.object;
  const checkoutEvent = event.type.startsWith('checkout.session.');
  const checkoutExpired = event.type === 'checkout.session.expired';
  if (checkoutEvent && object.mode !== 'subscription') return {};
  const subscriptionId = checkoutEvent ? stripeId(object.subscription)
    : event.type.startsWith('invoice.') ? invoiceSubscriptionId(object) : object.id;
  if (!subscriptionId && !checkoutExpired) return {};

  const customerId = stripeId(object.customer);
  if (!event.id || !customerId) throw new Error('Stripe billing event is missing required identifiers');

  return prisma.$transaction(async tx => {
    const claimed = await tx.$executeRawUnsafe(
      'INSERT INTO stripe_webhook_events (id, type) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING',
      event.id, event.type
    );
    if (!claimed) return { duplicate: true };

    const rows = await tx.$queryRawUnsafe(
      'SELECT accountid FROM "Billing" WHERE stripe_customer_id = $1 LIMIT 2', customerId
    );
    if (rows.length === 0) return {};
    if (rows.length > 1) throw new Error('Stripe customer has ambiguous local billing records');
    const accountId = rows[0].accountid;
    const { account, billing } = await lockStripeAccount(tx, accountId);
    if (!account || account.billing_provider === 'SHOPIFY' || billing?.stripe_customer_id !== customerId) return {};

    if (checkoutExpired) {
      if (object.metadata?.checkoutAttemptId === billing.stripe_checkout_attempt_id && billing.stripe_checkout_attempt_id) {
        await clearStripeCheckout(tx, accountId, billing.stripe_checkout_attempt_id);
      }
      return {};
    }

    if (billing.stripe_subscription_id && billing.stripe_subscription_id !== subscriptionId && !billing.stripe_checkout_attempt_id) return {};
    // Stripe delivers snapshots out of order. Reconcile with the current
    // subscription and its latest invoice while holding the account lock.
    const subscription = event.type === 'customer.subscription.deleted'
      ? object
      : await stripe.subscriptions.retrieve(subscriptionId, { expand: ['latest_invoice'] });
    if (stripeId(subscription.customer) !== customerId ||
      !(await mayApplySubscription(stripe, billing, subscription, accountId))) return {};

    if (billing.stripe_subscription_id !== subscription.id) {
      await tx.$executeRawUnsafe(
        'UPDATE "Billing" SET stripe_subscription_id = $1, updatedat = NOW() WHERE accountid = $2',
        subscription.id, accountId
      );
    }

    if (billing.stripe_checkout_attempt_id && subscription.metadata?.checkoutAttemptId === billing.stripe_checkout_attempt_id &&
      (checkoutEvent || subscription.status !== 'incomplete')) {
      await clearStripeCheckout(tx, accountId, billing.stripe_checkout_attempt_id);
    }

    const payment = getPaymentState(subscription, account, event);
    if (payment) await applyAccountPaymentState(tx, account, subscription, payment);
    return {};
  }, STRIPE_TRANSACTION_OPTIONS);
}

module.exports = { processStripeBillingEvent };
