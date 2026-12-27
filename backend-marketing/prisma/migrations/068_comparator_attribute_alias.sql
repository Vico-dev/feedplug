-- 068_comparator_attribute_alias.sql
-- Table d'alias d'attributs, CURÉE (proposition IA/humain -> validation -> INSERT, jamais auto).
-- Usage immédiat : canonicaliser la MARQUE au-delà de la normalisation accents/ponctuation
-- (migration 066). « NIKE Inc. » / « Nike SARL » -> « nike » : ce que brandnorm seul ne fait pas.
-- Générique (colonne `attribute`) pour resservir aux alias couleur/matière plus tard.
--
-- ⚠️ Idempotente, appliquée À LA MAIN (cloud-sql-proxy + psql), jamais auto.
-- Après application + seed des alias, RE-LANCER le backfill brandnorm (il canonicalise
-- désormais) pour propager aux groupes existants :
--     DATABASE_URL=... node scripts/backfill-productgroup-brandnorm.js

CREATE TABLE IF NOT EXISTS "ComparatorAttributeAlias" (
  attribute  text        NOT NULL,          -- ex. 'marque'
  aliasnorm  text        NOT NULL,          -- forme normalisée d'une variante (normalizeBrand), ex. 'nike inc'
  canonical  text        NOT NULL,          -- forme canonique cible (brandnorm), ex. 'nike'
  createdat  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (attribute, aliasnorm)
);

-- Seeds d'EXEMPLE (à remplacer par la vraie liste curée à partir de scripts/sample-mode-catalogue.sql
-- §5 « Top marques »). NE PAS considérer comme exhaustifs.
INSERT INTO "ComparatorAttributeAlias" (attribute, aliasnorm, canonical) VALUES
  ('marque', 'nike inc',       'nike'),
  ('marque', 'adidas ag',      'adidas'),
  ('marque', 'l oreal paris',  'l oreal'),
  ('marque', 'calvin klein inc','calvin klein')
ON CONFLICT (attribute, aliasnorm) DO NOTHING;
