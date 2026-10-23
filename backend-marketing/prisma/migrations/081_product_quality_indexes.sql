-- Support aggregate lookups without scanning the complete history.
CREATE INDEX IF NOT EXISTS support_event_quality_date ON "SupportEvent"(createdat DESC) WHERE kind IN ('api_error','browser_error');
CREATE INDEX IF NOT EXISTS import_attempt_rejected_date ON "ImportAttempt"(createdat DESC) WHERE status='rejected';
CREATE INDEX IF NOT EXISTS import_attempt_request ON "ImportAttempt"(accountid,requestid) WHERE status='rejected';
