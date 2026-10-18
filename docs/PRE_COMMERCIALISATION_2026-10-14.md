# Préparation de la commercialisation — 14 octobre 2026

## Décision proposée

Préparer une ouverture pilote limitée, après recette de la version livrée. Ne pas annoncer aujourd’hui une validation complète du parcours payant ni une fidélité garantie des images IA. Aucun déploiement, paiement, envoi à Google ou message client n’a été effectué pendant cette passe.

## Travail réalisé en autonomie

### Coûts et génération d’images

- Génération unitaire : réservation atomique d’un crédit avant l’appel payant, au lieu d’une vérification puis d’un incrément différé. Un concurrent ne peut plus passer grâce au même dernier crédit.
- Réservation rendue en cas de résultat déjà en cache ou d’échec du générateur. Si le délai HTTP expire, la réservation reste attachée à l’appel jusqu’à sa résolution : le timeout ne doit pas rendre gratuit un appel encore en cours.
- Les crédits unitaires et ceux de l’atelier partagent le compteur existant. Test concurrent sur un compte Starter à 99/100 : une seule réservation acceptée parmi trois appels mixtes.
- Conservation du modèle, du contexte produit, du compte, du profil et du cache lorsque l’image vient d’un fichier téléversé ou déjà stocké. Ces informations étaient auparavant écrasées.
- Correction du texte ajouté par l’IA et invalidation du cache de l’ancien prompt (essai réel Harcour réalisé précédemment dans ce chat).

Limites : l’arrêt brutal d’un processus après réservation peut laisser un crédit réservé sans résultat ; aucune tâche de réconciliation durable n’a été ajoutée. Les quotas de texte utilisent encore le contrôle préalable existant. Les alertes historiques de seuil sont conservées sans second incrément, sur le mois de la réservation (correction finalisée le 18 octobre).

### Sauvegarde et export

- Test sur PostgreSQL local jetable : application en image principale, conservation de l’original dans les images supplémentaires, lecture des valeurs persistées puis construction du CSV GMC réel.
- Vérification des conflits si l’image source change entre génération et application, de l’application idempotente et de l’isolation entre comptes.
- Test du proxy de téléchargement : octets binaires et nom de fichier conservés ; mutation depuis une origine étrangère refusée avec une authentification par cookie.

Limite : le fournisseur et le stockage sont simulés dans le test PostgreSQL. Il ne prouve ni l’accessibilité publique des fichiers GCS ni l’acceptation par Merchant Center.

### Facturation et parcours d’essai

- Tests avec signatures Stripe réelles générées localement, sans réseau ni paiement : mauvaise signature refusée, événement dupliqué non appliqué deux fois, erreur de traitement libérant l’événement pour reprise, base indisponible renvoyant une erreur.
- Relecture des conditions FR dans le code : inscription, FAQ et tarifs annoncent maintenant 30 jours pour l’essai web ; le texte distingue les conditions Shopify et mentionne Stripe carte/SEPA.
- Les droits d’essai et l’accès à la facturation en mode restreint disposent de contrôles et de tests existants ; leur présence ne remplace pas un achat de test complet.

### Compilation avant livraison

La compilation complète a révélé des exports de routes incompatibles avec Next.js, non détectés par le simple contrôle TypeScript initial : contexte facultatif du proxy API et exports `alt`, `size`, `contentType` sur les routes `logo` et `og-image`. Déclarations corrigées en conservant le comportement des routes.

## Points restant à lever avant l’ouverture payante

| Priorité | Point | Preuve attendue / action |
|---|---|---|
| P0 | Livrer et vérifier la version corrigée | Reprendre le déploiement autorisé après revue du bilan, contrôle du parcours sur un compte non administrateur et plan de retour arrière. |
| P0 | Paiement complet en mode test | Checkout Stripe → notification signée → droits du forfait → facture → portail → annulation. Aucun débit réel nécessaire. |
| P0 | Mentions d’entreprise incomplètes | Le code affiche encore « immatriculation en cours » pour capital, siège, RCS et TVA. Fournir les données officielles ; ne rien inventer. Ce constat n’est pas une validation juridique. |
| P0 | Images servies et exportées après expiration de l’aperçu | Vérifier l’accès public à l’URL persistée sans cookie ni signature temporaire ; valider un export avec le vrai stockage. |
| P1 | Offre IA compréhensible | Décider et afficher les limites : atelier limité à 100 images/mois ; génération unitaire selon le forfait (ex. Professional : 500). Les compteurs sont partagés, mais les plafonds diffèrent. Aucun tarif/quota commercial n’a été modifié. |
| P1 | Fidélité du porté | Tester un vrai packshot non porté. La photo Harcour utilisée est déjà portée : elle prouve surtout le changement de décor. Maintenir la validation humaine avant application. |
| P1 | Exploitation | Vérifier réception d’un incident dans le suivi admin, reprise d’un import échoué et procédure de restauration. Le suivi admin a été validé par Victor ; aucun incident artificiel n’a été envoyé en production pendant cette passe. |

## Recette pilote, dans cet ordre

1. Compte non administrateur avec essai actif : importer un petit catalogue représentatif, vérifier les quantités et les erreurs réelles.
2. Corriger un prix, un titre et un visuel ; vérifier les valeurs après rechargement et dans l’export téléchargé.
3. Tester le dernier crédit, un échec de génération et une nouvelle tentative ; contrôler le compteur et l’absence de double application.
4. Réaliser le cycle Stripe en mode test et vérifier les droits affichés ; simuler paiement refusé sans perdre l’accès aux factures.
5. Vérifier le flux public et les retours du canal. Un envoi réussi n’est pas une acceptation Google.
6. Ouvrir à un petit groupe accompagné, avec canal de support identifié et suivi des échecs d’import/export/IA.

Les anciennes estimations de maturité dans les audits de février ou septembre ne constituent pas une preuve de l’état livré aujourd’hui.

## Finalisation du 18 octobre

- Compilation de production Webpack réussie après correction des déclarations de routes (exécutée lors de la passe précédente). Turbopack était resté inactif localement ; il a été arrêté, sans publication.
- Les alertes IA sont évaluées sans compter deux fois une réservation, en conservant son mois d’origine. Test de régression ajouté.
- Le déploiement reste en attente. Les validations Stripe complètes en mode test et stockage/export en environnement livré restent à effectuer ; les tests locaux ne les remplacent pas.

Vérification finale du 18 octobre : 153 tests frontend et 540 tests backend réussis ; contrôle TypeScript et syntaxe backend réussis. Le test PostgreSQL local de la passe précédente couvrait application, galerie, export et concurrence des crédits. Aucun nouveau test fournisseur payant ni déploiement pendant cette reprise.
