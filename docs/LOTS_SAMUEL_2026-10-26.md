# Lots Samuel préparés pour livraison groupée — 26 octobre 2026

État : changements locaux uniquement. Aucun déploiement de ces lots.

## Titres et points forts IA

- Génération de titre avec consignes de modification minimale, conservation modèle/variantes, ordre naturel et aucune obligation de déplacer la marque. Retrait du gabarit rigide dans les conseils GMC.
- En cas de fournisseur indisponible, le secours conserve le titre source nettoyé et limité à la taille cible, au lieu de fabriquer un titre à partir de mots-clés.
- Cache versionné avec contexte de caractéristiques pour éviter les anciennes propositions après modification des attributs.
- Highlights : jusqu’à cinq points selon les faits disponibles, cible 5–12 mots, plafond 150 caractères, dédoublonnage de formulations proches, coupe à la frontière des mots. Pas de titre ajouté pour remplir un résultat vide.
- L’efficacité rédactionnelle réelle doit encore être évaluée sur des propositions générées pour des produits marchands. Tests effectués sans appel fournisseur payant ; ce n’est pas un fine-tuning ni une garantie contre toutes les inventions.

## Catégories Google

- Référentiels officiels français et anglais embarqués (sources dans backend-marketing/data/README.md), sans téléchargement à chaque recherche en production.
- Recherche par nom ou identifiant dans l’édition de la fiche ; chemin hiérarchique affiché, sélection explicite de l’ID. Valeur existante conservée si inconnue ou si la recherche échoue ; l’utilisateur enregistre ensuite la fiche.
- Réponses obsolètes ignorées lors d’un changement de produit/recherche.
- Validation des identifiants et chemins exacts ; une catégorie précise valide n’est plus généralisée à un parent par approximation. Les propositions IA inconnues du référentiel sont refusées. Cette validation porte sur l’existence de la catégorie, pas sur sa pertinence pour chaque produit.
- Données ajoutées au Dockerfile pour que le référentiel soit disponible après construction.

## Règles et ergonomie

- Comparaisons numériques et regex visibles sans mode avancé, libellés lisibles, saisie numérique pour les comparaisons.
- Blocage local des comparaisons vides, intervalles inversés et regex invalides avant aperçu/enregistrement ; les vérifications serveur restent actives.
- Copier un champ : option « conserver la première valeur » pour une référence persistée sur le produit. Zéro et faux sont des valeurs existantes, pas du vide. L’option ne constitue pas une archive immuable et ne garantit pas la conservation à travers un réimport.
- AND/OR et rechercher/remplacer étaient déjà présents ; pas de second moteur ajouté.
- Texte de secours sur le CTA des suggestions IA si actionLabel est absent ou vide. La cause exacte du bouton observé par Samuel n’est pas prouvée sans reproduction de son état initial.

## Validation et points encore ouverts

Suite serveur (métier, inventaire de routes et contrats d’accès) passée ; TypeScript et tests frontend ciblés passés. Tests couvrant titres de secours, contexte du cache, dédoublonnage, référentiel, valeur de référence, recherche asynchrone et validation de conditions. Parcours IA existant conservé par ses tests.

Recette navigateur locale sur composants réels, avec API simulée et trafic externe bloqué : catégorie sélectionnée explicitement, contrôle du rendu bureau/mobile sans débordement, ouverture des règles, comparaison numérique vide bloquée, zéro accepté et passage à l’étape suivante. La page temporaire de recette a été supprimée.

Avant livraison groupée : recette intégrée avec sauvegarde/relecture sur un compte QA et évaluation de quelques générations réelles. La recette locale avec API simulée ne prouve pas ces parcours de bout en bout.

Restent hors de ce lot : historique IA complet au-delà de la dernière proposition, diagnostic exhaustif de toutes les lignes d’un import (le mapping contrôle un échantillon), réanalyse privée des fichiers GCS existants à l’édition et clarification des autres difficultés de catalogue non décrites précisément par Samuel. Ne pas annoncer la clôture de tout le retour Samuel.
