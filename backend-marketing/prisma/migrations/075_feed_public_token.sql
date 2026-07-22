-- 075_feed_public_token.sql
--
-- Jeton d'URL de flux PUBLIQUE par Feed (audit commercialisation 18/07/2026).
--
-- La modalité principale vendue — « FeedPlug vous fournit une URL de flux que
-- la régie récupère » — n'existait pas : l'unique endpoint d'export exige un
-- JWT utilisateur (30 min), qu'un crawler Google/Meta/Cdiscount ne peut pas
-- fournir. Ce jeton porte l'accès public en lecture seule :
--
--   GET /public/feed/{publictoken}/{platform}.csv   (route à venir)
--
-- Propriétés :
--  - opaque, ≥ 32 octets d'entropie, généré par l'application (jamais deviné
--    depuis feedid) ;
--  - révocable : régénérer le jeton invalide l'ancienne URL (rotation si une
--    URL fuit) — d'où pas de NOT NULL : NULL = URL publique désactivée ;
--  - un jeton par Feed (toutes plateformes d'export accessibles via le même
--    jeton, le path porte la plateforme).

ALTER TABLE "Feed" ADD COLUMN IF NOT EXISTS publictoken text;

-- Résolution du feed par jeton (chemin chaud de la route publique) + unicité.
CREATE UNIQUE INDEX IF NOT EXISTS idx_feed_publictoken
  ON "Feed" (publictoken) WHERE publictoken IS NOT NULL;
