-- 077_feeditem_source_presence.sql
--
-- Archive réversible des produits absents d'un instantané CSV complet. Les
-- lignes restent en base pour préserver leur historique et leurs optimisations,
-- mais ne sont plus proposées au catalogue actif ni aux sorties.

ALTER TABLE "FeedItem"
  ADD COLUMN IF NOT EXISTS sourceactive boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS sourceabsentat timestamptz;

CREATE INDEX IF NOT EXISTS idx_feeditem_feedid_sourceactive
  ON "FeedItem" (feedid, sourceactive);

ALTER TABLE "IngestionRun"
  ADD COLUMN IF NOT EXISTS totalunchanged integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS totalarchived integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS totalreactivated integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reconciliationstatus text,
  ADD COLUMN IF NOT EXISTS reconciliationmessage text;
