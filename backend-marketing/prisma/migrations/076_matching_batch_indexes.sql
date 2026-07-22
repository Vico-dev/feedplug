-- 076 — Index pour le matching par tranches (fix OOM ingestion flux 70k+).
--
-- reconcileFeed ne précharge plus les index GTIN/MPN/titres du compte ENTIER en
-- mémoire : il résout chaque tranche d'offres via des lookups SQL batchés. Ces
-- index rendent ces lookups praticables sur un catalogue de plusieurs centaines
-- de milliers de groupes :
--   1. fuzzy titre des offres SANS marque : `normtitle % $t` (pg_trgm) — sans
--      index GIN c'est un seq scan + similarity() par ligne (≈1 offre/s constaté) ;
--   2. chargement des candidats fuzzy PAR MARQUE (une tranche = quelques marques) ;
--   3. lookup MPN batché sur lower(fi.mpn).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Candidats fuzzy = groupes sans GTIN uniquement (index partiel).
CREATE INDEX IF NOT EXISTS idx_productgroup_normtitle_trgm
  ON "ProductGroup" USING gin (normtitle gin_trgm_ops)
  WHERE gtin IS NULL;

CREATE INDEX IF NOT EXISTS idx_productgroup_account_brandnorm
  ON "ProductGroup" (accountid, brandnorm)
  WHERE gtin IS NULL;

CREATE INDEX IF NOT EXISTS idx_feeditem_mpn_lower
  ON "FeedItem" (lower(mpn))
  WHERE mpn IS NOT NULL AND groupid IS NOT NULL;
