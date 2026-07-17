-- 073_productgroup_subcategory.sql
--
-- Sous-catégorie (feuille de la taxonomie 2 niveaux) sur les produits du
-- comparateur. Contrat spec sous-rayons (§ audit 08/07) : `category` reste
-- l'UNIVERS (niveau 1) — l'app mobile matche dessus, ne JAMAIS l'écraser —
-- et `subcategory` porte la feuille (niveau 2, id == slug de
-- ComparatorCategory). NULL tant que la reclassification n'a pas tourné :
-- les compteurs de tuiles sous-rayons valent alors 0 et le front masque
-- la section — activation progressive, sans déploiement coordonné.

ALTER TABLE "ProductGroup" ADD COLUMN IF NOT EXISTS subcategory text;

-- Sert les compteurs par sous-rayon et la future page feuille.
CREATE INDEX IF NOT EXISTS idx_productgroup_subcategory
  ON "ProductGroup" (accountid, subcategory);
