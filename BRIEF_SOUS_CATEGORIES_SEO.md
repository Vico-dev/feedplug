# Brief — Sous-catégories du comparateur & pages rayon SEO

**Pour : équipe tech (backend/web) + équipe SEO · Sponsor : Victor · Rédigé le 08/07/2026**
**Périmètre : backend-marketing + frontend web. L'app mobile (`mobile/`) n'est PAS dans ce chantier** (elle consomme les mêmes APIs, contrat additif exigé — voir §7).

---

## 1. Contexte & objectif

Le comparateur B2C (apex feedplug.com) a maintenant un vrai catalogue : **5 520 produits**, taxonomie plate de **10 rayons**, catégorisation automatique en place (mots-clés + IA, voir §3). Répartition actuelle : jeux-vidéo ≈ 2 019, mode ≈ 1 940, beauté-parfums ≈ 354, informatique ≈ 264, le reste marginal.

**Problème :** un comparateur ranke sur ses **pages rayon** (URLs stables qui accumulent de l'autorité), pas sur ses fiches produit. Avec 10 rayons fourre-tout, aucune chance sur les requêtes long-tail (« clé Steam pas chère », « portefeuille cuir homme », « parfum femme pas cher »).

**Objectif :** taxonomie à 2 niveaux (univers → sous-rayon) + pages rayon SEO complètes, **en suivant l'inventaire réel** (jamais de sous-rayon vide).

## 2. Règles d'or (non négociables)

1. **La taxonomie suit l'inventaire.** Un sous-rayon se crée s'il peut porter **≥ 20-30 produits**. En dessous → il n'existe pas, ou reste `noindex` (thin content = poison SEO).
2. **Taxonomie fermée et curée.** L'IA classe dans une liste blanche ; elle ne crée JAMAIS de catégorie. La création = proposition (IA ou humain) → **validation humaine** → seed.
3. **Contrat API additif** pour ne pas casser l'app mobile (§7).
4. Priorité de découpage : **Jeux vidéo → Mode → Beauté** (là où est l'inventaire). Sport (17 produits) attendra.

## 3. Existant à connaître (tout est en prod)

| Brique | Où | État |
|---|---|---|
| Taxonomie | table `ComparatorCategory` (id/slug/labelfr/labelen/icon/position/active) — **plate**, 10 lignes | ✅ |
| Classement produit | `ProductGroupCategory` (groupid UNIQUE, categoryid, confidence, source) + dénormalisation `ProductGroup.category` | ✅ |
| Catégorisation mots-clés | `backend-marketing/domains/comparator/categorization.js` (signal AWIN conf 80 → regex conf 50) | ✅ |
| **Enrichissement IA (livré 08/07)** | `backend-marketing/domains/comparator/ai-categorization.js` — lots de 20 → Gemini (`GEMINI_API_KEY` déjà sur Cloud Run), JSON strict, liste blanche **lue en base à chaque run** (→ ajouter des catégories ne demande aucun changement de code), écrit source `'ai'` conf 60 + `ProductGroup.attributes` (couleur) | ✅ |
| Déclencheurs IA | hook post-ingestion (`ingestion/csv.js`, limit 100/flux) + `POST /api/v1/comparator/internal/ai-enrich {limit,batchSize}` auth `x-scheduler-secret` (pattern `lib/scheduler-auth.js`) | ✅ |
| Endpoints publics | `GET /api/v1/comparator/categories` · `GET /category/:slug` (agrégat prix/marchands, gating AWIN `approved`) · `GET /products/search?sort=` | ✅ |
| Ingestion | cron Cloud Scheduler `feedplug-scheduled-ingestion` **horaire** → matching GTIN/MPN/fuzzy → catégorisation → snapshot prix | ✅ |
| Tests | `node --test` ; suite `npm run test:domain` (350 tests verts au 08/07). Nouveaux fichiers à enregistrer dans `check:syntax`/`test:domain` (package.json) | ✅ |

## 4. Lot TECH — modèle & API

### 4.1 Hiérarchie
- Migration `066_comparator_category_parent.sql` : `ALTER TABLE "ComparatorCategory" ADD COLUMN IF NOT EXISTS parentid text REFERENCES "ComparatorCategory"(id)` (+ index). 2 niveaux max pour l'instant (pas d'arbre récursif profond).
- Les 10 rayons actuels = niveau 1 (« univers », `parentid IS NULL`). Slugs de sous-rayons **globalement uniques** (ex. `jeux-video-steam`) ; l'URL SEO peut composer `/jeux-video/steam` côté front.
- ⚠️ Convention repo : migrations SQL idempotentes, **appliquées à la main** avant déploiement (cloud-sql-proxy + psql, cf. procédure connue de l'équipe) — jamais auto.

### 4.2 Seed data-driven (avec l'IA, validation humaine)
- Script ou endpoint interne qui, pour un univers donné, envoie un échantillon de titres à Gemini : « propose 5-8 sous-rayons équilibrés, ≥ 30 produits chacun » → sortie JSON `{slug, labelfr, labelen, estimation}`.
- **Un humain valide la liste** (labels, slugs, icônes) avant l'INSERT. Pas de seed automatique.

### 4.3 Classement au niveau feuille
- `ProductGroupCategory` pointe désormais vers le **sous-rayon** quand il existe (le niveau univers reste valide pour les produits non affinés).
- Reclassification : réutiliser `runAiEnrichment` tel quel — il lit la taxonomie en base ; il faut seulement (a) inclure les feuilles dans la liste blanche avec leur contexte parent dans le prompt, (b) ajouter une option pour re-traiter les produits déjà classés au niveau univers d'un parent donné (aujourd'hui il ne traite que `category IS NULL`). Backfill par lots via l'endpoint interne existant (bornés, idempotents — ~0,3 € les 5 500 produits en gemini-2.5-flash).

### 4.4 API
- `GET /categories` : ajouter `parentid` (et idéalement `productCount`) **sans retirer aucun champ**.
- `GET /category/:slug` : un slug **parent** agrège récursivement ses enfants (le produit classé `jeux-video-steam` doit remonter dans `/category/jeux-video`).
- Filtre `category=` sur `/products/search` (facilite le drill-down mobile + web).

## 5. Lot SEO — pages rayon

Par nœud de taxonomie (sur le front web, territoire de l'équipe SEO/data) :
- **URL stable** `/[univers]/[sous-rayon]` + breadcrumbs (`BreadcrumbList` schema.org) + maillage interne (univers ↔ enfants, sous-rayons frères).
- **Title/H1/meta description** templatisés par nœud + **texte d'intro unique** (~100-150 mots ; peut être généré par IA **une fois** puis relu humain — pas de génération à la volée).
- Listing : tri prix/pertinence, pagination propre (`rel=canonical`, pas de paramètres indexables sauvages).
- **Règle noindex** : `< 10 produits visibles` (après gating AWIN) → `noindex,follow` automatique. Le seuil se réévalue à chaque build/revalidation (le catalogue bouge toutes les heures).
- `sitemap.xml` : n'inclure que les nœuds indexables ; `ItemList` schema.org sur les listings.
- ⚠️ Rappel routing prod : l'apex = comparateur via rewrite hostname (`middleware.ts`) ; en local le comparateur vit sous `/fr/comparateur`. Tester les deux.

## 6. Phasage proposé

| Phase | Contenu | Livrable vérifiable |
|---|---|---|
| 1 | Migration `parentid` + seed **Jeux vidéo** (validation humaine) + reclassification IA du rayon | `/category/jeux-video-steam` renvoie des produits ; parent agrège |
| 2 | Pages web SEO pour l'univers pilote + noindex/sitemap | pages en ligne, Search Console OK |
| 3 | Étendre à Mode puis Beauté (même mécanique) | idem |
| 4 | Radar « rayons manquants » : agréger les produits que l'IA classe `null` + suggestions périodiques (rapport, pas d'auto-création) | rapport hebdo |

## 7. ⚠️ Ne pas casser l'app mobile

L'app (Expo, `mobile/` — **hors périmètre de ce chantier, ne pas y toucher**) consomme :
- `GET /categories` → attend `{id, slug, labelfr, labelen, icon}` (icon = nom d'icône **Lucide**, elle les mappe). **Changements additifs uniquement.**
- `GET /category/:slug` et `GET /products/search` → shapes actuelles à préserver (`items[].{id,title,brand,imageUrl,lowestPrice,currency,merchantCount}`, `total`).
- Si `GET /categories` renvoie les sous-rayons dans la même liste, l'app affichera tout à plat en attendant sa mise à jour → fournir `parentid` permet au mobile de filtrer `parentid IS NULL` (changement app planifié de notre côté).

## 8. Critères d'acceptation

1. Aucun sous-rayon en prod avec < 20 produits au moment du seed.
2. `/category/[univers]` agrège bien les produits classés dans ses enfants (somme cohérente).
3. `npm run test:domain` vert + tests des nouvelles fonctions pures (parsing/agrégation) ajoutés.
4. Pages rayon : title/H1/intro uniques, noindex sous le seuil, sitemap à jour.
5. L'app mobile existante fonctionne **sans mise à jour** (contrat additif vérifié).
6. Le hook post-ingestion classe les nouveaux produits au niveau feuille sans intervention.

## 9. Accès & commandes utiles

- Backfill IA : `POST /api/v1/comparator/internal/ai-enrich` avec header `x-scheduler-secret` (secret GCP `scheduler-secret`, projet `feedplug-prod`).
- DB prod : cloud-sql-proxy (binaire à la racine du repo) + secret `database-url-marketing`.
- Déploiement : `./deploy-backend-marketing.sh` (refuse le working tree non commité — c'est voulu).
- Référence du pattern IA : `domains/comparator/ai-categorization.js` + tests `tests/comparator/ai-categorization.test.js`.
