# Chargement de FeedPlug — 2 octobre 2026

## Mesures initiales

Latences serveur Cloud Run observées sur la version `626973e`, via les logs des dernières 24 heures. Cet échantillon est petit : ce ne sont ni des percentiles représentatifs ni des temps de chargement complets du navigateur.

| Requête | Observations | Moyenne | Maximum |
| --- | ---: | ---: | ---: |
| Dashboard overview | 1 | 2,701 s | 2,701 s |
| Score catalogue | 1 | 1,803 s | 1,803 s |
| Acceptation Google | 2 | 0,586 s | 0,721 s |
| Liste des flux | 2 | 0,015 s | 0,018 s |
| Fiche produit | 2 | 0,019 s | 0,022 s |
| Score produit | 2 | 0,025 s | 0,026 s |

## Corrections

- Dashboard : lecture des produits par curseur, lots de 2 000 et projection des neuf attributs personnalisés utilisés par la formule historique. Pour 7 859 produits, quatre lectures au lieu de seize ; pas de cache ni de changement de formule. Les comptages indépendants démarrent ensemble.
- Dashboard : chargement du score catalogue en parallèle de l'aperçu. Une réponse lente du score ne bloque pas l'affichage de l'aperçu.
- Catalogue : le score global se recharge au changement de flux et après les mutations existantes, plus à chaque filtre, recherche ou tri.
- Catalogue et fiche produit : navigation interne via le routeur pour éviter un rechargement complet de l'application. Le contexte de retour au flux est conservé.

## Validation et limites

Tests backend : score identique à la formule précédente sur 0, 1, 2 000 et 7 859 produits, parcours des frontières de lots sans omission ni doublon, propagation des erreurs de base.

Tests frontend : filtres et tri sans nouvelle demande de score ; changement de flux avec nouveau score ; navigation produit conservant `fromFeed` ; aperçu Dashboard disponible alors que le score est encore en attente. Suites existantes et vérification TypeScript exécutées.

Ces changements sont locaux. Aucun temps de réponse après déploiement n'est encore mesuré. La prochaine validation en production devra comparer plusieurs chargements du même compte et vérifier le parcours Catalogue → produit → Catalogue, notamment la restauration du contexte et du défilement.
