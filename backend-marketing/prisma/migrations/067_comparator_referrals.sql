-- Parrainage CONSO du comparateur + déblocage du retrait cashback.
-- Modèle (décision produit) : le cashback s'accumule dès le jour 1 ; seul le cashback
-- VALIDÉ par AWIN est retirable ; le retrait est VERROUILLÉ jusqu'à l'une des deux voies :
--   (a) ouverture globale au lancement officiel (flag env CASHBACK_WITHDRAWALS_OPEN), OU
--   (b) déblocage anticipé : le user a parrainé >= 5 filleuls confirmés.
-- Colonnes minuscules, idempotent. Population SÉPARÉE du B2B.

-- Code de parrainage propre à chaque user (porté dans le lien ?ref=CODE).
ALTER TABLE "ComparatorUser" ADD COLUMN IF NOT EXISTS referralcode text;

-- Code du parrain (= son referralcode), renseigné UNIQUEMENT à la création du compte.
ALTER TABLE "ComparatorUser" ADD COLUMN IF NOT EXISTS referredby text;

-- Horodatage du déblocage anticipé (sticky : une fois atteint, ne se re-verrouille pas
-- même si un filleul supprime son compte). NULL = pas encore débloqué par parrainage.
ALTER TABLE "ComparatorUser" ADD COLUMN IF NOT EXISTS withdrawunlockedat timestamptz;

-- Unicité du code (partiel : les anciens comptes sans code n'entrent pas en conflit).
CREATE UNIQUE INDEX IF NOT EXISTS idx_comparatoruser_referralcode
  ON "ComparatorUser" (referralcode) WHERE referralcode IS NOT NULL;

-- Comptage rapide des filleuls d'un parrain.
CREATE INDEX IF NOT EXISTS idx_comparatoruser_referredby
  ON "ComparatorUser" (referredby) WHERE referredby IS NOT NULL;
