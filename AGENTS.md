# FeedPlug — collaboration avec l’agent local

Pour les tâches petites, indépendantes et bien spécifiées, envisager la délégation à Hermes + Qwen via `scripts/local-agent/launch.py --query-file <fichier>`.
Lire `scripts/local-agent/README.md` avant la première délégation. Un seul agent local à la fois. Le pilote garde les décisions produit, l’architecture, les opérations sensibles, la revue et les déploiements.

- Écrire une tâche bornée avec fichiers concernés, critères de réussite et tests attendus.
- La copie `~/.hermes-feedplug/workspace` peut être ancienne. Vérifier `base-commit.txt` et son état Git avant de déléguer ; ne jamais réinitialiser ses changements existants.
- Ne jamais transmettre de secrets, de clés API ou de données clients sans autorisation spécifique.
- Ne pas supprimer les restrictions du lanceur pour débloquer l’agent. Rapporter les limites.
- Relire le diff et les fichiers nouveaux, puis relancer les tests nécessaires avant toute intégration explicite au dépôt principal.
- Ne pas déléguer une micro-modification si la coordination coûte davantage que sa réalisation : le premier essai local a pris environ six minutes.
- Quand Victor souhaite continuer dans Hermes sans quota ChatGPT, préparer le fichier `REPRISE.md` de la copie avec la tâche suivante et l’état réel des tests. Les conversations ne sont pas synchronisées automatiquement.
