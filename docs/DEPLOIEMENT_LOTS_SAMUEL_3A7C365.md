# Livraison groupée Samuel — 3a7c365

## Périmètre

Inclut 0ffd69e et 3a7c365 : titres/points forts IA, référentiel Google, ergonomie des règles, sauvegarde atomique, historique avant/après et diagnostics CSV/TSV.

## Construction

Archive du commit exact, sans fichiers locaux non commités. Configurations de construction seules, sans promotion automatique.

- Backend : `179ee4fc-4956-4ad2-85fa-71f5e3df9fd0`.
- Frontend : `dee41e9e-3eae-47b4-856e-aaf6fee88bff`.
- Révisions actives avant livraison : `feedplug-backend-marketing-mapping-17deeb1`, `feedplug-frontend-mapping-17deeb1`.

## Ordre et recette

Backend avant frontend. Conserver la configuration Cloud Run existante. Aucun nouveau schéma requis, table FeedItemRevision existante nécessaire.

## Résultat du 28 octobre 2026

Les deux constructions sont SUCCESS. Promotion du backend puis du frontend effectuée et confirmée à 100 % :

- `feedplug-backend-marketing-samuel-3a7c365`
- `feedplug-frontend-samuel-3a7c365`

Le frontend de production utilise `BACKEND_API_URL=https://api.feedplug.com`. La révision frontend `samuel-qa-3a7c365`, liée au backend de recette, reste sans trafic.

### Recette avant promotion

Exécution `feedplug-atomic-qa-3a7c365-dv6x5` terminée avec code 0. Compte/source/flux/produit synthétiques distincts, flux en pause, nettoyage confirmé.

- PostgreSQL réel : sauvegarde/relecture, révision avant modification, conservation de l’image, rollback après insertion de révision, isolation des variantes de destination.
- Requêtes authentifiées via le proxy frontend candidat : PATCH optimisé, GET produit, liste catalogue, historique et recherche Google, toutes HTTP 200.
- Endpoints IA réels : titre et points forts HTTP 200. Titre synthétique « Titre via proxy QA », points forts vides sur le produit pauvre en données. Ceci valide le fonctionnement technique, pas la qualité éditoriale sur un catalogue marchand.
- Les premiers échecs du job concernaient les fixtures (enum Prisma, identifiant non UUID et mauvaise route de liste), corrigées avant la recette finale réussie.
- Tests locaux et contrôles visuels effectués précédemment ; pas de recette manuelle complète dans le navigateur de production, session QA expirée.

### Contrôles après promotion

- `https://api.feedplug.com/health` : HTTP 200.
- Frontend final candidat : login et proxy health HTTP 200, taxonomy sans authentification HTTP 401 attendu.
- Production `https://app.feedplug.com/login` et `/feedplug-api/health` : HTTP 200.
- Route protégée `/feedplug-api/ingestion/google-categories?q=chemise` sans authentification : HTTP 401 attendu.
- Recherche des logs ERROR ou réponses HTTP 5xx des deux révisions finales sur les 15 dernières minutes : aucun résultat lors du contrôle immédiat. Ce contrôle ne constitue pas une observation prolongée.
- Aucun paiement ni modification de données clients.

### Retour arrière

Révisions conservées : `feedplug-backend-marketing-mapping-17deeb1` et `feedplug-frontend-mapping-17deeb1`. Rétablir leur trafic explicitement si une régression est confirmée.
