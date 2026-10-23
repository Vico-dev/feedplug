# Déploiement Qualité produit — 23 octobre 2026

Version : `f4278fa`. Contexte de construction extrait du commit, sans les modifications locales hors périmètre.

- Backend build : `1a04b6ed-e7fa-41fd-91cd-b36dbcc097b7`
- Frontend build : `dbdcf548-75df-4e69-9984-c76b49feb91f`
- Retour arrière : `feedplug-backend-marketing-import-dd13c54` et `feedplug-frontend-import-dd13c54`.
- Vérifications locales : 557 tests backend, 3 tests de la page, TypeScript, syntaxe, script de migration concurrente sur PostgreSQL local.

La migration 081 ajoute trois index. Le script dédié utilise CREATE INDEX CONCURRENTLY hors transaction et vérifie leur validité. Aucune donnée client n’est modifiée.

Recette prévue : requêtes réelles sur 7/30 jours et détail des comptes, dans une transaction en lecture seule ; accès sans authentification ; santé des révisions et de la base ; page de connexion et proxy API. La navigation admin authentifiée dans un navigateur devra être distinguée de ces contrôles techniques.

Les deux constructions ont réussi. Migration exécutée avec succès : `feedplug-quality-migrate-f4278fa-dlf4v`.

Recette réussie : `feedplug-quality-qa-f4278fa-dcdzv`, transaction en lecture seule. Regroupements sur 7 jours : 2 groupes, 12 ms ; sur 30 jours : 10 groupes, 4 ms. Détail des comptes vérifié pour les deux fenêtres. Ces durées sont des mesures ponctuelles, pas des garanties de performance.

Révisions : `feedplug-backend-marketing-quality-f4278fa` et `feedplug-frontend-quality-f4278fa`. Avant promotion : santé backend 200, routes qualité et comptes non authentifiées 401, frontend login et route qualité 200, proxy santé 200 avec base disponible, proxy qualité non authentifié 401. Aucune erreur serveur observée sur la révision backend pendant les vérifications.

La vue admin authentifiée n’a pas été parcourue manuellement dans le navigateur de production : ses composants ont été testés localement et les requêtes métier ont été testées sur la base réelle en lecture seule.

Contrôle final : les deux services servent 100 % du trafic sur `quality-f4278fa`. Santé du domaine public OK, base disponible (2 ms au contrôle). Pas d’erreur serveur observée sur les deux nouvelles révisions pendant cette recette. Les révisions précédentes restent disponibles pour retour arrière.
