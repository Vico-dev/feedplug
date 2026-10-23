# Règles — retour Samuel, 23 octobre 2026

Implémentation locale, non déployée.

- Conditions date avant/après, intervalle inclusif et ancienneté en jours. Dates ISO seulement ; jours interprétés en UTC. Dates absentes ou invalides non sélectionnées.
- Création explicite d’un champ personnalisé par l’action Définir une valeur : texte, nombre, date, booléen. Le champ apparaît sur les produits sélectionnés après application ; pas de registre global de définitions de champs. Le type sert à valider et convertir la valeur de cette action.
- Trace des 30 dernières transformations : règle, champ, avant/après, date, portée. Visible dans l’onglet Historique ; recherche aussi dans les snapshots des 50 révisions chargées pour retrouver une trace après réimport. Les générations AI fill réussies sont également tracées.
- Application catalogue par lots de 500 avec progression et curseur, au-delà de l’ancien plafond silencieux de 2000. Pas de nouvelle écriture pour un produit inchangé. Une interruption conserve les lots déjà enregistrés ; ce n’est pas un job durable avec reprise automatique.
- Correction des comparaisons numériques sur valeurs importées sous forme de texte, casts SQL des prix/stocks, snapshots des colonnes lowercase et stockage de plusieurs champs commerciaux en customfields.

Validation : 566 tests backend réussis ; TypeScript ; test du composant historique ; intégration PostgreSQL réelle sur 2101 produits fictifs, isolation compte, persistance du champ numérique, prix/stock et snapshot de description. Aucune donnée client modifiée.

Limites métier : les règles de diffusion restent spécifiques au canal/destination, elles ne remplacent pas les valeurs globales. Les exclusions sont évaluées lors des sorties. Au réimport les valeurs source sont rechargées ; activer « Appliquer automatiquement à l’ingestion » pour recalculer les règles globales concernées. La trace est limitée, pas un journal d’audit immuable. Les actions non idempotentes (ex. prix * 0.9) se cumulent si relancées sur une valeur déjà modifiée ; ne pas les relancer aveuglément après interruption.
