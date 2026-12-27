'use strict';

/**
 * domains/comparator/matching.js — Matching produit cross-marchands pour le comparateur CSS.
 *
 * Contexte : pour devenir CSS Google, Feedplug opère un comparateur de prix public
 * alimenté par des flux marchands (AWIN), tous ingérés sous le compte interne
 * « comparator ». Chaque `FeedItem` ingéré = une offre marchand ; le rôle de ce
 * module est de regrouper les offres d'un MÊME produit sous un `ProductGroup`
 * (produit canonique), pour pouvoir afficher « ce produit chez N marchands ».
 *
 * Matching en CASCADE, du plus sûr au plus flou :
 *   1. GTIN/EAN exact      (confiance 95) — clé universelle, find-or-create idempotent.
 *   2. MPN + marque        (confiance 88) — fallback sans GTIN.
 *   3. Titre fuzzy + marque (confiance 70) — trigrammes pg_trgm, gardé par marque.
 *   4. Sinon : nouveau groupe « seed » (l'offre crée son propre produit canonique).
 *
 * Conventions du repo : fonctions pures + SQL brut via `prisma.$queryRawUnsafe`
 * (params typés `$1::text`), ids générés via `crypto.randomUUID()`, colonnes
 * PostgreSQL en minuscules. `prisma` est injecté en premier argument.
 *
 * Idempotent : ré-exécuter la réconciliation sur un flux ré-attache les offres aux
 * mêmes groupes (GTIN via ON CONFLICT, MPN/fuzzy via lookup).
 */

const crypto = require('crypto');

const CONFIDENCE = { gtin: 95, mpn_brand: 88, fuzzy_title: 70, seed: 100 };
// Similarité trigramme minimale (pg_trgm) pour rapprocher deux titres de la même marque.
const FUZZY_SIM_THRESHOLD = 0.55;
// Taille des lots d'écriture de reconcileFeed (création de groupes + attaches).
const MATCH_WRITE_BATCH = 500;
// Chunk des refresh d'agrégats set-based (borne le tableau ANY($1::text[])).
const GROUP_REFRESH_CHUNK = 5000;
// Plafond d'offres traitées par réconciliation de flux (garde-fou mémoire).
function reconcileDefaultLimit() {
  return Number(process.env.COMPARATOR_RECONCILE_LIMIT || 200000);
}
// Taille des TRANCHES de scan de reconcileFeed (fix OOM flux 70k+) : les offres
// du flux sont paginées par keyset (id > dernier vu) et les index GTIN/MPN/fuzzy
// sont résolus par lookups SQL batchés PAR TRANCHE — plus aucun préchargement
// du compte entier en mémoire.
function reconcileScanChunk() {
  return Math.max(1, Number(process.env.COMPARATOR_MATCH_SCAN_CHUNK || 2000));
}

/** Retire les accents d'une chaîne (NFD + suppression des diacritiques). */
function stripAccents(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * Normalise un GTIN/EAN : ne garde que les chiffres, valide la longueur
 * (8/12/13/14) et aligne sur GTIN-14 (left-pad), pour que l'UPC-12 et l'EAN-13
 * d'un même produit tombent sur la même clé. Retourne null si invalide.
 */
function normalizeGtin(raw) {
  if (raw == null) return null;
  const digits = String(raw).replace(/\D/g, '');
  if (![8, 12, 13, 14].includes(digits.length)) return null;
  if (/^0+$/.test(digits)) return null; // que des zéros = bidon
  return digits.padStart(14, '0');
}

/** Normalise un titre pour le matching fuzzy : minuscules, sans accents ni ponctuation. */
function normalizeTitle(raw) {
  if (!raw) return '';
  return stripAccents(String(raw).toLowerCase())
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalise une marque (minuscules, sans accents ni ponctuation). */
function normalizeBrand(raw) {
  if (!raw) return null;
  const b = stripAccents(String(raw).toLowerCase()).replace(/[^a-z0-9]+/g, ' ').trim();
  return b || null;
}

/**
 * Canonicalise une marque DÉJÀ normalisée via la table d'alias (`ComparatorAttributeAlias`,
 * attribut 'marque') : « nike inc » / « nike sarl » → « nike ». C'est le cran au-dessus de
 * `normalizeBrand`, qui ne couvre que accents/ponctuation/espaces. Sans map (ou clé absente),
 * renvoie la marque normalisée inchangée → 100 % rétrocompatible avec le comportement
 * brandnorm seul. La map est chargée UNE fois par run (loadBrandAliasMap), pas par offre.
 */
function canonicalizeBrand(brandNorm, aliasMap) {
  if (!brandNorm) return brandNorm;
  return (aliasMap && aliasMap.get(brandNorm)) || brandNorm;
}

/**
 * Clé de marque pour le blocking : normalisée PUIS canonicalisée par alias. Point d'entrée
 * unique — write (création de groupe) et read (blocking) DOIVENT passer par ici pour que les
 * deux côtés de la comparaison utilisent exactement la même clé.
 */
function brandKey(raw, aliasMap) {
  return canonicalizeBrand(normalizeBrand(raw), aliasMap);
}

/** Charge la map alias→canonique des marques (une fois par réconciliation de flux). */
async function loadBrandAliasMap(prisma) {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT aliasnorm, canonical FROM "ComparatorAttributeAlias" WHERE attribute = 'marque'`
  );
  const m = new Map();
  for (const r of rows) if (r.aliasnorm) m.set(r.aliasnorm, r.canonical);
  return m;
}

// ---------------------------------------------------------------------------
// Fuzzy titre EN MÉMOIRE (réplique pg_trgm) — cœur du reconcileFeed par tranches.
//
// Avant : une requête `similarity(normtitle, $x) ... normtitle % $x` PAR offre
// sans GTIN (~1,3 offre/s sur 12k offres). Maintenant : les candidats (groupes
// sans GTIN, chargés par MARQUE de la tranche + seeds du run) sont indexés par
// trigramme inversé ; chaque offre est résolue en mémoire avec la MÊME formule
// que pg_trgm. Les offres SANS marque passent par un lookup SQL batché (le jeu
// de candidats — tout le compte — n'est pas bornable en mémoire).
// ---------------------------------------------------------------------------

/**
 * Trigrammes pg_trgm d'une chaîne DÉJÀ normalisée par normalizeTitle (minuscules,
 * alphanumérique + espaces). Réplique show_trgm : chaque mot est paddé de deux
 * espaces devant et un derrière, puis découpé en fenêtres de 3 ; le résultat est
 * un ensemble (doublons dédupliqués), ex. 'abc' → {'  a', ' ab', 'abc', 'bc '}.
 */
function trigramsOf(normStr) {
  const set = new Set();
  if (!normStr) return set;
  for (const word of String(normStr).split(' ')) {
    if (!word) continue;
    const padded = '  ' + word + ' ';
    for (let i = 0; i + 3 <= padded.length; i++) set.add(padded.slice(i, i + 3));
  }
  return set;
}

/** Similarité pg_trgm entre deux ensembles de trigrammes : |∩| / |∪|. */
function trigramSimilarity(aSet, bSet) {
  if (!aSet.size || !bSet.size) return 0;
  const [small, large] = aSet.size <= bSet.size ? [aSet, bSet] : [bSet, aSet];
  let shared = 0;
  for (const t of small) if (large.has(t)) shared++;
  return shared / (aSet.size + bSet.size - shared);
}

/**
 * Index inversé trigramme → candidats, équivalent en mémoire de la requête
 * `findGroupByFuzzyTitle` : candidats = groupes sans GTIN à normtitle non nul ;
 * filtre par marque canonique si fournie (sinon tous, comme le SQL avec $3 NULL) ;
 * retourne le meilleur candidat à similarité >= seuil.
 *
 * search() accumule |∩| par candidat en parcourant les listes de postings des
 * trigrammes de la requête (même principe qu'un index GIN pg_trgm), puis calcule
 * sim = |∩| / (|A| + |B| - |∩|). Le buffer de comptage est réutilisé entre les
 * appels (reset via la liste des candidats touchés) : O(postings visités), pas
 * O(nb candidats).
 */
class TitleTrigramIndex {
  constructor() {
    this.ids = [];       // groupId par candidat
    this.brands = [];    // brandnorm par candidat (null accepté)
    this.sizes = [];     // |trigrammes| par candidat
    this.postings = new Map(); // trigramme -> indices de candidats
    this._counts = [];   // buffer de comptage réutilisé (remis à zéro via _touched)
    this._touched = [];
  }

  /** Ajoute un candidat (no-op si le titre normalisé ne produit aucun trigramme). */
  add(groupId, normTitle, brandNorm) {
    const tris = trigramsOf(normTitle);
    if (!tris.size) return;
    const idx = this.ids.length;
    this.ids.push(groupId);
    this.brands.push(brandNorm || null);
    this.sizes.push(tris.size);
    this._counts.push(0);
    for (const t of tris) {
      let list = this.postings.get(t);
      if (!list) { list = []; this.postings.set(t, list); }
      list.push(idx);
    }
  }

  /**
   * Meilleur groupe à similarité >= threshold pour ce titre normalisé.
   * `brandNorm` non nul = ne considère que les candidats de cette marque
   * (sémantique de la clause `$3::text IS NULL OR brandnorm = $3::text`).
   */
  search(normTitle, brandNorm, threshold) {
    const best = this.searchBest(normTitle, brandNorm, threshold);
    return best ? best.id : null;
  }

  /**
   * Comme search(), mais retourne `{ id, sim }` — la similarité permet de
   * départager plusieurs sources de candidats (index de tranche, seeds du run,
   * lookup SQL) en gardant « meilleure similarité gagne ».
   */
  searchBest(normTitle, brandNorm, threshold) {
    const tris = trigramsOf(normTitle);
    if (!tris.size) return null;
    const counts = this._counts;
    const touched = this._touched;
    for (const t of tris) {
      const list = this.postings.get(t);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const idx = list[i];
        if (counts[idx] === 0) touched.push(idx);
        counts[idx]++;
      }
    }
    let bestId = null;
    let bestSim = 0;
    let bestIdx = Infinity;
    for (let i = 0; i < touched.length; i++) {
      const idx = touched[i];
      const shared = counts[idx];
      counts[idx] = 0; // reset AVANT les filtres : le buffer doit repartir propre
      if (brandNorm != null && this.brands[idx] !== brandNorm) continue;
      const sim = shared / (tris.size + this.sizes[idx] - shared);
      if (sim < threshold) continue;
      // Départage : meilleure similarité, puis ordre d'insertion (déterministe).
      if (sim > bestSim || (sim === bestSim && idx < bestIdx)) {
        bestSim = sim;
        bestId = this.ids[idx];
        bestIdx = idx;
      }
    }
    touched.length = 0;
    return bestId != null ? { id: bestId, sim: bestSim } : null;
  }
}

/**
 * GTIN : find-or-create idempotent via la contrainte unique (accountid, gtin).
 * ON CONFLICT DO UPDATE (touche updatedat) garantit un RETURNING id dans tous les cas.
 */
async function findOrCreateGroupByGtin(prisma, accountId, gtin, item, aliasMap) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const title = item.title || item.originid || item.id;
  const rows = await prisma.$queryRawUnsafe(`
    INSERT INTO "ProductGroup" (id, accountid, gtin, canonicaltitle, normtitle, brand, brandnorm, imageurl, category, offercount, createdat, updatedat)
    VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $9::text, $7::text, NULL, 0, $8::timestamptz, $8::timestamptz)
    ON CONFLICT (accountid, gtin) DO UPDATE SET updatedat = EXCLUDED.updatedat
    RETURNING id
  `, id, accountId, gtin, title, normalizeTitle(title), item.brand || null, item.imageurl || null, now, brandKey(item.brand, aliasMap));
  return rows[0].id;
}

/**
 * Cherche un groupe existant via une offre déjà rattachée ayant le même MPN, à marque
 * NORMALISÉE égale (accents/ponctuation/espaces neutralisés — cf. normalizeBrand). On
 * compare la marque canonique du groupe (`pg.brandnorm`), pas la marque brute de l'offre :
 * « L'Oréal » et « L Oreal » convergent alors sur le même groupe au lieu de dupliquer.
 */
async function findGroupByMpnBrand(prisma, accountId, mpn, brandRaw, aliasMap) {
  const brand = brandKey(brandRaw, aliasMap);
  if (!brand) return null;
  const rows = await prisma.$queryRawUnsafe(`
    SELECT fi.groupid
    FROM "FeedItem" fi
    JOIN "Feed" f ON f.id = fi.feedid
    JOIN "ProductGroup" pg ON pg.id = fi.groupid
    WHERE f.accountid = $1::text
      AND fi.groupid IS NOT NULL
      AND lower(fi.mpn) = lower($2::text)
      AND pg.brandnorm = $3::text
    ORDER BY fi.groupid ASC
    LIMIT 1
  `, accountId, mpn, brand);
  return rows[0]?.groupid || null;
}

/**
 * Cherche un groupe existant (sans GTIN) dont le titre canonique est proche du titre
 * de l'offre, à marque égale. Utilise la similarité trigramme pg_trgm.
 */
async function findGroupByFuzzyTitle(prisma, accountId, normTitle, brandRaw, aliasMap) {
  const brand = brandKey(brandRaw, aliasMap);
  const rows = await prisma.$queryRawUnsafe(`
    SELECT id, similarity(normtitle, $2::text) AS sim
    FROM "ProductGroup"
    WHERE accountid = $1::text
      AND gtin IS NULL
      AND normtitle IS NOT NULL
      AND ($3::text IS NULL OR brandnorm = $3::text)
      AND normtitle % $2::text
      AND similarity(normtitle, $2::text) >= $4::double precision
    ORDER BY sim DESC
    LIMIT 1
  `, accountId, normTitle, brand || null, FUZZY_SIM_THRESHOLD);
  return rows[0]?.id || null;
}

/** Crée un nouveau produit canonique (sans GTIN) — l'offre « seed » d'un produit. */
async function createGroup(prisma, accountId, item, aliasMap) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const title = item.title || item.originid || item.id;
  await prisma.$executeRawUnsafe(`
    INSERT INTO "ProductGroup" (id, accountid, gtin, canonicaltitle, normtitle, brand, brandnorm, imageurl, category, offercount, createdat, updatedat)
    VALUES ($1::text, $2::text, NULL, $3::text, $4::text, $5::text, $8::text, $6::text, NULL, 0, $7::timestamptz, $7::timestamptz)
  `, id, accountId, title, normalizeTitle(title), item.brand || null, item.imageurl || null, now, brandKey(item.brand, aliasMap));
  return id;
}

/** Rattache une offre (FeedItem) à un groupe + trace la stratégie/confiance. */
async function attachItemToGroup(prisma, itemId, groupId, strategy, confidence) {
  await prisma.$executeRawUnsafe(`
    UPDATE "FeedItem"
    SET groupid = $1::text, matchstrategy = $2::text, matchconfidence = $3::int
    WHERE id = $4::text
  `, groupId, strategy, confidence, itemId);
}

/**
 * Recalcule les champs dénormalisés d'un groupe à partir de ses offres :
 * nombre d'offres, prix le plus bas, devise, et complète titre/image/marque si vides.
 */
async function refreshGroupAggregates(prisma, groupId) {
  // 1. Champs globaux du produit canonique : nb d'offres + complétion titre/image/marque.
  //    (Le prix n'est PLUS ici : il est par pays, cf. étape 2 — devises jamais mélangées.)
  //    NB : `brandnorm` est posé à la création du groupe (normalizeBrand en JS). Il n'est
  //    PAS recalculé ici si `brand` est complété a posteriori (seed sans marque puis offre
  //    avec marque) : ce groupe garde brandnorm NULL et retombe alors sur un matching par
  //    titre seul. Cas de bord marginal, résolu par la canonicalisation d'alias (Tier A).
  await prisma.$executeRawUnsafe(`
    UPDATE "ProductGroup" pg SET
      offercount = sub.cnt,
      canonicaltitle = COALESCE(NULLIF(pg.canonicaltitle, ''), sub.sample_title),
      imageurl = COALESCE(pg.imageurl, sub.sample_image),
      brand = COALESCE(pg.brand, sub.sample_brand),
      updatedat = NOW()
    FROM (
      SELECT
        count(*)::int AS cnt,
        (array_agg(title)    FILTER (WHERE title IS NOT NULL))[1]    AS sample_title,
        (array_agg(imageurl) FILTER (WHERE imageurl IS NOT NULL))[1] AS sample_image,
        (array_agg(brand)    FILTER (WHERE brand IS NOT NULL))[1]    AS sample_brand
      FROM "FeedItem"
      WHERE groupid = $1::text AND sourceactive = true
    ) sub
    WHERE pg.id = $1::text
  `, groupId);

  // 2. Prix le plus bas PAR PAYS (jointure FeedSource.countrycode, filtre price > 0).
  await prisma.$executeRawUnsafe(`
    INSERT INTO "ProductGroupCountryPrice" (groupid, countrycode, lowestprice, currency, offercount, updatedat)
    SELECT
      $1::text,
      COALESCE(fs.countrycode, '') AS cc,
      min(fi.price) AS lowestprice,
      (array_agg(fi.currency ORDER BY fi.price ASC NULLS LAST) FILTER (WHERE fi.currency IS NOT NULL))[1] AS currency,
      count(*)::int AS offercount,
      NOW()
    FROM "FeedItem" fi
    JOIN "Feed" f        ON f.id = fi.feedid
    JOIN "FeedSource" fs ON fs.id = f.sourceid
    WHERE fi.groupid = $1::text AND fi.sourceactive = true AND fi.price > 0
    GROUP BY COALESCE(fs.countrycode, '')
    ON CONFLICT (groupid, countrycode)
    DO UPDATE SET lowestprice = EXCLUDED.lowestprice, currency = EXCLUDED.currency,
                  offercount = EXCLUDED.offercount, updatedat = EXCLUDED.updatedat
  `, groupId);

  // 3. Purge des lignes pays devenues vides (offres retirées ou prix tombés à 0).
  await prisma.$executeRawUnsafe(`
    DELETE FROM "ProductGroupCountryPrice" pgcp
    WHERE pgcp.groupid = $1::text
      AND NOT EXISTS (
        SELECT 1 FROM "FeedItem" fi
        JOIN "Feed" f        ON f.id = fi.feedid
        JOIN "FeedSource" fs ON fs.id = f.sourceid
        WHERE fi.groupid = $1::text AND fi.sourceactive = true AND fi.price > 0
          AND COALESCE(fs.countrycode, '') = pgcp.countrycode
      )
  `, groupId);
}

/**
 * Version SET-BASED de refreshGroupAggregates pour une LISTE de groupes.
 * Même sémantique, mais 4 requêtes par chunk de GROUP_REFRESH_CHUNK groupes au
 * lieu de 3 requêtes PAR groupe (c'était le premier poste de coût du matching :
 * ~3 requêtes d'agrégation × N offres). Utilisée par reconcileFeed/detachFeed.
 */
async function refreshGroupAggregatesBatch(prisma, groupIds) {
  const ids = Array.from(new Set((groupIds || []).filter(Boolean)));
  for (let s = 0; s < ids.length; s += GROUP_REFRESH_CHUNK) {
    const part = ids.slice(s, s + GROUP_REFRESH_CHUNK);

    // 1. Champs globaux (offercount + complétion titre/image/marque), groupés.
    await prisma.$executeRawUnsafe(`
      UPDATE "ProductGroup" pg SET
        offercount = sub.cnt,
        canonicaltitle = COALESCE(NULLIF(pg.canonicaltitle, ''), sub.sample_title),
        imageurl = COALESCE(pg.imageurl, sub.sample_image),
        brand = COALESCE(pg.brand, sub.sample_brand),
        updatedat = NOW()
      FROM (
        SELECT
          groupid,
          count(*)::int AS cnt,
          (array_agg(title)    FILTER (WHERE title IS NOT NULL))[1]    AS sample_title,
          (array_agg(imageurl) FILTER (WHERE imageurl IS NOT NULL))[1] AS sample_image,
          (array_agg(brand)    FILTER (WHERE brand IS NOT NULL))[1]    AS sample_brand
        FROM "FeedItem"
        WHERE groupid = ANY($1::text[]) AND sourceactive = true
        GROUP BY groupid
      ) sub
      WHERE pg.id = sub.groupid
    `, part);

    // 1bis. Groupes de la liste SANS plus aucune offre (cas detachFeed) : le
    // GROUP BY ci-dessus ne produit pas de ligne pour eux — on force offercount=0
    // (la version unitaire le faisait via son sous-select sans GROUP BY).
    await prisma.$executeRawUnsafe(`
      UPDATE "ProductGroup" pg SET offercount = 0, updatedat = NOW()
      WHERE pg.id = ANY($1::text[])
        AND NOT EXISTS (SELECT 1 FROM "FeedItem" fi WHERE fi.groupid = pg.id AND fi.sourceactive = true)
    `, part);

    // 2. Prix le plus bas PAR PAYS, pour tous les groupes du chunk.
    await prisma.$executeRawUnsafe(`
      INSERT INTO "ProductGroupCountryPrice" (groupid, countrycode, lowestprice, currency, offercount, updatedat)
      SELECT
        fi.groupid,
        COALESCE(fs.countrycode, '') AS cc,
        min(fi.price) AS lowestprice,
        (array_agg(fi.currency ORDER BY fi.price ASC NULLS LAST) FILTER (WHERE fi.currency IS NOT NULL))[1] AS currency,
        count(*)::int AS offercount,
        NOW()
      FROM "FeedItem" fi
      JOIN "Feed" f        ON f.id = fi.feedid
      JOIN "FeedSource" fs ON fs.id = f.sourceid
      WHERE fi.groupid = ANY($1::text[]) AND fi.sourceactive = true AND fi.price > 0
      GROUP BY fi.groupid, COALESCE(fs.countrycode, '')
      ON CONFLICT (groupid, countrycode)
      DO UPDATE SET lowestprice = EXCLUDED.lowestprice, currency = EXCLUDED.currency,
                    offercount = EXCLUDED.offercount, updatedat = EXCLUDED.updatedat
    `, part);

    // 3. Purge des lignes pays devenues vides, pour tous les groupes du chunk.
    await prisma.$executeRawUnsafe(`
      DELETE FROM "ProductGroupCountryPrice" pgcp
      WHERE pgcp.groupid = ANY($1::text[])
        AND NOT EXISTS (
          SELECT 1 FROM "FeedItem" fi
          JOIN "Feed" f        ON f.id = fi.feedid
          JOIN "FeedSource" fs ON fs.id = f.sourceid
          WHERE fi.groupid = pgcp.groupid AND fi.sourceactive = true AND fi.price > 0
            AND COALESCE(fs.countrycode, '') = pgcp.countrycode
        )
    `, part);
  }
}

/**
 * Réconcilie UNE offre : applique la cascade et rattache l'offre à son produit canonique.
 * `item` attend les colonnes brutes (minuscules) : id, originid, title, brand, gtin, mpn, imageurl, price, currency.
 * Retourne l'id du groupe.
 */
async function reconcileItem(prisma, accountId, item, aliasMap = null) {
  // 1. GTIN exact
  const gtin = normalizeGtin(item.gtin);
  if (gtin) {
    const groupId = await findOrCreateGroupByGtin(prisma, accountId, gtin, item, aliasMap);
    await attachItemToGroup(prisma, item.id, groupId, 'gtin', CONFIDENCE.gtin);
    await refreshGroupAggregates(prisma, groupId);
    return groupId;
  }

  // 2. MPN + marque
  if (item.mpn && item.brand) {
    const found = await findGroupByMpnBrand(prisma, accountId, item.mpn, item.brand, aliasMap);
    if (found) {
      await attachItemToGroup(prisma, item.id, found, 'mpn_brand', CONFIDENCE.mpn_brand);
      await refreshGroupAggregates(prisma, found);
      return found;
    }
  }

  // 3. Titre fuzzy (gardé par marque)
  const normTitle = normalizeTitle(item.title);
  if (normTitle) {
    const found = await findGroupByFuzzyTitle(prisma, accountId, normTitle, item.brand, aliasMap);
    if (found) {
      await attachItemToGroup(prisma, item.id, found, 'fuzzy_title', CONFIDENCE.fuzzy_title);
      await refreshGroupAggregates(prisma, found);
      return found;
    }
  }

  // 4. Aucun match : l'offre crée son propre produit canonique.
  const groupId = await createGroup(prisma, accountId, item, aliasMap);
  await attachItemToGroup(prisma, item.id, groupId, 'seed', CONFIDENCE.seed);
  await refreshGroupAggregates(prisma, groupId);
  return groupId;
}

// Colonnes (et casts) des créations de ProductGroup par lots — category (NULL)
// et offercount (0) sont des littéraux du SELECT, createdat sert aussi d'updatedat.
const GROUP_INSERT_COLUMNS = [
  ['id', 'text'], ['accountid', 'text'], ['gtin', 'text'], ['canonicaltitle', 'text'],
  ['normtitle', 'text'], ['brand', 'text'], ['brandnorm', 'text'], ['imageurl', 'text'],
  ['createdat', 'timestamptz'],
];

/** Construit la liste `($1::text, …), (…)` pour un batch de lignes. */
function buildMatchValuesPlaceholders(columns, rowCount) {
  const groups = [];
  let p = 1;
  for (let r = 0; r < rowCount; r++) {
    groups.push('(' + columns.map(([, cast]) => `$${p++}::${cast}`).join(', ') + ')');
  }
  return groups.join(', ');
}

/**
 * Réconcilie toutes les offres d'un flux (compte comparateur). Appelé en hook
 * post-ingestion.
 *
 * VERSION PAR TRANCHES (fix OOM flux 70k+, incident 18/07/2026 — l'ancienne
 * version par lots préchargeait TOUS les index du compte en mémoire : GTIN,
 * MPN, trigrammes de tous les titres — pic mémoire O(catalogue entier)) :
 *   1. les offres du flux sont paginées par keyset (id > dernier vu), tranche
 *      de COMPARATOR_MATCH_SCAN_CHUNK (défaut 2000) ;
 *   2. les index GTIN / MPN+marque / candidats fuzzy sont résolus par lookups
 *      SQL BATCHÉS bornés à la tranche (gtin = ANY, mpn = ANY, candidats fuzzy
 *      chargés par MARQUE de la tranche ; offres sans marque : meilleur candidat
 *      résolu côté SQL en un lookup batché pg_trgm — index de la migration 076) ;
 *   3. cascade résolue séquentiellement — une offre voit les groupes créés par
 *      les offres précédentes du run (seeds indexés en mémoire, bornés au FLUX) ;
 *   4. écritures par lots de MATCH_WRITE_BATCH, flush en fin de tranche ;
 *   5. agrégats recalculés UNE fois par groupe touché, en set-based, à la fin.
 * La cascade et les stratégies/confiances sont identiques à reconcileItem.
 * Idempotent : mêmes clés (GTIN ON CONFLICT, lookups batchés) → mêmes groupes.
 * Mémoire : O(tranche) + O(groupes créés/touchés par CE flux), plus jamais
 * O(catalogue du compte).
 */
async function reconcileFeed(prisma, feedId, accountId, opts = {}) {
  const limit = opts.limit || reconcileDefaultLimit();
  const scanChunk = Math.max(1, Number(opts.scanChunk || reconcileScanChunk()));

  // Alias de marques chargés UNE fois pour tout le flux (pas par offre).
  // Tolérant : si la table d'alias n'existe pas encore (migration 068 non appliquée), on
  // retombe sur brandnorm seul plutôt que de faire échouer toute la réconciliation du flux.
  const aliasMap = await loadBrandAliasMap(prisma).catch(() => new Map());

  // ---- État du run, borné par la taille du FLUX (pas du compte) ----
  // brandnorm par groupe : nécessaire pour alimenter l'index MPN incrémental avec
  // la marque canonique DU GROUPE (sémantique de la requête unitaire, qui joignait
  // pg.brandnorm et non la marque de l'offre).
  const groupBrandNorm = new Map();
  // GTIN → groupe : uniquement les GTIN rencontrés dans CE flux (lookups batchés
  // par tranche + groupes créés pendant le run).
  const gtinMap = new Map();
  // (mpn, brandnorm du groupe) → groupe : lookups batchés par tranche + index
  // incrémental des attaches du run. mpnQueried = cache négatif (un MPN déjà
  // demandé en DB n'est pas re-demandé aux tranches suivantes).
  const mpnIndex = new Map();
  const mpnQueried = new Set();
  // Seeds créés pendant le run, indexés par trigrammes : ils restent visibles
  // des offres suivantes (même sémantique intra-run qu'avant), et l'index est
  // borné par le nombre de seeds du flux.
  const runTitleIndex = new TitleTrigramIndex();

  // -- Lookup GTIN batché : résout en DB les GTIN de la tranche encore inconnus. --
  async function lookupGtins(gtins) {
    const toFetch = gtins.filter((g) => g && !gtinMap.has(g));
    if (!toFetch.length) return;
    const rows = await prisma.$queryRawUnsafe(
      `SELECT id, gtin, brandnorm FROM "ProductGroup" WHERE accountid = $1::text AND gtin = ANY($2::text[])`,
      accountId, Array.from(new Set(toFetch))
    );
    for (const r of rows || []) {
      gtinMap.set(r.gtin, r.id);
      groupBrandNorm.set(r.id, r.brandnorm || null);
    }
  }

  // -- Lookup MPN batché. min(groupid) = même départage que l'ORDER BY
  //    fi.groupid ASC LIMIT 1 de findGroupByMpnBrand. --
  async function lookupMpns(mpnKeys) {
    const toFetch = Array.from(new Set(mpnKeys.filter((m) => m && !mpnQueried.has(m))));
    if (!toFetch.length) return;
    const rows = await prisma.$queryRawUnsafe(`
      SELECT lower(fi.mpn) AS mpn, pg.brandnorm AS brandnorm, min(fi.groupid) AS groupid
      FROM "FeedItem" fi
      JOIN "Feed" f ON f.id = fi.feedid
      JOIN "ProductGroup" pg ON pg.id = fi.groupid
      WHERE f.accountid = $1::text
        AND fi.groupid IS NOT NULL
        AND lower(fi.mpn) = ANY($2::text[])
        AND pg.brandnorm IS NOT NULL
      GROUP BY 1, 2
    `, accountId, toFetch);
    for (const r of rows || []) {
      const k = r.mpn + '\u0000' + r.brandnorm;
      // L'index incrémental du run garde la priorité (état le plus frais).
      if (!mpnIndex.has(k)) mpnIndex.set(k, r.groupid);
    }
    for (const m of toFetch) mpnQueried.add(m);
  }

  // -- Candidats fuzzy de la tranche, chargés PAR MARQUE (sémantique
  //    `brandnorm = $3::text` de findGroupByFuzzyTitle) : index trigramme
  //    JETABLE, reconstruit à chaque tranche — borné aux marques de la tranche. --
  async function loadFuzzyCandidatesByBrand(brands) {
    const idx = new TitleTrigramIndex();
    const list = Array.from(new Set(brands.filter(Boolean)));
    if (!list.length) return idx;
    const rows = await prisma.$queryRawUnsafe(`
      SELECT id, normtitle, brandnorm FROM "ProductGroup"
      WHERE accountid = $1::text AND gtin IS NULL AND normtitle IS NOT NULL
        AND brandnorm = ANY($2::text[])
    `, accountId, list);
    for (const r of rows || []) {
      idx.add(r.id, r.normtitle, r.brandnorm || null);
      groupBrandNorm.set(r.id, r.brandnorm || null);
    }
    return idx;
  }

  // -- Offres SANS marque : tous les groupes sans GTIN sont éligibles (clause
  //    `$3::text IS NULL` du SQL unitaire) — non bornable en mémoire. Résolu
  //    CÔTÉ SQL en un lookup batché pg_trgm (index GIN, migration 076). --
  async function lookupFuzzyNoBrand(normTitles) {
    const best = new Map(); // normTitle -> { id, sim }
    const titles = Array.from(new Set(normTitles.filter(Boolean)));
    if (!titles.length) return best;
    try {
      const rows = await prisma.$queryRawUnsafe(`
        SELECT q.t AS t, s.id AS id, s.sim AS sim, s.brandnorm AS brandnorm
        FROM unnest($2::text[]) AS q(t)
        JOIN LATERAL (
          SELECT id, brandnorm, similarity(normtitle, q.t) AS sim
          FROM "ProductGroup"
          WHERE accountid = $1::text AND gtin IS NULL AND normtitle IS NOT NULL
            AND normtitle % q.t
            AND similarity(normtitle, q.t) >= $3::double precision
          ORDER BY sim DESC
          LIMIT 1
        ) s ON TRUE
      `, accountId, titles, FUZZY_SIM_THRESHOLD);
      for (const r of rows || []) {
        best.set(r.t, { id: r.id, sim: Number(r.sim) });
        groupBrandNorm.set(r.id, r.brandnorm || null);
      }
    } catch (e) {
      // Non bloquant : sans ce lookup (ex. pg_trgm/index indisponible), les
      // offres sans marque retombent sur les seeds du run puis sur un seed.
      console.warn('⚠️  Lookup fuzzy batché (offres sans marque) échoué:', e.message);
    }
    return best;
  }

  // ---- Tampons d'écriture ----
  const pendingGtinGroups = []; // lignes GROUP_INSERT_COLUMNS (gtin non nul)
  const pendingSeedGroups = []; // lignes GROUP_INSERT_COLUMNS (gtin NULL)
  const pendingAttaches = [];   // [itemId, groupId, strategy, confidence]
  // Course inter-instances sur (accountid, gtin) : si l'ON CONFLICT retourne un
  // autre id que celui réservé localement, les attaches sont remappées au flush.
  const idRemap = new Map();
  const touchedGroups = new Set();

  async function flushGroupsAndAttaches() {
    // 1. Groupes GTIN — ON CONFLICT (contrainte unique accountid+gtin) + RETURNING
    //    pour récupérer l'id réel si un autre process a créé le groupe entre-temps.
    if (pendingGtinGroups.length) {
      const rows = pendingGtinGroups.splice(0);
      const returned = await prisma.$queryRawUnsafe(`
        INSERT INTO "ProductGroup" (id, accountid, gtin, canonicaltitle, normtitle, brand, brandnorm, imageurl, category, offercount, createdat, updatedat)
        SELECT v.id, v.accountid, v.gtin, v.canonicaltitle, v.normtitle, v.brand, v.brandnorm, v.imageurl, NULL, 0, v.createdat, v.createdat
        FROM (VALUES ${buildMatchValuesPlaceholders(GROUP_INSERT_COLUMNS, rows.length)}) AS v(id, accountid, gtin, canonicaltitle, normtitle, brand, brandnorm, imageurl, createdat)
        ON CONFLICT (accountid, gtin) DO UPDATE SET updatedat = EXCLUDED.updatedat
        RETURNING id, gtin
      `, ...rows.flat());
      const actualByGtin = new Map((returned || []).map((r) => [r.gtin, r.id]));
      for (const row of rows) {
        const reservedId = row[0];
        const gtin = row[2];
        const actualId = actualByGtin.get(gtin);
        if (actualId && actualId !== reservedId) {
          idRemap.set(reservedId, actualId);
          gtinMap.set(gtin, actualId);
        }
      }
    }
    // 2. Groupes seed — ids générés localement, pas de contrainte d'unicité.
    if (pendingSeedGroups.length) {
      const rows = pendingSeedGroups.splice(0);
      await prisma.$executeRawUnsafe(`
        INSERT INTO "ProductGroup" (id, accountid, gtin, canonicaltitle, normtitle, brand, brandnorm, imageurl, category, offercount, createdat, updatedat)
        SELECT v.id, v.accountid, NULL, v.canonicaltitle, v.normtitle, v.brand, v.brandnorm, v.imageurl, NULL, 0, v.createdat, v.createdat
        FROM (VALUES ${buildMatchValuesPlaceholders(GROUP_INSERT_COLUMNS, rows.length)}) AS v(id, accountid, gtin, canonicaltitle, normtitle, brand, brandnorm, imageurl, createdat)
      `, ...rows.flat());
    }
    // 3. Attaches (remappées si course GTIN) — un UPDATE pour tout le lot.
    if (pendingAttaches.length) {
      const rows = pendingAttaches.splice(0).map(([itemId, groupId, strategy, confidence]) => {
        const finalId = idRemap.get(groupId) || groupId;
        touchedGroups.add(finalId);
        return [itemId, finalId, strategy, confidence];
      });
      const cols = [['id', 'text'], ['groupid', 'text'], ['matchstrategy', 'text'], ['matchconfidence', 'int']];
      await prisma.$executeRawUnsafe(`
        UPDATE "FeedItem" AS fi
        SET groupid = v.groupid, matchstrategy = v.matchstrategy, matchconfidence = v.matchconfidence
        FROM (VALUES ${buildMatchValuesPlaceholders(cols, rows.length)}) AS v(id, groupid, matchstrategy, matchconfidence)
        WHERE fi.id = v.id
      `, ...rows.flat());
    }
  }

  // ---- Boucle par tranches : keyset (id > dernier vu). Cascade séquentielle
  // dans la tranche — une offre voit les groupes créés par les offres
  // précédentes du run (index des seeds + résolutions batchées). ----
  const nowIso = new Date().toISOString();
  let total = 0;
  let matched = 0;
  let lastId = '';
  while (total < limit) {
    const take = Math.min(scanChunk, limit - total);
    const items = await prisma.$queryRawUnsafe(`
      SELECT id, originid, title, brand, gtin, mpn, imageurl, price, currency
      FROM "FeedItem"
      WHERE feedid = $1::text AND sourceactive = true AND id > $2::text
      ORDER BY id ASC
      LIMIT $3::int
    `, feedId, lastId, take);
    if (!items || items.length === 0) break;
    lastId = items[items.length - 1].id;
    total += items.length;

    // Clés précalculées de la tranche.
    const metas = items.map((it) => ({
      it,
      gtin: normalizeGtin(it.gtin),
      bKey: brandKey(it.brand, aliasMap) || null,
      mpnKey: it.mpn != null && String(it.mpn) !== '' ? String(it.mpn).toLowerCase() : null,
      normTitle: normalizeTitle(it.title),
    }));

    // Lookups SQL batchés, bornés à la tranche.
    await lookupGtins(metas.map((m) => m.gtin));
    await lookupMpns(metas.filter((m) => !m.gtin && m.mpnKey && m.bKey).map((m) => m.mpnKey));
    const chunkTitleIndex = await loadFuzzyCandidatesByBrand(
      metas.filter((m) => !m.gtin && m.normTitle && m.bKey).map((m) => m.bKey)
    );
    const noBrandBest = await lookupFuzzyNoBrand(
      metas.filter((m) => !m.gtin && m.normTitle && !m.bKey).map((m) => m.normTitle)
    );

    for (const m of metas) {
      const it = m.it;
      try {
        const title = it.title || it.originid || it.id;
        const bKey = m.bKey;
        const mpnKey = m.mpnKey;
        let groupId = null;
        let strategy = null;
        let confidence = 0;

        // 1. GTIN exact — find-or-create sur les résolutions batchées.
        if (m.gtin) {
          groupId = gtinMap.get(m.gtin) || null;
          if (!groupId) {
            groupId = crypto.randomUUID();
            gtinMap.set(m.gtin, groupId);
            groupBrandNorm.set(groupId, bKey || null);
            pendingGtinGroups.push([groupId, accountId, m.gtin, title, normalizeTitle(title), it.brand || null, bKey || null, it.imageurl || null, nowIso]);
          }
          strategy = 'gtin';
          confidence = CONFIDENCE.gtin;
        }

        // 2. MPN + marque canonique.
        if (!groupId && mpnKey && bKey) {
          const found = mpnIndex.get(mpnKey + '\u0000' + bKey);
          if (found) {
            groupId = found;
            strategy = 'mpn_brand';
            confidence = CONFIDENCE.mpn_brand;
          }
        }

        // 3. Titre fuzzy (gardé par marque) — sur le titre BRUT de l'offre,
        //    comme la version unitaire (pas le titre de repli originid/id).
        //    Meilleure similarité parmi : candidats DB de la tranche (par
        //    marque), seeds du run, lookup SQL batché (offres sans marque).
        if (!groupId && m.normTitle) {
          let best = null;
          const candidates = [
            chunkTitleIndex.searchBest(m.normTitle, bKey || null, FUZZY_SIM_THRESHOLD),
            runTitleIndex.searchBest(m.normTitle, bKey || null, FUZZY_SIM_THRESHOLD),
            !bKey ? (noBrandBest.get(m.normTitle) || null) : null,
          ];
          for (const cand of candidates) {
            if (cand && (!best || cand.sim > best.sim)) best = cand;
          }
          if (best) {
            groupId = best.id;
            strategy = 'fuzzy_title';
            confidence = CONFIDENCE.fuzzy_title;
          }
        }

        // 4. Seed : l'offre crée son produit canonique, immédiatement visible
        //    des offres suivantes via l'index des seeds du run.
        if (!groupId) {
          groupId = crypto.randomUUID();
          groupBrandNorm.set(groupId, bKey || null);
          const normTitle = normalizeTitle(title);
          pendingSeedGroups.push([groupId, accountId, null, title, normTitle, it.brand || null, bKey || null, it.imageurl || null, nowIso]);
          runTitleIndex.add(groupId, normTitle, bKey || null);
          strategy = 'seed';
          confidence = CONFIDENCE.seed;
        }

        // Index MPN incrémental : cette offre attachée devient trouvable par les
        // suivantes, clé = (mpn, brandnorm DU GROUPE) comme la requête unitaire.
        if (mpnKey) {
          const gBrand = groupBrandNorm.get(groupId);
          if (gBrand) {
            const k = mpnKey + '\u0000' + gBrand;
            if (!mpnIndex.has(k)) mpnIndex.set(k, groupId);
          }
        }

        pendingAttaches.push([it.id, groupId, strategy, confidence]);
        matched++;
      } catch (e) {
        console.warn(`⚠️  Matching comparateur échoué pour l'offre ${it.id}:`, e.message);
      }

      if (pendingAttaches.length >= MATCH_WRITE_BATCH) {
        await flushGroupsAndAttaches();
      }
    }

    // Flush en fin de tranche : les groupes créés (et attaches) deviennent
    // visibles des lookups SQL des tranches suivantes.
    await flushGroupsAndAttaches();

    if (items.length < take) break;
  }
  await flushGroupsAndAttaches();

  // Agrégats : UNE fois par groupe touché (set-based), au lieu de 3 requêtes
  // par offre — c'était le premier poste de coût de l'ancienne version.
  await refreshGroupAggregatesBatch(prisma, Array.from(touchedGroups));

  return { total, matched };
}

/**
 * Détache toutes les offres d'un flux de leurs produits canoniques (groupid = NULL) et
 * rafraîchit les agrégats des groupes impactés. Utilisé quand la source n'est pas
 * « approved » (gating AWIN : licence révocable / opt-out CSS) — les offres ne doivent
 * alors pas apparaître au comparateur.
 */
async function detachFeed(prisma, feedId) {
  const affected = await prisma.$queryRawUnsafe(
    `SELECT DISTINCT groupid FROM "FeedItem" WHERE feedid = $1::text AND groupid IS NOT NULL`,
    feedId
  );
  await prisma.$executeRawUnsafe(
    `UPDATE "FeedItem" SET groupid = NULL, matchstrategy = NULL, matchconfidence = NULL WHERE feedid = $1::text`,
    feedId
  );
  // Agrégats rafraîchis en set-based (une passe pour tous les groupes impactés).
  await refreshGroupAggregatesBatch(prisma, affected.map((row) => row.groupid));
  return { detached: affected.length };
}

module.exports = {
  // helpers purs (testables sans DB)
  stripAccents,
  normalizeGtin,
  normalizeTitle,
  normalizeBrand,
  canonicalizeBrand,
  brandKey,
  trigramsOf,
  trigramSimilarity,
  TitleTrigramIndex,
  // chargement DI de la map d'alias
  loadBrandAliasMap,
  // réconciliation (DI : prisma en 1er argument)
  reconcileItem,
  reconcileFeed,
  refreshGroupAggregatesBatch,
  detachFeed,
  CONFIDENCE,
  FUZZY_SIM_THRESHOLD,
};
