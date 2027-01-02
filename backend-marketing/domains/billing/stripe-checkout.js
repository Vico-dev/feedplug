const { createHash, randomUUID } = require('node:crypto');
const { isTerminalStripeSubscription, stripeId, withStripeAccountLock } = require('./stripe-contract');

const CHECKOUT_LIFETIME_SECONDS = 2 * 60 * 60;
const MIN_STRIPE_EXPIRATION_SECONDS = 31 * 60;

class StripeCheckoutError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function failIfCheckoutUnavailable(account, billing) {
  if (!account) throw new StripeCheckoutError(404, 'ACCOUNT_NOT_FOUND', 'Compte introuvable.');
  if (account.billing_provider === 'SHOPIFY') {
    throw new StripeCheckoutError(403, 'SHOPIFY_BILLED', "Compte facturé via Shopify : gérez votre abonnement depuis l’app Shopify.");
  }
  if (!billing) {
    throw new StripeCheckoutError(400, 'BILLING_PROFILE_REQUIRED', 'Veuillez renseigner vos informations de facturation avant de payer.');
  }
}

function fingerprint(value) {
  return createHash('sha256').update(value).digest('hex');
}

function checkoutAttempt(billing) {
  if (!billing.stripe_checkout_attempt_id) return null;
  return {
    id: billing.stripe_checkout_attempt_id,
    fingerprint: billing.stripe_checkout_fingerprint,
    sessionId: billing.stripe_checkout_session_id,
    startedAt: Math.floor(new Date(billing.stripe_checkout_started_at).getTime() / 1000),
  };
}

async function reserveCheckout(tx, accountId, checkoutFingerprint, now) {
  const id = randomUUID();
  await tx.$executeRawUnsafe(`
    UPDATE "Billing" SET stripe_checkout_attempt_id = $2, stripe_checkout_fingerprint = $3,
      stripe_checkout_started_at = $4, stripe_checkout_session_id = NULL, updatedat = NOW()
    WHERE accountid = $1
  `, accountId, id, checkoutFingerprint, new Date(now * 1000));
  return { id, fingerprint: checkoutFingerprint, startedAt: now };
}

async function clearStripeCheckout(tx, accountId, attemptId) {
  await tx.$executeRawUnsafe(`
    UPDATE "Billing" SET stripe_checkout_attempt_id = NULL, stripe_checkout_fingerprint = NULL,
      stripe_checkout_started_at = NULL, stripe_checkout_session_id = NULL, updatedat = NOW()
    WHERE accountid = $1 AND stripe_checkout_attempt_id = $2
  `, accountId, attemptId);
}

async function ensureStripeCustomer(tx, stripe, accountId, billing) {
  if (billing.stripe_customer_id) return billing.stripe_customer_id;
  // Keep create parameters stable across retries, even if the billing profile changes.
  const customer = await stripe.customers.create({ metadata: { accountId } }, {
    idempotencyKey: `feedplug-customer-v1-${fingerprint(accountId)}`,
  });
  if (!customer.id) throw new Error('Stripe did not return a customer ID');
  await tx.$executeRawUnsafe(
    'UPDATE "Billing" SET stripe_customer_id = $1, updatedat = NOW() WHERE accountid = $2',
    customer.id, accountId
  );
  return customer.id;
}

async function refreshStripeCustomer(stripe, customerId, billing, fallbackEmail) {
  const address = {
    line1: billing.addressline1,
    line2: billing.addressline2,
    city: billing.city,
    postal_code: billing.postalcode,
    country: billing.country || 'FR',
  };
  await stripe.customers.update(customerId, {
    email: billing.billingemail || fallbackEmail || undefined,
    name: billing.companyname || undefined,
    address,
  });

  const taxNumber = String(billing.vatnumber || '').replace(/\s/g, '').toUpperCase();
  if (!taxNumber) return;
  try {
    const taxIds = await stripe.customers.listTaxIds(customerId, { limit: 100 });
    if (!taxIds.data.some(tax => tax.type === 'eu_vat' && tax.value?.replace(/\s/g, '').toUpperCase() === taxNumber)) {
      await stripe.customers.createTaxId(customerId, { type: 'eu_vat', value: taxNumber }, {
        idempotencyKey: `feedplug-tax-id-v1-${fingerprint(`${customerId}:${taxNumber}`)}`,
      });
    }
  } catch (error) {
    // Checkout still allows Stripe Tax to collect and validate the VAT number.
    console.warn('[BILLING] Stripe tax ID sync failed:', error.code || error.type || 'unknown error');
  }
}

async function* stripeList(resource, params) {
  let startingAfter;
  do {
    const page = await resource.list({ ...params, limit: 100, ...(startingAfter ? { starting_after: startingAfter } : {}) });
    yield* page.data;
    startingAfter = page.has_more ? page.data.at(-1)?.id : null;
    if (page.has_more && !startingAfter) throw new Error('Stripe pagination returned an empty continuation');
  } while (startingAfter);
}

function assertNoSubscription(subscription) {
  if (!isTerminalStripeSubscription(subscription.status)) {
    throw new StripeCheckoutError(409, 'STRIPE_SUBSCRIPTION_EXISTS', 'Un abonnement Stripe existe déjà pour ce compte. Gérez-le depuis la facturation.');
  }
}

async function checkCustomerSubscriptions(stripe, customerId) {
  for await (const subscription of stripeList(stripe.subscriptions, { customer: customerId, status: 'all' })) {
    assertNoSubscription(subscription);
  }
}

async function findAttemptSession(stripe, customerId, attempt) {
  if (attempt.sessionId) {
    const session = await stripe.checkout.sessions.retrieve(attempt.sessionId);
    if (stripeId(session.customer) !== customerId || session.metadata?.checkoutAttemptId !== attempt.id) {
      throw new Error('Checkout attempt does not match the Stripe session');
    }
    return session;
  }
  for await (const session of stripeList(stripe.checkout.sessions, { customer: customerId, created: { gte: attempt.startedAt } })) {
    if (session.metadata?.checkoutAttemptId === attempt.id) return session;
  }
  return null;
}

function checkoutInProgress() {
  return new StripeCheckoutError(409, 'STRIPE_CHECKOUT_IN_PROGRESS', 'Un paiement est déjà en cours de vérification. Réessayez dans quelques instants.');
}

async function createOrReuseStripeCheckout({ prisma, stripe, accountId, customerEmail, checkoutParams }) {
  const checkoutFingerprint = fingerprint(JSON.stringify(checkoutParams));

  const preparation = await withStripeAccountLock(prisma, accountId, async (tx, account, billing) => {
    failIfCheckoutUnavailable(account, billing);
    // Select * keeps the read usable by the older binary during a rolling release.
    if (!Object.hasOwn(billing, 'stripe_checkout_attempt_id')) throw new Error('Stripe Checkout state migration missing');
    const customerId = await ensureStripeCustomer(tx, stripe, accountId, billing);
    const attempt = checkoutAttempt(billing);
    const now = Math.floor(Date.now() / 1000);

    if (attempt) {
      const remainingSeconds = attempt.startedAt + CHECKOUT_LIFETIME_SECONDS - now;
      const compatible = attempt.fingerprint === checkoutFingerprint;
      if (!attempt.sessionId && compatible && remainingSeconds >= MIN_STRIPE_EXPIRATION_SECONDS) {
        return { attempt };
      }

      const existing = await findAttemptSession(stripe, customerId, attempt);
      if (existing?.status === 'open') {
        if (compatible) {
          await checkCustomerSubscriptions(stripe, customerId);
          return { session: existing };
        }
        // The provider owns the transition; a concurrently completed session cannot be expired.
        await stripe.checkout.sessions.expire(existing.id);
      } else if (existing?.status === 'complete' && !stripeId(existing.subscription)) {
        throw checkoutInProgress();
      } else if (!existing && remainingSeconds > 0) {
        // A lost Stripe response can leave an unrecorded session. Until its
        // fixed expiry, keep the durable attempt instead of creating another one.
        throw checkoutInProgress();
      }
    } else {
      // Close any unused subscription sessions from before attempts were tracked.
      for await (const session of stripeList(stripe.checkout.sessions, { customer: customerId, status: 'open' })) {
        if (session.mode === 'subscription') await stripe.checkout.sessions.expire(session.id);
      }
    }

    await checkCustomerSubscriptions(stripe, customerId);
    return { attempt: await reserveCheckout(tx, accountId, checkoutFingerprint, now) };
  });

  if (preparation.session) return preparation.session;
  const expected = preparation.attempt;

  return withStripeAccountLock(prisma, accountId, async (tx, account, billing) => {
    failIfCheckoutUnavailable(account, billing);
    const attempt = checkoutAttempt(billing);
    if (attempt?.id !== expected.id) throw checkoutInProgress();
    const customerId = billing.stripe_customer_id;
    await checkCustomerSubscriptions(stripe, customerId);
    if (attempt.sessionId) {
      const session = await findAttemptSession(stripe, customerId, attempt);
      if (session.status !== 'open') throw checkoutInProgress();
      return session;
    }

    await refreshStripeCustomer(stripe, customerId, billing, customerEmail);
    const metadata = { ...checkoutParams.metadata, checkoutAttemptId: attempt.id };
    const session = await stripe.checkout.sessions.create({
      ...checkoutParams,
      customer: customerId,
      expires_at: attempt.startedAt + CHECKOUT_LIFETIME_SECONDS,
      metadata,
      subscription_data: { ...checkoutParams.subscription_data, metadata },
    }, { idempotencyKey: `feedplug-checkout-v1-${attempt.id}` });
    if (!session.id || session.status !== 'open') throw checkoutInProgress();
    await tx.$executeRawUnsafe(`
      UPDATE "Billing" SET stripe_checkout_session_id = $2, updatedat = NOW()
      WHERE accountid = $1 AND stripe_checkout_attempt_id = $3
    `, accountId, session.id, attempt.id);
    return session;
  });
}

module.exports = { createOrReuseStripeCheckout, clearStripeCheckout, StripeCheckoutError, stripeList };
