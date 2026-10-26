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

## Dernier lot : application atomique, historique et contrôles d’import

- Application unitaire IA : une transaction PostgreSQL verrouille le produit, sauvegarde une révision puis écrit ensemble la version de diffusion, les champs globaux et le visuel éventuel. Le frontend n’enchaîne plus PATCH puis PUT. En cas d’échec, l’éditeur reste ouvert. Les versions de destination ne modifient pas la fiche globale.
- Historique avant/après des applications via cet éditeur : 30 dernières applications conservées, séparées entre fiche et diffusion, datées, avec plateforme/destination. Les propositions non appliquées ne sont pas des modifications. Aucun historique ancien n’est inventé. Conservation de cette trace lors d’un réimport CSV/TSV.
- Contrôles sur chaque produit parcouru par l’import CSV/TSV (dans la limite d’import du compte), avant enrichissement : titre/prix/lien/image manquants, prix ambigu/négatif et URL invalide. Résultat conservé dans la fiche et explicitement présenté comme un constat du flux source. Ce n’est pas une détection de fraude ni une validation exhaustive de tous les attributs ou connecteurs.
- Parseur CSV : conserve un prix zéro, refuse les montants ambigus/négatifs au lieu de les convertir en montant positif. Les anciennes données ne sont pas réécrites rétroactivement ; les produits inchangés conservent leur prix existant jusqu’à mise à jour/réimport effectif.
- Tests supplémentaires : rollback de sauvegarde simulé, portée destination, conservation des champs annexes/image originale, applications successives, erreur d’enregistrement dans la fenêtre, diagnostic sur la 25e ligne d’import, prix zéro. Suite serveur passée et tests frontend/TypeScript passés. Recette navigateur locale de l’historique et des diagnostics, bureau/mobile, sans débordement.

### Livraison groupée

Déployer **le backend avant le frontend** : le nouvel éditeur attend la sauvegarde atomique. Vérifier la table FeedItemRevision existante ; aucun nouveau schéma n’est requis. Tester sauvegarde/relecture sur compte QA et exports avant promotion complète. Les tests de transaction utilisent un double de base, pas une transaction PostgreSQL réelle. Aucun appel IA payant, aucune donnée client modifiée et aucun déploiement pendant ces lots.

Restent à valider avant promotion : transaction réelle sur compte QA, sauvegarde/relecture/export, qualité de quelques générations réelles. Hors de cette livraison : historique rétroactif des opérations anciennes, historisation de tous les autres points d’entrée IA, diagnostic de tous les connecteurs, réanalyse privée GCS à l’édition et difficultés de catalogue non décrites précisément. Ne pas annoncer la clôture de tout le retour Samuel.
