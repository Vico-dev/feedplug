# Mapping et contrôle de l’échantillon — 25 octobre 2026

État : implémenté localement, non déployé.

- Création de source CSV et modification du mapping : retrait explicite d’une association (ne supprime pas la colonne ni les produits existants). Recherche des colonnes à la demande si plus de 12 colonnes.
- Les coûts des marchandises et d’expédition associés proposent HT, TTC ou non précisé. Annotation au niveau de la source dans configJson.costTaxBasis. Aucune conversion ni modification des règles de calcul/export. Les annotations existantes sont reprises à l’édition. Mise à jour du mapping et de l’annotation atomique, contrôle du compte source, valeurs autorisées validées côté serveur. Pas de migration SQL.
- Les routes d’analyse renvoient jusqu’à 20 lignes source. Aperçu et contrôles recalculés sur le mapping courant, au lieu de conserver l’ancien mapping détecté.
- Alertes : titres/prix/identifiants/URL manquants sur les colonnes associées, montants illisibles ou négatifs, promo supérieure au prix, URL non HTTP(S), identifiants répétés dans l’échantillon. Aucune donnée remplacée automatiquement, aucune accusation de falsification.

## Limites assumées

- Échantillon seulement : pas de diagnostic exhaustif de l’import, ni de validation de publication sur un canal. Les champs non associés restent couverts par les indications de couverture existantes, pas par ce contrôle de valeurs.
- Réédition d’un fichier stocké sans URL réanalysable : comportement existant de repli sur les colonnes connues, message explicite indiquant l’absence d’échantillon. Pas de nouvelle lecture GCS privée ajoutée dans cette livraison.
- L’annotation HT/TTC est descriptive et partagée par les flux de la source ; elle ne garantit pas la conformité fiscale d’une destination.
- Ce lot porte sur le mapping principal de source, pas l’éditeur des sources d’enrichissement.

## Vérification

TypeScript passé. Tests ciblés frontend : aperçu courant, conservation de zéro, détection de valeurs incohérentes, suppression d’association, annotation non présumée/rechargée. Tests routes backend : validation HT/TTC, écriture atomique via transaction, contrôle compte, échantillon brut borné ; régressions CSV existantes passées. Aucun appel IA payant, donnée client modifiée ou déploiement effectué pour ce lot. Recette Chromium locale avec API simulée passée en 1440 × 1000 et 390 × 844 : remapping, suppression, recherche, choix HT/TTC et payload de création. Contrôle visuel effectué ; fenêtres Sources remontées au-dessus de la sidebar (z-index 80). Cela ne remplace pas une recette sur compte de production authentifié.
