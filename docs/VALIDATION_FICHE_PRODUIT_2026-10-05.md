# Validation de la fiche produit — 5 octobre 2026

## Périmètre et limite

Nouvelle interface locale uniquement. Aucun déploiement ni écriture de catalogue en production.
La lecture de https://app.feedplug.com a été refusée par le contrôle automatique d’autorisation : limite d’usage, puis nouvel accès refusé tant que cette limite n’est pas rétablie. La validation sur une fiche réelle reste à faire.

## Tests effectués

- 126 tests frontend passent (18 fichiers), avec deux workers pour éviter la saturation locale observée lors d’une première exécution parallèle (un test catalogue avait dépassé 5 secondes).
- TypeScript et ESLint des composants modifiés passent ; diff sans erreur d’espacement.
- Tests d’intégration avec API simulée : plusieurs champs modifiés, changement d’onglet, sauvegarde, disparition de l’alerte corrigée ; brouillon conservé en cas d’échec de sauvegarde ; prix nul/zéro ; restauration de valeur ; navigation clavier ; atelier IA sans génération automatique.
- Aperçu local représentatif : titre long, description détaillée, trois visuels de test et trois destinations. Modification de marque et prix, passage Diffusion → Historique, sauvegarde : nouveau prix 29,90 EUR, marque renseignée, champs requis complets et révision manuelle visibles.
- Galerie contrôlée à 390 px : passage image 1 → image 2, commandes dans la fenêtre, fermeture Échap, largeur de contenu 390 px.

## Corrections issues de la validation

- Sauvegarde : actualisation en arrière-plan pour conserver le contexte visuel.
- Si l’écriture réussit mais que la relecture échoue, message explicite au lieu d’une confirmation trompeuse de fiche actualisée.
- Annulation : réinitialisation des préférences de source des champs.
- Galerie : fenêtre accessible, focus géré, commandes nommées et accessibles sur mobile, navigation au clavier.

L’aperçu et ses sauvegardes utilisent exclusivement des données locales simulées ; ils ne prouvent pas le bon fonctionnement d’un enregistrement sur l’API de production.
