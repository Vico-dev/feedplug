-- Saved scenes and explicitly approved, resumable visual batches. No automatic jobs.
CREATE TABLE IF NOT EXISTS visual_scenes (
 id text PRIMARY KEY, accountid text NOT NULL REFERENCES "Account"(id) ON DELETE CASCADE,
 name text NOT NULL, config jsonb NOT NULL, createdat timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS visual_scenes_account ON visual_scenes(accountid, createdat DESC);
CREATE TABLE IF NOT EXISTS visual_batches (
 id text PRIMARY KEY, accountid text NOT NULL REFERENCES "Account"(id) ON DELETE CASCADE,
 requestkey text NOT NULL, scene jsonb NOT NULL, createdat timestamptz NOT NULL DEFAULT now(),
 UNIQUE(accountid, requestkey)
);
CREATE TABLE IF NOT EXISTS visual_results (
 id text PRIMARY KEY, batchid text NOT NULL REFERENCES visual_batches(id) ON DELETE CASCADE,
 itemid text NOT NULL, title text, sourceurl text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','generated','failed','applied')),
 resulturl text, error text, appliedas text, startedat timestamptz, createdat timestamptz NOT NULL DEFAULT now(),
 UNIQUE(batchid,itemid)
);
CREATE INDEX IF NOT EXISTS visual_results_batch ON visual_results(batchid,createdat);
