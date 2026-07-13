-- 070_comparator_category_parent.sql
-- Taxonomie 2 niveaux du comparateur : ajoute parentid sur ComparatorCategory.
-- Les 10 univers actuels restent niveau 1 (parentid IS NULL). Les sous-rayons pointent
-- vers leur univers via parentid. 2 niveaux pour l'instant (pas d'arbre récursif profond).
--
-- ⚠️ Idempotente, appliquée À LA MAIN (cloud-sql-proxy + psql), jamais auto.
-- Additive : n'impacte pas l'app mobile (contrat inchangé, parentid = champ en plus).
-- Numéro 070 : 066 (brandnorm) + 068 (alias) déjà en prod ; 067/069 = travail cashback en cours.

ALTER TABLE "ComparatorCategory" ADD COLUMN IF NOT EXISTS parentid text REFERENCES "ComparatorCategory"(id);

CREATE INDEX IF NOT EXISTS idx_comparatorcategory_parentid
  ON "ComparatorCategory" (parentid);
