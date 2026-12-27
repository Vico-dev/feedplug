-- 066_productgroup_brandnorm.sql
-- Marque normalisée (accents / ponctuation / espaces neutralisés, cf. normalizeBrand)
-- sur ProductGroup, pour le blocking du matching cross-marchands. Avant, le blocking
-- comparait lower(brand) brut : « L'Oréal » ≠ « L Oreal » → groupes dupliqués, taux
-- multi-marchands bas. brandnorm fait converger la classe accent/ponctuation/espaces.
--
-- ⚠️ Convention repo : idempotente, appliquée À LA MAIN (cloud-sql-proxy + psql) avant
-- déploiement — jamais auto. Puis, IMMÉDIATEMENT après, lancer le backfill des groupes
-- existants (sinon brandnorm NULL partout → le fuzzy ne matche plus rien d'existant) :
--     DATABASE_URL=... node scripts/backfill-productgroup-brandnorm.js
--
-- NB : ne PAS tenter de backfiller en SQL pur (unaccent divergerait de normalizeBrand JS).

ALTER TABLE "ProductGroup" ADD COLUMN IF NOT EXISTS brandnorm text;

CREATE INDEX IF NOT EXISTS idx_productgroup_account_brandnorm
  ON "ProductGroup" (accountid, brandnorm);
