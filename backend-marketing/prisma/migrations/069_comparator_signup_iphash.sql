-- Anti-fraude parrainage (couche n°1) : dedup par IP d'inscription parrain/filleul.
-- On mémorise à la CRÉATION du compte conso le hash SHA-256 de l'IP d'inscription
-- (même hash que la session, cf. hashIp() côté route). Sert à NE PAS compter comme
-- filleul QUALIFIÉ un compte inscrit depuis la même machine que son parrain
-- (auto-farming depuis un seul poste). NULL-safe : l'exclusion ne joue que sur une
-- égalité réelle non-nulle (les anciens comptes sans hash restent comptés).
-- Colonnes minuscules, idempotent, NON auto-appliqué.

-- Hash de l'IP d'inscription, posé une seule fois à la création (jamais réécrit).
ALTER TABLE "ComparatorUser" ADD COLUMN IF NOT EXISTS signupiphash text;

-- Comparaison parrain↔filleuls par hash d'IP (partiel : ignore les comptes sans hash).
CREATE INDEX IF NOT EXISTS idx_comparatoruser_signupiphash
  ON "ComparatorUser" (signupiphash) WHERE signupiphash IS NOT NULL;
