'use strict';

function validateLiveStripeConfiguration(env = process.env) {
  if (env.FEEDPLUG_REQUIRE_STRIPE_LIVE !== 'true') return;
  const required = {
    STRIPE_SECRET_KEY: /^(?:sk|rk)_live_[A-Za-z0-9]+$/,
    STRIPE_WEBHOOK_SECRET: /^whsec_[A-Za-z0-9]+$/,
    STRIPE_BILLING_PORTAL_CONFIGURATION_ID: /^bpc_[A-Za-z0-9]+$/,
  };
  for (const [name, format] of Object.entries(required)) {
    if (!format.test(env[name] || '')) throw new Error(`Configuration Stripe réelle invalide : ${name}`);
  }
}

module.exports = { validateLiveStripeConfiguration };
