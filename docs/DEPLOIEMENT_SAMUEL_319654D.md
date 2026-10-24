# Déploiement Samuel — 319654d

Correctifs : récupération des propositions IA, règles (dates, champs typés, historique et persistance), initialisation A/B et lisibilité du panneau support.

## Exécution du 23 octobre 2026

- Build backend réussi : f435f5c6-647a-4696-8922-cc5093c04ab7.
- Build frontend réussi : 7387a292-495c-4bc3-b8a0-aaaf8085f58b.
- Migration additive 082 réussie : feedplug-samuel-migrate-319654d-jfhft.
- QA lecture seule réussie : feedplug-samuel-qa-319654d-qtcmn. Liste A/B vérifiée sur trois comptes, isolation compte vérifiée, table IA lisible, types numériques des prix/stocks confirmés.
- Révisions sans trafic : feedplug-backend-marketing-samuel-319654d et feedplug-frontend-samuel-319654d. Santé base OK, contrôles HTTP réussis, routes non authentifiées 401, aucune erreur serveur observée pendant la recette.
- Promotion backend à 100 % confirmée. Promotion frontend lancée ; fin de commande non récupérée avant interruption.
- Retours arrière : backend quality-f4278fa, frontend dialog-52739b1. Migration additive compatible avec ces versions.

## Reprise du 24 octobre 2026

- Santé API et proxy publics : ready=true, dbOk=true, 2–5 ms au contrôle (mesure ponctuelle).
- Pages login/optimiser : HTTP 200 ; routes A/B et brouillons sans authentification : 401.
- Les 15 fichiers JavaScript de la page login publique correspondent exactement à la révision frontend candidate.
- Google Cloud demande une réauthentification : répartition actuelle du trafic et erreurs récentes restant à confirmer après reconnexion.
- La session FeedPlug précédemment affichée a expiré à la navigation : recette interactive authentifiée restant à compléter. Aucun changement des données clients effectué.

## Confirmation après reconnexion Google Cloud, 24 octobre

Les deux services sont Ready et servent 100 % du trafic sur samuel-319654d. Les promotions sont confirmées à 14:30:09 UTC (backend) et 14:30:21 UTC (frontend) le 23 octobre.

Aucune nouvelle erreur 500 A/B trouvée sur cette révision dans la fenêtre contrôlée ; les requêtes A/B HTTP observées sont les contrôles non authentifiés 401. La validation authentifiée de la logique A/B reste celle du job en lecture seule, et non une navigation utilisateur après promotion.

Réserves : 11 messages frontend `fetch failed` observés depuis promotion, dont un échantillon avec `UND_ERR_SOCKET / other side closed`. Le même symptôme existait sur dialog-52739b1 avant livraison (ex. 23 octobre à 10:37, 11:28 et 12:19 UTC). Un HTTP 503 est également enregistré le 24 octobre à 01:15:20 UTC sur la tâche interne cashback/poll. Aucune reprise de cette tâche visible dans la fenêtre 01:10–02:00 UTC contrôlée. Ces incidents ne sont pas déclarés résolus ; diagnostic distinct nécessaire. Aucun retour arrière déclenché : santé publique OK, absence de régression A/B établie par les contrôles, et aucun lien établi entre ces incidents annexes et les correctifs livrés.
