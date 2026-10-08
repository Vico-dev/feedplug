# Publication de l’atelier Visuels IA — 8 octobre 2026

Version applicative : `2f81939`.

- Backend : `feedplug-backend-marketing-visual-2f81939`, 100 % du trafic.
- Frontend : `feedplug-frontend-visual-2f81939`, 100 % du trafic.
- Migration additive `079_visual_workshop.sql` appliquée dans une transaction ; les trois tables ont été vérifiées.
- Constructions depuis une archive Git du commit, fichiers .env exclus. Images déployées par digest. Configurations runtime préservées, seuls image, GIT_SHA et label git-sha changés.
- Correctifs associés : bouton de sélection de fichier Sources, migration des anciens choix Imagen vers Gemini Image.
- API et données de démonstration du port 5186 exclues de la livraison.

## Vérifications

146 tests frontend et 526 tests serveur réussis, TypeScript validé. Intégration PostgreSQL locale : filtres compte/source/catégorie/référence, isolation entre comptes, quotas atomiques, concurrence et application avec conservation de l’original.

Avant bascule : backend ready=200 avec ready=true et dbOk=true ; routes scènes/produits/lots sans authentification=401 ; visuel inexistant=404 ; CORS depuis app.feedplug.com=204. Frontend login=200, accès anonyme à l’atelier renvoie la connexion.

Après bascule : api.feedplug.com/api/v1/ready=200 (base prête), app.feedplug.com/login=200. Trafic vérifié à 100 % sur les deux révisions. Aucun événement de sévérité ERROR ou supérieure au contrôle immédiat des nouvelles révisions.

Un appel réel Vertex au modèle gemini-2.5-flash-image, région global, a généré un décor de test sans données client. Test effectué avec le compte de déploiement ; le parcours authentifié complet client → génération → stockage → application n’a pas été rejoué en production. La composition déterministe a été testée localement avec Sharp.

## Retour arrière

Renvoyer 100 % du trafic frontend vers `feedplug-frontend-support-7a48072`, puis backend vers `feedplug-backend-marketing-support-7a48072`. Conserver les tables additives.
