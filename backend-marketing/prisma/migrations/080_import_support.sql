-- Metadata only; rejected files live in a separate private bucket with a 7-day lifecycle.
CREATE TABLE IF NOT EXISTS "ImportAttempt" (
 id text PRIMARY KEY, accountid text NOT NULL REFERENCES "Account"(id) ON DELETE CASCADE,
 requestid text, filename text NOT NULL, filekey text NOT NULL,
 status text NOT NULL CHECK (status IN ('rejected','analyzed')),
 errorcode text, errorline integer, objectkey text, expiresat timestamptz,
 createdat timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS import_attempt_account_created ON "ImportAttempt"(accountid,createdat DESC);
CREATE INDEX IF NOT EXISTS import_attempt_retry ON "ImportAttempt"(accountid,filekey,createdat);
