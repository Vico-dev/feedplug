# Correctif « Voir les comptes » — 23 octobre 2026

Commit : `52739b1`. Construction frontend : `7754fa45-29f8-4ee1-8e44-caf6bd0fb5d5`.

Défaut constaté dans le code : le bouton insérait la liste après tous les groupes d’incidents, sans défilement ni déplacement du focus. Le résultat pouvait rester hors écran. Le test initial vérifiait seulement la présence du texte, pas sa présentation dans une fenêtre.

Correction : dialogue accessible avec prise de focus, état de chargement, message d’erreur et bouton Réessayer. L’ouverture du suivi ferme le dialogue de liste. Aucun changement backend ou de données.

Validation locale : 5 tests de la page et TypeScript réussis. Test ajouté pour présence immédiate du dialogue, focus et chargement ; test du message d’erreur et d’une nouvelle tentative réussie. Les logs récents de la route n’indiquaient aucune erreur serveur ; le seul 401 relevé provenait de la recette non authentifiée précédente.

Production : construction réussie ; révision `feedplug-frontend-dialog-52739b1` déployée puis promue à 100 %. Santé API et base OK, page qualité HTTP 200, aucune erreur serveur observée pendant la vérification. Retour arrière : `feedplug-frontend-quality-f4278fa`. Le navigateur intégré est resté déconnecté : le clic authentifié en production n’a pas été vérifié manuellement.
