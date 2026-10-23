# Retour Samuel — fiabilité de l’atelier IA

État : premier lot implémenté et testé localement, non déployé. Les autres points du retour restent dans RETOUR_SAMUEL_2026-10-23.md.

## Changements

- Conservation en base de la dernière proposition par champ, utilisateur, produit, canal et destination. Table séparée des valeurs appliquées. Activée pour les appels de l’atelier (`retainDraft: true`).
- Les générations texte sont conservées avant envoi de la réponse. La génération image conserve sa proposition dans la résolution de l’appel fournisseur, même si le délai de réponse applicatif est dépassé, tant que le processus serveur poursuit son exécution.
- Récupération explicite à la réouverture via « Dernières propositions IA conservées » ; aucune application automatique ni facturation d’une nouvelle génération lors de la reprise.
- URL signée renouvelée à la récupération des images du bucket configuré.
- Avertissement de sortie/rechargement du navigateur pendant génération ou changements non appliqués. Fermeture de la modale déjà bloquée pendant un traitement ; message désormais explicite.
- Les rafraîchissements du produit ne réinitialisent plus la saisie en cours pour le même produit/canal/destination.
- Comparaison avec les textes actuellement enregistrés.
- Confirmation « URL copiée » et retour d’erreur si le presse-papiers refuse l’opération.

## Limites

Ce n’est pas un historique complet : chaque nouvelle génération remplace la dernière proposition du même champ. Les retouches manuelles ne sont pas enregistrées automatiquement. La fermeture sans appliquer les abandonne après confirmation. Les anciennes propositions générées avant activation ne sont pas récupérables.

Un arrêt du serveur avant persistance peut encore perdre une génération. Les protections navigateur sont celles autorisées par le navigateur ; elles ne remplacent pas une file de tâches durable. Ne pas annoncer une garantie absolue de sauvegarde en arrière-plan. Les appels réalisés hors de cet atelier sans retainDraft ne sont pas couverts.

La reprise reste volontaire : une proposition conservée peut être déjà appliquée ou plus ancienne que les données source. Pas de décision automatique sur la qualité ou la fraîcheur du contenu.

## Validation

- Tests frontend : récupération sans application, protection de fermeture/rechargement, avertissement d’échec de sauvegarde, copie réussie/refusée, rafraîchissement parent sans perte et parcours existants.
- Tests backend : écriture distincte, limites de champs, échec explicite, isolation utilisateur/compte/destination et enregistrement image avant réponse.
- PostgreSQL local : migration réelle, sauvegardes parallèles par champ, refus intercompte, récupération par utilisateur/destination et valeur produit originale intacte.
- Aucun appel IA payant et aucune donnée client utilisés pour ces tests.

## Activation

Appliquer 082_ai_generation_drafts.sql puis déployer backend et frontend sur révisions sans trafic. Tester avec un produit QA et un compte non propriétaire. Confirmer une reprise après fermeture, vérifier qu’Appliquer reste nécessaire, puis promouvoir.

La copie est un outil de récupération limité, pas une sauvegarde d’archive. Les lignes sont remplacées par champ et supprimées en cascade avec le produit, l’utilisateur ou le compte.
