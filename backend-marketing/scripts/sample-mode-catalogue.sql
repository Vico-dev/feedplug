-- sample-mode-catalogue.sql — READ-ONLY (que des SELECT). Ne modifie RIEN.
-- Échantillonnage de l'univers Mode (~1 940 produits) pour décider quels sous-rayons et
-- quelles facettes portent >= 30 produits AVANT de seeder (règle d'or : jamais de nœud thin).
--
-- Usage :
--   cloud-sql-proxy ... &
--   psql "$DATABASE_URL" -f scripts/sample-mode-catalogue.sql
--
-- Heuristique par mots-clés sur normtitle (déjà minuscule + sans accents, cf. normalizeTitle).
-- C'est un PREMIER ORDRE de grandeur pour l'arbitrage de seed ; la classification fine
-- reste le job de l'IA (Tier B). Le bucket est prioritaire (un seul type par produit).

\echo ''
\echo '===== 0. Total univers Mode + taux multi-marchands global ====='
SELECT
  count(*)                                                              AS total_mode,
  count(*) FILTER (WHERE pg.offercount > 1)                             AS multi_marchands,
  round(100.0 * count(*) FILTER (WHERE pg.offercount > 1) / NULLIF(count(*),0), 1) AS pct_multi
FROM "ProductGroup" pg
JOIN "ProductGroupCategory" pgc ON pgc.groupid = pg.id
WHERE pgc.categoryid = 'mode';

\echo ''
\echo '===== 1. Distribution par type-produit candidat (>= 30 = sous-rayon viable) ====='
WITH m AS (
  SELECT pg.id, pg.normtitle, pg.offercount
  FROM "ProductGroup" pg
  JOIN "ProductGroupCategory" pgc ON pgc.groupid = pg.id
  WHERE pgc.categoryid = 'mode'
), bucketed AS (
  SELECT id, offercount,
    CASE
      WHEN normtitle ~ '(sac a main|handbag)'                          THEN 'sac-a-main'
      WHEN normtitle ~ '(sac a dos|backpack)'                          THEN 'sac-a-dos'
      WHEN normtitle ~ '(portefeuille|porte monnaie|wallet)'           THEN 'portefeuille'
      WHEN normtitle ~ '(sneaker|basket)'                              THEN 'sneakers'
      WHEN normtitle ~ '(chaussure|escarpin|mocassin|botte|boot|shoe)' THEN 'chaussures'
      WHEN normtitle ~ '(montre|watch)'                                THEN 'montre'
      WHEN normtitle ~ '(ceinture|belt)'                               THEN 'ceinture'
      WHEN normtitle ~ '(lunette|sunglass)'                            THEN 'lunettes-de-soleil'
      WHEN normtitle ~ '(bijou|bracelet|collier|bague|boucle|pendentif|jewel)' THEN 'bijoux'
      ELSE '(non bucketé)'
    END AS type_produit
  FROM m
)
SELECT type_produit,
       count(*)                                                        AS produits,
       count(*) FILTER (WHERE offercount > 1)                          AS multi_marchands,
       round(100.0 * count(*) FILTER (WHERE offercount > 1) / NULLIF(count(*),0), 1) AS pct_multi
FROM bucketed
GROUP BY type_produit
ORDER BY produits DESC;

\echo ''
\echo '===== 2. Split GENRE par type (pour les slugs genrés type-femme/-homme : >= 30 requis) ====='
WITH m AS (
  SELECT pg.id, pg.normtitle
  FROM "ProductGroup" pg
  JOIN "ProductGroupCategory" pgc ON pgc.groupid = pg.id
  WHERE pgc.categoryid = 'mode'
), bucketed AS (
  SELECT
    CASE
      WHEN normtitle ~ '(sac a main|handbag)'                          THEN 'sac-a-main'
      WHEN normtitle ~ '(sac a dos|backpack)'                          THEN 'sac-a-dos'
      WHEN normtitle ~ '(portefeuille|porte monnaie|wallet)'           THEN 'portefeuille'
      WHEN normtitle ~ '(sneaker|basket)'                              THEN 'sneakers'
      WHEN normtitle ~ '(chaussure|escarpin|mocassin|botte|boot|shoe)' THEN 'chaussures'
      WHEN normtitle ~ '(montre|watch)'                                THEN 'montre'
      WHEN normtitle ~ '(ceinture|belt)'                               THEN 'ceinture'
      WHEN normtitle ~ '(lunette|sunglass)'                            THEN 'lunettes-de-soleil'
      WHEN normtitle ~ '(bijou|bracelet|collier|bague|boucle|pendentif|jewel)' THEN 'bijoux'
      ELSE '(non bucketé)'
    END AS type_produit,
    CASE
      WHEN normtitle ~ 'femme'              THEN 'femme'
      WHEN normtitle ~ 'homme'              THEN 'homme'
      WHEN normtitle ~ '(enfant|kids|bebe)' THEN 'enfant'
      ELSE '(non genré)'
    END AS genre
  FROM m
)
SELECT type_produit, genre, count(*) AS produits
FROM bucketed
WHERE type_produit <> '(non bucketé)'
GROUP BY type_produit, genre
ORDER BY type_produit, produits DESC;

\echo ''
\echo '===== 3. Matière détectée (faisabilité facette type x matiere) ====='
WITH m AS (
  SELECT pg.normtitle
  FROM "ProductGroup" pg
  JOIN "ProductGroupCategory" pgc ON pgc.groupid = pg.id
  WHERE pgc.categoryid = 'mode'
)
SELECT
  CASE
    WHEN normtitle ~ '(cuir|leather)'          THEN 'cuir'
    WHEN normtitle ~ '(daim|suede|nubuck)'     THEN 'daim'
    WHEN normtitle ~ '(toile|canvas|coton|cotton|textile)' THEN 'textile'
    WHEN normtitle ~ '(acier|inox|metal|steel)' THEN 'metal'
    ELSE '(non détecté)'
  END AS matiere,
  count(*) AS produits
FROM m
GROUP BY 1
ORDER BY produits DESC;

\echo ''
\echo '===== 4. Couleur déjà extraite (attributes->>color) — faisabilité facette couleur ====='
SELECT pg.attributes->>'color' AS couleur, count(*) AS produits
FROM "ProductGroup" pg
JOIN "ProductGroupCategory" pgc ON pgc.groupid = pg.id
WHERE pgc.categoryid = 'mode' AND pg.attributes ? 'color'
GROUP BY 1
ORDER BY produits DESC
LIMIT 25;

\echo ''
\echo '===== 5. Marques : brutes distinctes vs collapse lower (aperçu du gain brandnorm) ====='
SELECT
  count(DISTINCT brand)                       AS marques_brutes,
  count(DISTINCT lower(btrim(brand)))         AS marques_lower,
  count(*) FILTER (WHERE brand IS NULL)        AS produits_sans_marque
FROM "ProductGroup" pg
JOIN "ProductGroupCategory" pgc ON pgc.groupid = pg.id
WHERE pgc.categoryid = 'mode';

\echo '--- Top 25 marques (brutes) ---'
SELECT brand, count(*) AS produits
FROM "ProductGroup" pg
JOIN "ProductGroupCategory" pgc ON pgc.groupid = pg.id
WHERE pgc.categoryid = 'mode' AND brand IS NOT NULL
GROUP BY brand
ORDER BY produits DESC
LIMIT 25;
