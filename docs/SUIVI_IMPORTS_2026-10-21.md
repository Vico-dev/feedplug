# Suivi des imports refusés — 21 octobre 2026

## Livraison activée le 21 octobre 2026

Voir `DEPLOIEMENT_IMPORT_SUPPORT_2026-10-21.md` pour la recette et les révisions.

Les erreurs de syntaxe CSV lors de l’upload renvoient une erreur 400 avec la ligne et une instruction de correction. Les erreurs techniques restent des erreurs 500 avec un message public neutre.

Le panneau support admin affiche les 50 dernières analyses des 90 derniers jours, la référence de requête et une éventuelle analyse ultérieure réussie d’un fichier du même nom. Ce rapprochement ne prouve ni l’identité du contenu ni la réussite de l’import. Il ne résout aucun incident automatiquement.

Seuls les fichiers rejetés par le parseur CSV sont conservés. Les uploads absents, fichiers refusés en amont et autres erreurs techniques ne sont pas archivés par ce dispositif. Pas de récupération rétroactive des fichiers perdus, notamment celui de Samuel.

## Activation

1. Appliquer `backend-marketing/prisma/migrations/080_import_support.sql` via le processus de migration autorisé.
2. Créer le bucket dédié défini dans `terraform/import-support.tf`, avec `enable_import_support=true` et l’identité exacte du service backend. Examiner le plan avant application ; ne pas appliquer de changements Terraform sans rapport.
3. Vérifier accès public interdit, accès uniforme et suppression à sept jours ; donner uniquement au service backend les droits prévus sur ce bucket.
4. Définir `IMPORT_SUPPORT_BUCKET` sur le backend. Aucun repli vers le bucket public des images n’est autorisé. Sans stockage conforme, seules les métadonnées sont enregistrées.
5. Livrer backend et frontend sur des révisions sans trafic, tester avec un compte QA et un CSV synthétique mal formé, puis promouvoir après validation.
6. Vérifier le refus de téléchargement côté client, le téléchargement admin et le rapprochement d’une nouvelle analyse. Aucun compte client réel n’est nécessaire pour cette recette.

Le téléchargement devient inaccessible sept jours après l’enregistrement. La suppression physique dépend de l’exécution asynchrone du cycle de vie GCS. Les métadonnées ne sont pas supprimées par ce cycle de vie ; l’affichage est limité à 90 jours.

## Vérifications effectuées

- 22 tests backend ciblés réussis : suivi, erreurs CSV, accès admin, refus client.
- 6 tests frontend réussis : panneau support, lien privé, expiration, changements de compte.
- Vérification TypeScript et syntaxe backend réussies.
- PostgreSQL local jetable : migration, séparation des comptes, analyse ultérieure, téléchargement expiré et accès à un autre compte vérifiés.
- Configuration Terraform valide ; avertissements de dépréciation déjà présents sur d’autres ressources.
- Migration, stockage privé et livraison réalisés ensuite ; voir le compte rendu de déploiement.

## Suite UX

Exploiter ce suivi pour prioriser les erreurs récurrentes par type et étape, puis mesurer les nouvelles tentatives réussies. Ne pas déduire un abandon d’une simple absence de requête, ni une réussite d’import de la seule analyse CSV.
