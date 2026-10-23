# Incidents Samuel — 23 octobre 2026

Diagnostic confirmé dans Cloud Logging : les erreurs visibles à 11:02:56, 11:23:18, 11:27:22 et 11:28:24 (Paris), ainsi qu’une occurrence à 11:15:15, correspondent à /api/v1/ab-tests, HTTP 500, révision feedplug-backend-marketing-quality-f4278fa.

Le journal applicatif de 09:28:24 UTC indique `ab-tests list: TypeError: Cannot read properties of undefined (reading 'aBTest')`, routes/ab-tests.js:49. La connexion Prisma était capturée lors de l’enregistrement des routes, avant son initialisation. Les routes utilisent désormais un getter résolu à chaque requête et répondent 503 si l’initialisation n’est pas encore terminée.

Test de régression : enregistrer les routes avant disponibilité de la base, obtenir 503, initialiser la connexion, puis obtenir la liste 200 avec filtre de compte et effectifs des groupes corrects.

Support UI : titre de fenêtre fixe lors du défilement et titre distinct du journal d’activité après la section des analyses de fichiers. Les incidents ne sont pas marqués résolus automatiquement.

Correctif local, non déployé. Pour valider la résolution en production : déployer une révision de test, vérifier la liste A/B avec un compte QA authentifié puis contrôler les nouvelles erreurs après promotion. Aucun fichier client ni donnée de compte modifiés durant le diagnostic.
