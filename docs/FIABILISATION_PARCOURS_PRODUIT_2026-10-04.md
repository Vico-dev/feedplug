# Fiabilisation du parcours produit — 4 octobre 2026

## Corrections

- La réponse de détail produit conserve les colonnes normalisées de la base avant les champs bruts d'import : prix, identifiant, titre et valeurs nulles ne peuvent plus être écrasés par `customfields`. Les champs supplémentaires restent disponibles.
- Le client conserve cette priorité et normalise les prix numériques, à virgule ou suffixés d'une devise ISO. Les valeurs invalides deviennent null, jamais NaN ni zéro artificiel.
- Les requêtes du catalogue sont numérotées. Les réponses, erreurs et fins de chargement obsolètes sont ignorées, y compris pour les scores et statistiques. Une nouvelle recherche invalide immédiatement la précédente pendant la temporisation de saisie.
- La fiche utilise le même défaut Google que le catalogue et le moteur d'export : sélectionné sauf exclusion explicite. Ce correctif ne modifie aucune activation enregistrée.
- La complétude de la fiche et le catalogue utilisent les mêmes champs de préparation : titre, description, image, prix, lien, marque, catégorie et identifiant GTIN/MPN/SKU. Les replis sur champs historiques vides sont alignés avec les compteurs SQL.
- La fiche indique « Champs requis complets », indépendamment du score SEO, de l'activation du canal et de l'acceptation Google. Les résultats Merchant Center restent consultables dans Flux ; aucune approbation par Google n'est déduite de la complétude.

## Validation

- Frontend : 119 tests réussis ; contrôle TypeScript réussi.
- Backend : 511 tests réussis (509 domaine, 1 inventaire de routes, 1 smoke).
- Régressions couvertes : réponse d'un ancien flux après le nouveau, erreur ancienne, effacement de recherche suivi immédiatement d'un changement de flux, ancien score, prix brut suffixé de devise, prix nul/zéro, priorité des champs canoniques et règle Google par défaut.
- Aperçu catalogue local accessible. Pas d'écriture de produits ni d'envoi vers Google pendant ces vérifications.
- Correctifs locaux, non déployés à cette étape.
