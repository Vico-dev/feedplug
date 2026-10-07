# Activité et incidents des comptes clients

## Accès et fonctionnement

Depuis Administration → Comptes → Activité et incidents. Les deux routes de consultation et de résolution sont protégées par authenticateToken puis requireStaffAccess : le rôle OWNER d'un compte client ne donne aucun accès. Le groupe staff existant reste défini par FEEDPLUG_STAFF_EMAILS.

La fiche présente :
- la dernière connexion de chaque utilisateur (mot de passe, Google, inscription, acceptation d'invitation ; le renouvellement d'un jeton n'est pas une connexion) ;
- la dernière interaction avec l'application, regroupée par fenêtres de cinq minutes, sans prétendre indiquer une présence en ligne ;
- les imports et exports existants et les événements IA/API/navigateur enregistrés après activation ;
- des filtres, une pagination de 50 événements et les statuts de suivi À traiter / Résolu / Rouvrir.

Le suivi manuel ne relance pas un export et ne change pas son résultat métier. La consultation porte sur les 90 derniers jours. Ce filtre n'est pas une suppression automatique des données historiques.

## Briques réutilisées et collecte

Pino, déjà installé, produit les références techniques des erreurs API (compte, utilisateur, route enregistrée côté serveur, code HTTP, identifiant de requête). Documentation : https://github.com/pinojs/pino/blob/main/docs/api.md.

Le SDK Sentry existant reçoit les identifiants utilisateur et compte sur le frontend, et les efface à la déconnexion. Son activation reste dépendante de NEXT_PUBLIC_SENTRY_DSN. Aucun nouveau service SaaS ni session replay n'a été activé par cette livraison.

SupportEvent ne reçoit jamais les corps de requêtes, les mots de passe, les jetons, les URLs complètes ni les messages/stack traces bruts du navigateur. Le navigateur ne peut envoyer qu'un type d'incident et une section autorisés ; l'identité du compte vient du JWT validé par le serveur. Le serveur limite ces appels à 30 par compte sur 10 minutes par instance ; le frontend limite les incidents à un par minute. Les interventions staff ne déclenchent pas de télémétrie d'activité client côté frontend.

Les imports/exports restent dans leurs journaux existants. Les erreurs API sont résumées et liées à une référence technique ; leurs messages bruts ne sont pas recopiés dans la fiche support. Les écritures automatiques API après réponse sont best effort ; Pino conserve une trace corrélée même si l'écriture du journal échoue. Le journal support n'est pas un journal d'audit exhaustif garanti. Les erreurs navigateur interceptées et les traitements asynchrones sans journal existant ne sont pas tous couverts.

## Activation et retour arrière

1. Appliquer `backend-marketing/prisma/migrations/078_account_support.sql` sur la base cible avec le processus habituel. Migration additive/idempotente, aucun historique existant modifié. Les trois nouvelles tables sont supprimées en cascade lorsqu'un compte est supprimé.
2. Déployer le backend avant le frontend.
3. Avec un compte client de test, vérifier connexion, navigation, incident contrôlé et import/export. Avec le compte staff, vérifier la fiche et résoudre/rouvrir l'incident. Une requête directe client vers chacune des deux routes admin doit répondre 403.
4. Vérifier séparément l'activation de Sentry ; elle n'est pas nécessaire au fonctionnement du journal en base.

Retour arrière : revenir aux anciennes révisions frontend et backend ; laisser les tables additives en place. Une migration absente fait afficher « Suivi indisponible » ; une erreur de collecte n'interdit pas la connexion client.

## Validation locale

- 139 tests frontend passent, dont affichage, résolution refusée, réponses périmées lors d'un changement de compte, collecte limitée et absence de secrets.
- 519 tests domaine backend et inventaire des routes passent, dont 10 nouveaux tests de suivi : accès staff, isolation des comptes, identité imposée côté serveur, métadonnées limitées, connexion non bloquée en cas de panne de collecte.
- Schéma Prisma valide, TypeScript et lint des fichiers modifiés vérifiés.
- Aperçu local avec données fictives : affichage et résolution contrôlés. Aucun événement client réel consulté ni modifié, aucune migration appliquée en production.
