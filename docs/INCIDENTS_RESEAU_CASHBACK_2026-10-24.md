# Incidents réseau et cashback — 24 octobre 2026

## Cashback

La tâche feedplug-cashback-poll est active deux fois par jour alors que AWIN_API_TOKEN est absent du service. COMPARATOR_PUBLISHER_ID et SCHEDULER_SECRET sont présents. Le seul secret AWIN inventorié est awin-datafeed-api-key, qui n’a pas été réutilisé comme jeton de transactions.

Victor a demandé explicitement la mise en pause jusqu’à activation du cashback. La tâche est mise en pause ; les autres synchronisations ne sont pas modifiées. Pour reprise : configurer le jeton API de transactions dans Secret Manager, vérifier la connexion puis réactiver la tâche. Ne pas présenter cette pause comme une réparation de l’intégration AWIN.

## Réseau

Des fetch failed / UND_ERR_SOCKET / other side closed apparaissent avant et après 319654d. L’échantillon du 24 octobre 09:23:41 UTC n’a ni URL cible ni trace de requête, et aucun journal HTTP correspondant ne permet une attribution certaine.

Le proxy API a déjà une relance unique pour GET/HEAD. Les lectures serveur du comparateur n’en avaient pas : ajout d’une relance bornée sur cette erreur uniquement, et d’un log spécifique comparator-read en cas d’échec final (sans URL ni données sensibles). Aucun POST ou autre mutation n’est rejoué. Une annulation n’est pas rejouée. Cette amélioration de robustesse ne prouve pas que tous les anciens messages proviennent de ce chemin.

Validation : TypeScript et trois tests (lecture récupérée, absence de retry mutation/annulation/autre erreur, limite à deux tentatives). Suivre les prochains logs structurés pour confirmer l’origine des éventuelles erreurs restantes.

## Livraison du 25 octobre 2026

- Build `26314df9-1f99-4872-9287-b3849974709c` réussi, image `gcr.io/feedplug-prod/feedplug-frontend:133b6eb`.
- Révision `feedplug-frontend-network-133b6eb` testée sans trafic puis promue à 100 % à 13:51 UTC. Backend inchangé. Retour arrière disponible vers `feedplug-frontend-samuel-319654d`.
- Vérifications HTTP réussies sur la révision isolée puis app.feedplug.com : login et optimiser 200, santé API 200 avec ready/dbOk vrais, endpoint AB non authentifié 401 attendu. Latence DB du contrôle public : 2 ms.
- Aucun journal ERROR, fetch failed ou comparator-read trouvé sur la nouvelle révision lors du contrôle immédiatement après promotion. Cette fenêtre courte ne démontre pas la disparition de toutes les erreurs intermittentes. Parcours utilisateur authentifié non rejoué pendant cette livraison.
- Tâche `feedplug-cashback-poll` confirmée PAUSED le 25 octobre. Aucun changement aux données clients.
