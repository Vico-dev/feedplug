# Déploiement éditorial IA — 28 octobre 2026

Commit `03099e5`, backend uniquement. Archive Git exacte, sans modifications locales non liées. Frontend inchangé.

- Construction `0ec42a1f-ad3a-41f5-9527-cacb97b22486` : SUCCESS.
- Image `gcr.io/feedplug-prod/feedplug-backend-marketing:03099e5`.
- Révision `feedplug-backend-marketing-editorial-03099e5` créée sans trafic, tag `editorial-qa`.
- Tests de l’image construite : job `feedplug-editorial-smoke-03099e5-gp7h2`, terminé avec succès. Fournisseur simulé, aucun appel IA payant et aucune écriture en base. Vérification du remplissage, références, décimales, texte interface et faux positifs sur les unités.
- Premier contrôle HTTP expiré pendant le démarrage, sans promotion. Nouveau contrôle : /health 200, /api/v1/health 200, ready=true, prismaReady=true, dbOk=true, latence DB 7 ms ; route protégée sans session 401 attendu.
- Promotion explicite de la révision à 100 % effectuée le 28 octobre, vers 18:02 UTC.
- Après bascule : santé API publique et proxy frontend 200, base prête ; latence DB ponctuelle 8 et 3 ms. Route protégée via frontend sans session 401 attendu.
- Aucun log ERROR ou HTTP 5xx trouvé sur la révision au contrôle immédiat (fenêtre 15 minutes). Ce n’est pas une observation prolongée.

Retour arrière disponible : `feedplug-backend-marketing-samuel-3a7c365`.

Les résultats éditoriaux comparatifs et leurs limites sont documentés dans RECETTE_EDITORIALE_SAMUEL_2026-10-28.md. Aucun contenu client existant n’a été réécrit : le correctif concerne les prochaines générations, avec nouvelles versions de cache. Aucun nouveau schéma.
