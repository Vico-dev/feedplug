-- Last generated proposal per user/product/scope/field, separate from applied data.
CREATE TABLE IF NOT EXISTS "AiGenerationDraft" (
 accountid text NOT NULL REFERENCES "Account"(id) ON DELETE CASCADE,
 userid text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
 itemid text NOT NULL REFERENCES "FeedItem"(id) ON DELETE CASCADE,
 platform text NOT NULL, destinationid text NOT NULL DEFAULT '',
 field text NOT NULL CHECK(field IN ('title','description','highlights','imageUrl')),
 value jsonb NOT NULL, updatedat timestamptz NOT NULL DEFAULT NOW(),
 PRIMARY KEY(accountid,userid,itemid,platform,destinationid,field)
);
