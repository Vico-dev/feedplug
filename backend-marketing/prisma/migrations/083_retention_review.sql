-- Une demande de connecteur doit être acceptée par FeedPlug avant que la pause
-- commerciale ne soit accordée. Les anciennes pauses étaient déjà validées.
ALTER TABLE "SubscriptionRetentionRequest"
  ADD COLUMN IF NOT EXISTS reviewstatus text NOT NULL DEFAULT 'pending'
    CHECK (reviewstatus IN ('pending', 'approved', 'declined')),
  ADD COLUMN IF NOT EXISTS reviewedat timestamptz,
  ADD COLUMN IF NOT EXISTS reviewedbyuserid text,
  ADD COLUMN IF NOT EXISTS reviewdeadline timestamptz,
  ADD COLUMN IF NOT EXISTS lastreminderdays integer NOT NULL DEFAULT 0;

UPDATE "SubscriptionRetentionRequest"
SET reviewstatus = 'approved'
WHERE action = 'pause'
  AND status IN ('scheduled', 'paused')
  AND reviewstatus = 'pending';

CREATE INDEX IF NOT EXISTS subscription_retention_review_queue
  ON "SubscriptionRetentionRequest" (reviewstatus, createdat ASC)
  WHERE action = 'pause' AND status = 'scheduled';
