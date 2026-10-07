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

## Complément du 7 octobre — atelier IA et champs supplémentaires

- La sélection d'une destination dans l'atelier IA n'est plus ramenée à la destination initiale. Les sélecteurs sont bloqués pendant la génération/enregistrement et tant qu'un brouillon est présent.
- Une génération seule ne déclenche pas l'application des textes. Les tests de la modale utilisent des réponses IA simulées ; aucun appel payant réel validé ici.
- Après la sauvegarde des textes optimisés, la sauvegarde d'une image relit les attributs courants pour préserver les optimisations. Les images partagées restent modifiables uniquement depuis la version globale.
- Ajout d'attributs standard et de champs personnalisés depuis la fiche, même sans mapping initial. Les noms internes sont exclus. Un champ personnalisé doit être associé au mapping d'export pour être diffusé.
- Sauvegarde des seuls champs standard modifiés ; fusion des attributs modifiés avec les attributs relus avant sauvegarde pour réduire les écrasements de données plus récentes. Ce mécanisme n'est pas un verrou transactionnel contre des écritures exactement simultanées.
- Les modifications du mapping sont dirigées vers les colonnes standard ou customfields attendus par l'API.
- Validation : 134 tests frontend ; 14 tests serveur ciblant product-detail, enrichment-suggestions, enriched-description, rules-output ; TypeScript et lint ciblé.
- Vérification navigateur locale : ajout de Couleur = Doré, sauvegarde puis rechargement, attribut conservé et fiche intacte. Le mock d'API a été adapté aux mises à jour partielles. L'ancien onglet était resté sur une erreur de connexion ; un nouvel onglet a permis de terminer ce contrôle. Capture : /private/tmp/feedplug-fields-validated.png.
- Déploiement non effectué : authentification Google Cloud expirée. La validation sur une fiche réelle et avec les fournisseurs IA reste à effectuer.
