-- Demandes de rétention et de connecteurs initiées depuis la facturation.
-- La migration est appliquée hors processus avant livraison.
CREATE TABLE IF NOT EXISTS "SubscriptionRetentionRequest" (
  id text PRIMARY KEY,
  accountid text NOT NULL REFERENCES "Account"(id) ON DELETE CASCADE,
  userid text,
  stripesubscriptionid text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('missing_connector', 'missing_feature', 'too_expensive', 'not_using', 'technical_issue', 'other')),
  connectorname text,
  comment text,
  action text NOT NULL CHECK (action IN ('pause', 'cancel')),
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'paused', 'cancelled', 'resolved')),
  createdat timestamptz NOT NULL DEFAULT NOW(),
  updatedat timestamptz NOT NULL DEFAULT NOW(),
  resolvedat timestamptz
);
CREATE INDEX IF NOT EXISTS subscription_retention_account_date ON "SubscriptionRetentionRequest"(accountid, createdat DESC);
CREATE UNIQUE INDEX IF NOT EXISTS subscription_retention_subscription_open ON "SubscriptionRetentionRequest"(stripesubscriptionid)
  WHERE status IN ('scheduled', 'paused');
CREATE INDEX IF NOT EXISTS subscription_retention_connector_open ON "SubscriptionRetentionRequest"(connectorname, createdat DESC)
  WHERE reason = 'missing_connector' AND status IN ('scheduled', 'paused');
