# Mapping et contrôle de l’échantillon — 25 octobre 2026

État : déployé le 26 octobre 2026, commit 17deeb1.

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

TypeScript passé. Tests ciblés frontend : aperçu courant, conservation de zéro, détection de valeurs incohérentes, suppression d’association, annotation non présumée/rechargée. Tests routes backend : validation HT/TTC, écriture atomique via transaction, contrôle compte, échantillon brut borné ; régressions CSV existantes passées. Aucun appel IA payant ni donnée client modifiée pendant la recette. Recette Chromium locale avec API simulée passée en 1440 × 1000 et 390 × 844 : remapping, suppression, recherche, choix HT/TTC et payload de création. Contrôle visuel effectué ; fenêtres Sources remontées au-dessus de la sidebar (z-index 80). Cela ne remplace pas une recette sur compte de production authentifié.


## Livraison du 26 octobre 2026

- Constructions réussies : frontend 927d38c4-ae6e-442f-83ba-06ebd40dc574 ; backend 38dd09c2-052a-435e-9b73-9788a8393462.
- Révisions mapping-17deeb1 des deux services testées sans trafic puis promues à 100 %, serveur puis interface (08:20–08:21 UTC).
- Première santé serveur dégradée pendant initialisation Prisma ; aucune promotion à ce stade. Nouveau contrôle ready=true/dbOk=true avant promotion.
- Santé API et proxy publics après promotion : ready=true/dbOk=true, latence DB ponctuelle 4–5 ms. Pages login/optimiser 200. Routes protégées 401 attendu sans session ; contrôle additionnel PUT mapping et POST analyse/upload sur serveur isolé.
- Retour arrière : backend feedplug-backend-marketing-samuel-319654d ; frontend feedplug-frontend-network-133b6eb. Aucune migration SQL.
- Recette navigateur réalisée localement avec API simulée ; pas de création de source dans un compte client en production.
