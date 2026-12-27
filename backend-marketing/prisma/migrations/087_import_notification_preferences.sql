CREATE TABLE IF NOT EXISTS import_notification_preferences (
  userid TEXT PRIMARY KEY REFERENCES "User"(id) ON DELETE CASCADE,
  email_on_failure BOOLEAN NOT NULL
);
