# Qualité produit — première version

État : livraison du 23 octobre 2026 ; voir DEPLOIEMENT_QUALITE_PRODUIT_2026-10-23.md pour les contrôles et les révisions.

## Utilisation

Entrée admin « Qualité produit », `/admin/quality`. Accès serveur exclusivement staff, comme le support existant.

- Périodes de 7 ou 30 jours ; comparaison du nombre de comptes touchés avec la période précédente de même durée.
- 50 groupes maximum, triés par comptes distincts puis occurrences. Groupement par route serveur et statut HTTP ; CSV par code de parseur ; navigateur par section.
- 50 comptes maximum par groupe, lien vers leur panneau de suivi.
- CSV : comptes ayant une analyse ultérieure réussie du même nom sous sept jours. Ne prouve ni identité du contenu ni import terminé. Les cohortes récentes sont incomplètes.
- Exclusion des doublons SupportEvent/ImportAttempt quand compte et référence correspondent.
- Pistes d’investigation déterministes, pas de cause affirmée ni correction automatique.

## Limites assumées

Ce n’est pas un suivi complet du parcours : aucune déduction d’abandon, aucun taux de réussite global, aucun effet causal attribué à une livraison. Le décompte utilise les événements enregistrés, pas un export exhaustif des logs Google Cloud. Les incidents sans compte identifié ne sont pas disponibles ici. Un groupe peut rassembler plusieurs causes techniques. La première occurrence affichée appartient à la fenêtre observée (jusqu’à deux périodes), pas forcément à toute l’histoire du problème.

Aucun nouveau contenu de fichier, message libre, mot de passe ou donnée saisie n’est collecté. Aucun abonnement à une synthèse IA n’est créé.

## Validation

- 7 tests backend : accès staff, bornage de période, clés invalides, corrélation et libellés.
- 3 tests frontend : affichage, navigation vers les comptes, accès non-staff et indisponibilité.
- Test PostgreSQL local : SQL réel, décompte distinct, comparaison, dédoublonnage CSV, cloisonnement des nouvelles tentatives et liste des comptes.
- TypeScript et syntaxe vérifiés.

## Livraison

Appliquer `081_product_quality_indexes.sql` avant activation. Pour une table déjà volumineuse, planifier la création des index hors pic ou utiliser CREATE INDEX CONCURRENTLY hors transaction. Livrer backend et frontend avec recette staff et non-staff sur révision sans trafic avant promotion.

## Suite proposée

Instrumentation limitée aux étapes import, connexion boutique et image IA, avec identifiant d’action, démarrage et résultat métier final. Ne pas assimiler un HTTP 202 à une réussite. Relier ensuite les correctifs à une date de livraison et comparer les cohortes à volume d’usage comparable. Une synthèse IA pourra s’appuyer sur ces mesures validées.
