BEGIN;

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS resettoken text,
  ADD COLUMN IF NOT EXISTS resettokenexpiry timestamptz,
  ADD COLUMN IF NOT EXISTS emailverifiedat timestamptz;
ALTER TABLE "User" ALTER COLUMN password DROP NOT NULL;

CREATE TABLE IF NOT EXISTS "PendingRegistration" (
  email text PRIMARY KEY,
  tokenhash text NOT NULL UNIQUE,
  expiresat timestamptz NOT NULL,
  requestedat timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS pending_registration_expiry_idx ON "PendingRegistration" (expiresat);
CREATE INDEX IF NOT EXISTS user_normalized_email_idx ON "User" (lower(email));

-- The fingerprint recognizes the unchanged historical fixture without
-- duplicating its bcrypt hash. A separately configured credential is preserved.
UPDATE "User"
SET status = 'DISABLED', password = NULL, providerid = NULL, resettoken = NULL,
    resettokenexpiry = NULL, passwordchangedat = NOW(), updatedat = NOW()
WHERE id = 'admin-user' AND accountid = 'default-account'
  AND md5(password) = 'bb04ed6083692a4be88390e5afdaebfa';

-- Older local-to-Google links used only an email comparison. Require the
-- mailbox recovery flow before either of their existing credentials can be used.
UPDATE "User"
SET providerid = NULL, password = NULL, resettoken = NULL, resettokenexpiry = NULL,
    passwordchangedat = NOW(), updatedat = NOW()
WHERE provider = 'local' AND providerid IS NOT NULL AND emailverifiedat IS NULL;

-- Resolve ambiguous legacy bindings through mailbox recovery instead of
-- choosing one of the existing accounts based on the current Google email.
WITH duplicate_subjects AS (
  SELECT providerid
  FROM "User"
  WHERE provider = 'google' AND providerid IS NOT NULL
  GROUP BY providerid
  HAVING COUNT(*) > 1
)
UPDATE "User" u
SET provider = 'local', providerid = NULL, password = NULL,
    resettoken = NULL, resettokenexpiry = NULL, passwordchangedat = NOW(), updatedat = NOW()
FROM duplicate_subjects d
WHERE u.provider = 'google' AND u.providerid = d.providerid AND u.emailverifiedat IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS user_google_subject_unique_idx ON "User" (providerid)
WHERE providerid IS NOT NULL AND provider IN ('local', 'google');

COMMIT;
