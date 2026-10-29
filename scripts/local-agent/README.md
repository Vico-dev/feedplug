# Qwen local pour FeedPlug

Hermes CLI v0.22.5 + Ollama `qwen3.8:27b` (MLX, NVFP4 installé sur ce Mac). Le modèle local n'utilise pas le quota ChatGPT. Il n'y a pas de bascule automatique de cette conversation : ouvrir Hermes lorsque nécessaire.

## Utilisation

Depuis le dépôt :

```sh
./scripts/local-agent/start.command
# Reprendre la dernière conversation de ce workspace
./scripts/local-agent/start.command --resume
# Déléguer une tâche écrite dans un fichier (une réponse puis sortie)
./scripts/local-agent/start.command --query-file /chemin/vers/tache.txt
# Voir les modifications suivies par Git
./scripts/local-agent/start.command --diff
```

Un double-clic sur `start.command` dans Finder ouvre aussi le terminal. Toujours utiliser ce lanceur pour FeedPlug ; `hermes` seul utilise le profil général.

## Emplacements

- Profil et sessions : `~/.hermes-feedplug/`
- Copie de travail : `~/.hermes-feedplug/workspace/`
- État pour la reprise : `REPRISE.md` dans cette copie.
- Commit d'origine : `~/.hermes-feedplug/base-commit.txt`.

La copie est créée à partir des fichiers committés, sans remote Git, sans symlinks, sans fichiers `.env` ni extensions de clés connues. Les changements non committés et node_modules du dépôt principal ne sont pas copiés. Les fichiers nouveaux non suivis apparaissent avec `git status --short` dans la copie et ne sont pas inclus dans `--diff` tant qu'ils ne sont pas ajoutés à Git. Le lanceur ne réinitialise jamais une copie existante.

## Limites et protections

- Modèle et fournisseur fixés à Ollama local, aucun secours cloud configuré, environnement hérité réduit (pas de clés API ou identifiants cloud hérités).
- Sandbox macOS : écritures limitées au profil et aux répertoires temporaires ; lecture du dépôt principal et des dossiers connus `.ssh`, `.aws`, `.config/gcloud`, `.codex` bloquée ; réseau extérieur bloqué. Les connexions loopback restent autorisées pour Ollama et l'API locale interne de Hermes. Les autres services locaux ne sont donc pas isolés par port.
- Ce dispositif n'est pas une VM et ne masque pas tous les fichiers personnels du Mac. Ne pas placer de secrets dans les tâches ou le profil. Les approbations de commandes Hermes restent actives.
- Contexte configuré à 64000, minimum imposé par Hermes. La mémoire et la vitesse dépendent aussi de la longueur réellement traitée. Un seul travail à la fois.
- Pas d'installation de dépendances automatique dans la copie : demander au pilote de préparer les dépendances requises pour un vrai test applicatif. Une restriction bloquante doit être signalée, pas contournée par l'agent.
- Ni intégration ni déploiement automatiques. Le pilote relit les changements, récupère explicitement les fichiers voulus et relance les tests dans le dépôt principal.

## Passer le relais

Avant de quitter ChatGPT, compléter `REPRISE.md` dans la copie : objectif précis, fichiers concernés, critères de réussite, tests déjà passés, prochaine action. Les anciennes conversations ne sont pas transmises automatiquement à Hermes. À ton retour dans ChatGPT, demander de relire ce fichier et le diff local.

## Recette vérifiée le 29 octobre 2026

Le premier essai Hermes/Qwen a corrigé `qa-local/labels.py` dans la copie, lancé les deux tests Python sans modifier les tests et mis à jour REPRISE.md. Relecture et relance indépendantes : deux tests OK. Durée annoncée par Hermes : 6 min 18 s, 14 appels d’outils. Ce test est une recette isolée, pas un correctif FeedPlug intégré. Aucun fichier applicatif du dépôt principal modifié par Qwen.

Le blocage de lecture du dépôt principal a été vérifié (`Operation not permitted`). Un accès HTTPS externe sous sandbox a échoué à la résolution DNS. Le réseau loopback reste nécessaire à Ollama et au service interne Hermes.

Limite de contexte : Hermes est configuré à 64000 tokens, mais une interrogation `/api/ps` pendant l’essai indiquait 32768 côté runner MLX. La petite tâche a réussi ; la capacité effective à traiter 64000 tokens n’est pas validée. Garder des tâches courtes et utiliser des sessions neuves / REPRISE.md pour les relais. Ne pas promettre un fonctionnement fiable sur de longues conversations avant une mesure dédiée.

Pour un usage interactif, le raccourci `FeedPlug Qwen.command` sur le Bureau lance le profil protégé. Les téléchargements nécessaires à Hermes ont été réalisés pendant l’installation, avant l’exécution cloisonnée de Qwen.
