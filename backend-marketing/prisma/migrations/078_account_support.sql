-- Staff-only support timeline. No request bodies, secrets or raw browser errors.
CREATE TABLE IF NOT EXISTS "SupportEvent" (
  id text PRIMARY KEY,
  accountid text NOT NULL REFERENCES "Account"(id) ON DELETE CASCADE,
  userid text,
  kind text NOT NULL,
  summary text NOT NULL,
  route text,
  httpstatus integer,
  requestid text,
  createdat timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS support_event_account_date ON "SupportEvent"(accountid, createdat DESC);
CREATE TABLE IF NOT EXISTS "AccountActivity" (
  accountid text PRIMARY KEY REFERENCES "Account"(id) ON DELETE CASCADE,
  lastactiveat timestamptz NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS "SupportIncidentState" (
  accountid text NOT NULL REFERENCES "Account"(id) ON DELETE CASCADE,
  eventkey text NOT NULL,
  status text NOT NULL CHECK (status IN ('open', 'resolved')),
  updatedby text NOT NULL,
  updatedat timestamptz NOT NULL DEFAULT NOW(),
  PRIMARY KEY (accountid, eventkey)
);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS lastloginat timestamptz;
