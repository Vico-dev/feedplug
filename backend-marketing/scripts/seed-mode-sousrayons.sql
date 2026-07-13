-- seed-mode-sousrayons.sql — SEED des sous-rayons Mode (Phase 1), data-driven.
-- ⚠️ VALIDATION HUMAINE REQUISE AVANT DE LANCER (règle d'or : taxonomie curée, slugs figés).
-- Les slugs sont des IDENTIFIANTS MÉTIER FIGÉS (id == slug) : pas de renommage indolore après coup.
-- Prérequis : migration 070 (parentid) appliquée.
-- Usage (après validation) : psql "$DATABASE_URL" -f scripts/seed-mode-sousrayons.sql
--
-- Fondé sur l'échantillonnage du 13/07 (scripts/sample-mode-catalogue.sql, bucketing corrigé) :
--   sacs 1176 (8,2% multi) · bijoux 469 (60,8% multi) · petite-maroquinerie 176 (2,8% multi).
-- Tous >= 30 → viables. Effort SEO/éditorial à concentrer sur BIJOUX (vraie profondeur multi-marchands).
--
-- ⚠️ Ce seed CRÉE seulement les catégories. Il ne CLASSE PAS les produits dedans : les 1940
-- produits Mode restent classés au niveau univers 'mode' tant qu'une RECLASSIFICATION (mots-clés
-- ou IA, mode 'refine' de runAiEnrichment) ne les affecte pas aux feuilles. Sans ça, les pages
-- /category/sacs|bijoux|petite-maroquinerie seront VIDES. Voir roadmap.

INSERT INTO "ComparatorCategory" (id, slug, labelfr, labelen, icon, position, parentid) VALUES
  ('bijoux',              'bijoux',              'Bijoux',              'Jewelry',            'Gem',        1, 'mode'),
  ('sacs',                'sacs',                'Sacs',                'Bags',               'ShoppingBag',2, 'mode'),
  ('petite-maroquinerie', 'petite-maroquinerie', 'Petite maroquinerie', 'Small leather goods','Wallet',     3, 'mode')
ON CONFLICT (id) DO NOTHING;
