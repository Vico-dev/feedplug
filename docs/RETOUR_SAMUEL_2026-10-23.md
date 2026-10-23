# Retour utilisateur Samuel — notes transmises le 23 octobre 2026

Ces observations proviennent de Samuel via Victor. Elles constituent des problèmes à qualifier, pas des diagnostics techniques confirmés ni une autorisation de tout modifier immédiatement.

## Priorité 1 — confiance et conservation

- Génération IA : Samuel signale une perte si la fenêtre est quittée pendant la génération. Reproduire fermeture par croix, clic extérieur, Échap, navigation et rechargement. Vérifier séparément génération, sauvegarde du brouillon et application à la fiche. Le code actuel de la modale bloque déjà sa fermeture pendant `busy` et demande confirmation pour les résultats non appliqués ; cela ne prouve pas que tous les chemins de sortie sont protégés. Évaluer la sauvegarde serveur d’un brouillon récupérable plutôt qu’un simple enfermement dans la fenêtre.
- Historisation et avant/après peu visibles : distinguer proposition et valeur appliquée ; afficher les versions et permettre un retour explicite.
- Coût des biens et coût d’expédition : préciser HT/TTC au mapping, vérifier stockage et usage avant toute conversion. Ne pas supposer une taxe universelle.
- Ingestion : alerter sur les valeurs manquantes ou incohérentes. L’outil peut détecter une incohérence, pas affirmer qu’une donnée est falsifiée sans preuve.

## Priorité 2 — qualité IA et catégorisation

- Titres : ordre des mots peu naturel. Collecter des exemples source/résultat attendu, établir un petit jeu d’évaluation, revoir les consignes et le contexte avant de décider d’un fine-tuning.
- Highlights : plus concis, sans répétition ; vérifier absence d’informations inventées.
- Catalogue : éléments peu clairs ; préciser les tâches où Samuel hésite.
- Catégories Google : choix assisté par recherche et hiérarchie, avec identifiant valide plutôt qu’une liste interminable.
- Vérifier la catégorisation sur des exemples représentatifs et distinguer suggestion/choix confirmé.

## Priorité 3 — ergonomie immédiate

- Mapping : améliorer le choix dans la liste déroulante ; croix pour retirer explicitement une association sans supprimer la donnée source.
- Onglet des optimisations IA : clarifier les actions ; identifier le bouton vide (écran et état à reproduire).
- Image : retour visible après copie d’URL et message si la copie échoue. Lecture du code : `copyImageUrl` écrit dans le presse-papiers sans confirmation.

## Règles — besoins à qualifier

1. Conserver des valeurs intermédiaires pour un scoring produit : définir durée, périmètre (produit, flux, exécution), écrasement et usage.
2. Regex.
3. Opérateurs numériques sur les champs numériques.
4. Conditions « au moins une vraie » et combinaisons logiques.
5. Rechercher/remplacer.

Première lecture : le contrat backend (`rules/schemas.js`) contient déjà regex, lt/lte/gt/gte et search_replace. Il faut vérifier leur exposition dans l’interface et leur fonctionnement avant de les réimplémenter. L’existence dans le moteur ne garantit pas leur accessibilité pour Samuel.

## Critère de validation commun

Pour chaque point : observation initiale, scénario reproductible, résultat attendu, correction minimale, test de non-régression et validation du parcours visible. Ne pas présenter un besoin de visibilité comme une absence de fonctionnalité avant vérification.
