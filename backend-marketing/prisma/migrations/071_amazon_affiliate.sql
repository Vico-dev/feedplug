-- 071_amazon_affiliate.sql
--
-- Amazon comme SECONDE OFFRE sur les fiches du comparateur (et non comme source de
-- catalogue : Amazon ne fournit aucun flux produit, on interroge produit par produit).
--
-- Deux tables, deux durées de vie très différentes — c'est le point important :
--
--  1. "AmazonAsinMap"  : correspondance GTIN -> ASIN. PERMANENTE.
--     Un ASIN ne change pas. Ce n'est PAS de la donnée de prix, donc la licence
--     Associates autorise à la conserver. C'est ce cache qui protège le quota :
--     la résolution GTIN->ASIN coûte 1 requête searchItems par produit, et on ne
--     veut la payer qu'une seule fois. On mémorise aussi les ÉCHECS (notfound)
--     pour ne pas re-brûler du quota sur un produit absent d'Amazon.
--
--  2. "AmazonOffer"    : prix/dispo courants. ÉPHÉMÈRE — 24 h MAXIMUM.
--     La licence Amazon Associates INTERDIT de conserver des données de prix
--     au-delà de 24 h. `fetchedat` est donc la colonne de conformité : le code
--     refuse de servir une offre plus vieille que 24 h, et un purge la supprime.
--     >>> Ne JAMAIS construire d'historique de prix Amazon à partir de cette table. <<<
--     (C'est pourquoi Amazon ne peut pas alimenter les alertes de baisse de prix.)

-- 1. Correspondance GTIN -> ASIN (permanente)
CREATE TABLE IF NOT EXISTS "AmazonAsinMap" (
  id           text PRIMARY KEY,
  gtin         text NOT NULL,
  marketplace  text NOT NULL DEFAULT 'www.amazon.fr',
  asin         text,                                  -- NULL si non trouvé sur Amazon
  notfound     boolean NOT NULL DEFAULT false,        -- mémorise l'échec (économie de quota)
  resolvedat   timestamptz NOT NULL DEFAULT now(),
  createdat    timestamptz NOT NULL DEFAULT now(),
  updatedat    timestamptz NOT NULL DEFAULT now()
);

-- Un seul mapping par (gtin, marketplace) : garantit l'idempotence de la résolution.
CREATE UNIQUE INDEX IF NOT EXISTS idx_amazonasinmap_gtin_marketplace
  ON "AmazonAsinMap" (gtin, marketplace);
-- Recherche par ASIN (rafraîchissement des prix par lots).
CREATE INDEX IF NOT EXISTS idx_amazonasinmap_asin
  ON "AmazonAsinMap" (asin) WHERE asin IS NOT NULL;

-- 2. Offres Amazon courantes (ÉPHÉMÈRE — 24 h max, contrainte de licence)
CREATE TABLE IF NOT EXISTS "AmazonOffer" (
  id           text PRIMARY KEY,
  asin         text NOT NULL,
  marketplace  text NOT NULL DEFAULT 'www.amazon.fr',
  price        double precision,
  currency     text,
  instock      boolean,
  detailurl    text,                                  -- lien affilié (partnerTag inclus)
  imageurl     text,
  title        text,
  fetchedat    timestamptz NOT NULL DEFAULT now(),    -- COLONNE DE CONFORMITÉ (24 h)
  createdat    timestamptz NOT NULL DEFAULT now(),
  updatedat    timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_amazonoffer_asin_marketplace
  ON "AmazonOffer" (asin, marketplace);
-- Sert le filtre de fraîcheur (< 24 h) et la purge de conformité.
CREATE INDEX IF NOT EXISTS idx_amazonoffer_fetchedat
  ON "AmazonOffer" (fetchedat);
