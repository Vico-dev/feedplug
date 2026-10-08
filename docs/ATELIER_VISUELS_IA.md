# Atelier Visuels IA — première version locale

Entrée : Optimiser → Visuels IA (`/optimiser/visuels`), sélection du catalogue ou fiche produit. Aucun changement de navigation latérale.

## Parcours

1. Sélectionner jusqu’à 50 produits, filtrables par catégorie et recherche. Une sélection provenant du catalogue ou d’une fiche passe directement au décor.
2. Décrire un décor ou importer un fond. Références, décors précédents et placement restent secondaires. Le décor est préparé automatiquement pour le lot, sans nom obligatoire.
3. Créer un seul essai avec confirmation des crédits. Après réussite, lancer les autres produits uniquement ; l’essai est conservé dans la galerie. La sauvegarde d’un décor nommé est facultative après l’essai. Les anciens lots sont accessibles via « Mes créations ».
4. Valider chaque brouillon comme image supplémentaire ou principale. L’original et une révision sont conservés ; un remplacement principal est refusé si l’image source a changé entre-temps.

Les lots et scènes sont persistés par compte. Le navigateur pilote les appels successifs : quitter l’atelier interrompt le lancement des produits suivants. Les produits encore en attente peuvent être repris. Une opération déjà en cours n’est pas relancée automatiquement après une panne, pour éviter un second coût fournisseur.

## Limites explicites

- Fonds de campagne : assemblage déterministe 1500 × 1500, packshot détouré transparent obligatoire. Pas de détourage automatique. Les proportions du fond sont conservées avec marges blanches si nécessaire.
- Scènes IA : le décor est une référence, sa reproduction exacte et la fidélité du produit nécessitent une validation humaine. La résolution dépend du modèle, contrairement à la sortie d’assemblage fixe.
- Protection de coût initiale : plafond atelier de 100 images par mois, limité également par le plan ; compteur partagé avec les autres générations d’images. Il ne s’agit pas d’une nouvelle offre commerciale. Un fond généré consomme une génération ; l’assemblage ne lance pas d’appel IA. Les échecs avant résultat et les résultats en cache sont remboursés dans le compteur.
- Aucun remplacement automatique, aucune règle périodique et aucune régénération déclenchée par la synchronisation du catalogue.
- Pas encore de suppression de scènes/lots ni de nettoyage des fichiers orphelins.
- Les images appliquées sont publiées par une URL permanente qui renouvelle la signature de stockage. Les brouillons ne sont pas publiés. Vérifier cette URL depuis l’extérieur au déploiement.

## Validation locale

- Tests interface : confirmation avant appel payant, annulation, conservation des brouillons, confirmation du remplacement principal, réponses périmées de recherche ignorées.
- Tests métier : validation, traitement des images et assemblage réel via Sharp.
- Intégration PostgreSQL jetable : isolation des comptes, concurrence, idempotence, application avec révision, quota atomique et remboursement. Générateur et stockage simulés.
- Aperçu navigateur avec API et visuels de démonstration ; contrôle mobile sans débordement horizontal.
- Le 8 octobre, un appel réel Vertex (gemini-2.5-flash-image, région global) a généré un décor avec le compte de déploiement. Cela valide la disponibilité du modèle dans le projet, pas encore le parcours authentifié complet avec l’identité Cloud Run et le stockage.

## Activation

1. Valider le fournisseur d’images configuré et son accès dans l’environnement de préproduction ; tester génération d’un fond et d’un produit, stockage puis publication.
2. Appliquer `backend-marketing/prisma/migrations/079_visual_workshop.sql` suivant la procédure SQL existante, avant le backend et le frontend.
3. Déployer en conservant les variables et secrets du service, y compris `API_PUBLIC_URL`, le bucket et l’identité de service.
4. Vérifier sur deux comptes l’accès à l’atelier, le quota, la reprise, l’ajout d’image et l’URL publique appliquée. Contrôler les exports supplémentaires/principaux.

Test PostgreSQL opt-in : `VISUAL_TEST_DATABASE_URL=postgresql://visual_test@127.0.0.1:15440/postgres node --test tests/visuals/workshop.integration.test.js` depuis le backend, sur une base jetable neuve. Le test refuse une autre destination.
