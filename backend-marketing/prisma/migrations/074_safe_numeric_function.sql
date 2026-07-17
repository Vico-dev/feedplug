-- 074_safe_numeric_function.sql
--
-- Parsing robuste des champs prix textuels des flux marchands.
--
-- Incident du 17/07/2026 : un flux AWIN fraîchement onboardé envoie
-- rrp_price = "1199.00 EUR" (devise DANS le champ). Le cast brut
-- `(customfields->>'rrp_price')::numeric` fait alors échouer TOUTE la
-- requête (22P02) → /deals et le feed perso répondent 500 à cause d'UNE
-- ligne sale. Avec 60+ programmes AWIN, on ne contrôle pas la propreté
-- des flux : le parsing doit être défensif côté lecture.
--
-- Règles : on garde chiffres/séparateurs, le DERNIER séparateur ('.' ou
-- ',') est la décimale, l'autre est un séparateur de milliers. Tout ce
-- qui reste imparsable → NULL (une ligne sale perd son signal de baisse,
-- elle ne casse plus la requête).
--   '1199.00 EUR' → 1199.00   '1 199,00 €' → 1199.00
--   '1.199,00'    → 1199.00   '1,199.00'   → 1199.00
--   'N/A' / ''    → NULL

CREATE OR REPLACE FUNCTION feedplug_safe_numeric(raw text)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
AS $$
DECLARE
  cleaned text;
BEGIN
  IF raw IS NULL THEN RETURN NULL; END IF;
  cleaned := regexp_replace(raw, '[^0-9.,-]', '', 'g');
  IF cleaned IS NULL OR cleaned = '' THEN RETURN NULL; END IF;
  IF position(',' in cleaned) > 0 AND position(',' in cleaned) > position('.' in cleaned) THEN
    -- la virgule est la décimale (formats FR/EU) : les points sont des milliers
    cleaned := replace(replace(cleaned, '.', ''), ',', '.');
  ELSE
    -- le point est la décimale (ou pas de décimale) : les virgules sont des milliers
    cleaned := replace(cleaned, ',', '');
  END IF;
  RETURN NULLIF(cleaned, '')::numeric;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;
