-- Reserve and commit one Stripe Checkout attempt before the remote mutation.
ALTER TABLE "Billing"
  ADD COLUMN IF NOT EXISTS stripe_checkout_attempt_id text,
  ADD COLUMN IF NOT EXISTS stripe_checkout_fingerprint text,
  ADD COLUMN IF NOT EXISTS stripe_checkout_session_id text,
  ADD COLUMN IF NOT EXISTS stripe_checkout_started_at timestamptz;

CREATE INDEX IF NOT EXISTS billing_stripe_customer_lookup
  ON "Billing" (stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;
