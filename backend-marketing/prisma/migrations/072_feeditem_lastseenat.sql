-- 072_feeditem_lastseenat.sql
--
-- Purge des produits DÉLISTÉS (retirés du flux par le marchand).
--
-- Problème résolu : l'ingestion n'a jamais supprimé les offres absentes du flux. Un
-- produit retiré du catalogue d'un marchand restait donc en base À VIE, figé à son
-- dernier prix connu, et continuait d'être affiché sur le comparateur. Des « produits
-- zombies » : plus en vente, prix mort. Pour un comparateur de prix, c'est le pire
-- défaut possible — et ça repollue le catalogue un peu plus chaque jour.
--
-- Pourquoi une colonne DÉDIÉE et pas `updatedat` :
-- l'ingestion SKIPPE les produits inchangés (comparaison de `contenthash`) — leur
-- `updatedat` ne bouge donc PAS. Purger sur `updatedat` supprimerait tous les produits
-- dont le prix n'a pas varié, c'est-à-dire l'essentiel du catalogue. `lastseenat` est
-- bumpé pour CHAQUE produit VU dans le flux, qu'il ait changé ou non : c'est le seul
-- marqueur fiable de « présent dans le flux ».

ALTER TABLE "FeedItem" ADD COLUMN IF NOT EXISTS lastseenat timestamptz;

-- Sert la purge : trouver les items d'un flux non revus lors du dernier run.
CREATE INDEX IF NOT EXISTS idx_feeditem_feedid_lastseenat
  ON "FeedItem" (feedid, lastseenat);

-- Amorçage : les offres existantes sont considérées comme vues à leur dernière mise à
-- jour. Sans ça, le premier run purgerait tout ce qui n'a pas été revu immédiatement.
UPDATE "FeedItem" SET lastseenat = updatedat WHERE lastseenat IS NULL;
