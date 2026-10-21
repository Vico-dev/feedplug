# Déploiement du suivi des imports — 21 octobre 2026

Version applicative : `dd13c54`.

## Préparation vérifiée

- 550 tests backend réussis ; 6 tests frontend ciblés ; TypeScript et syntaxe vérifiés.
- Bucket dédié `gs://feedplug-prod-rejected-imports`, EU, accès uniforme, accès public interdit.
- Suppression automatique après sept jours ; soft delete désactivé pour éviter une rétention supplémentaire. L’accès applicatif expire strictement après sept jours.
- IAM du service backend limité à ce bucket pour les nouveaux droits : objectAdmin et legacyBucketReader.
- Test fichier synthétique : accès anonyme HTTP 403 ; fichier de test supprimé.
- Ressource créée par CLI : importer le bucket et les liens IAM dans l’état Terraform avant toute future application de `terraform/import-support.tf`. Préserver la désactivation de soft delete.

## Constructions

- Backend : `a2141131-8f20-4bec-9309-9d6d3a670485`
- Frontend : `f2e0077d-aff4-4be3-b095-2fd5c68f46b0`
- Contexte issu uniquement du commit, sans les modifications locales hors périmètre.

## Retour arrière prévu

Révisions actives avant livraison : `feedplug-backend-marketing-release-dd3c399` et `feedplug-frontend-release-dd3c399`.
La migration est additive ; conserver la table en cas de retour arrière. Ne pas supprimer de fichiers ou de métadonnées pendant un rollback applicatif.

## État

Les deux constructions ont réussi. Migration `080_import_support.sql` appliquée par la tâche `feedplug-import-support-migrate-dd13c54`, exécution `feedplug-import-support-migrate-dd13c54-54m8m` réussie.

Recette runtime : tâche `feedplug-import-support-qa-dd13c54`, exécution `feedplug-import-support-qa-dd13c54-xjvvt` réussie. Fichier synthétique sur compte QA uniquement : conservation, téléchargement privé, cloisonnement entre comptes et expiration vérifiés. Données synthétiques supprimées à la fin.

Révisions livrées : `feedplug-backend-marketing-import-dd13c54` et `feedplug-frontend-import-dd13c54`.

Avant promotion : santé backend 200, page login frontend 200, proxy de santé 200 avec base disponible, routes admin et téléchargement non authentifiés 401. Aucune erreur serveur observée sur la nouvelle révision backend lors de ces vérifications.

Les tests de composants admin sont automatisés et locaux ; aucun parcours admin authentifié dans le navigateur de production n’a été effectué durant cette livraison.

Contrôle final : les deux services servent 100 % du trafic sur `import-dd13c54`. Sur `app.feedplug.com`, connexion HTTP 200 et API saine, base disponible (3 ms au contrôle). Les anciennes révisions restent disponibles pour retour arrière.
