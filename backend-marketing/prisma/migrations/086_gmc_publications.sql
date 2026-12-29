BEGIN;

CREATE TABLE IF NOT EXISTS gmc_publication_scopes (
  scopekey text PRIMARY KEY,
  datasource text NOT NULL
);

CREATE TABLE IF NOT EXISTS gmc_publications (
  merchantid text NOT NULL,
  contentlanguage text NOT NULL,
  feedlabel text NOT NULL,
  offerid text NOT NULL,
  scopekey text NOT NULL REFERENCES gmc_publication_scopes(scopekey),
  confirmed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (merchantid, contentlanguage, feedlabel, offerid)
);

CREATE INDEX IF NOT EXISTS gmc_publications_scope_idx ON gmc_publications(scopekey);

CREATE TABLE IF NOT EXISTS gmc_push_leases (
  leasekey text PRIMARY KEY,
  owner text NOT NULL,
  expiresat timestamptz NOT NULL
);

COMMIT;
