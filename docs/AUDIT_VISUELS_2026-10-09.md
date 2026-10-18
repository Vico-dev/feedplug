# Vérification avant déploiement — 9 octobre 2026

Périmètre : fiche produit, optimisation IA unitaire et atelier de création de visuels. Déploiement suspendu à la demande de Victor ; aucune modification de production pendant cette passe.

## Corrections

- Retrait du raccourci « Scènes et campagnes » de l’en-tête produit. L’onglet Image propose « Créer des visuels pour plusieurs produits », ouvre un nouvel onglet et conserve le produit présélectionné sur l’étape Produits. L’éditeur d’origine reste ouvert avec son brouillon.
- Les réglages d’image et le collage de référence sont verrouillés pendant une génération ou une sauvegarde.
- L’application d’une image unitaire conserve l’image précédente dans les images additionnelles, sans doublon, et mémorise l’original. Les générations suivantes privilégient cet original lorsqu’il est connu.
- Dans l’atelier, changer de décor ou modifier sa configuration invalide l’essai et le résultat précédents. L’étape Résultat ne peut plus présenter un ancien aperçu comme celui du nouveau décor.
- Les crédits et l’historique sont rafraîchis après une interruption de génération, y compris sur erreur de requête.

## Vérifications exécutées

- Suite frontend : 150 tests réussis ; ajout ultérieur d’un test de rafraîchissement des crédits et relance ciblée des 6 tests de l’atelier, tous réussis (151 tests au total dans la suite actuelle).
- Backend : 527 tests de domaine, 1 inventaire des routes, 1 smoke test, tous réussis. Ces tests ne constituent pas une génération réelle chez le fournisseur.
- TypeScript et ESLint ciblé : réussis.
- Vérification visuelle locale de l’éditeur et du nouveau libellé. Cet aperçu utilise des réponses simulées et ne génère aucune image facturable.
- Régressions ciblées : destination conservée, absence de sauvegarde avant application, verrouillage pendant génération, fusion des champs fraîchement sauvegardés, conservation de l’image précédente, recherche rapide, sélection par catégorie, confirmation du coût, essai exclu de la série, invalidation du résultat et crédits après erreur.

## Contrôle restant avant validation métier complète

Générer un essai avec un véritable packshot textile, vérifier le porté et la fidélité des détails, puis valider la chaîne application → galerie → export. La qualité visuelle de l’IA ne peut pas être certifiée par les tests automatisés ou les données fictives de l’aperçu. Aucun audit exhaustif de l’ensemble de FeedPlug n’est revendiqué ici.

## Essai réel du 14 octobre 2026

- Source publique fournie par Victor : https://harcour.fr/fr/octobre-rose/3984-1-marine-navy.html ; photo de face https://harcour.fr/28938-large_default/1-marine-navy.jpg.
- Deux générations réelles avec Gemini 2.5 Flash Image sur Vertex, depuis le générateur local corrigé. Authentification du compte de développement ; stockage substitué par un fichier local. Aucun enregistrement ou crédit client modifié, aucun déploiement. Les appels fournisseur restent facturables au projet Cloud.
- Premier résultat refusé : légende ajoutée en bas. Cause repérée dans la consigne de contexte (« keep this exact on the pack ») ; les métadonnées servent désormais uniquement à identifier le produit, avec interdiction explicite des légendes et surimpressions. Version de cache changée pour ne pas réutiliser les anciens résultats.
- Second résultat : porté naturel en extérieur, sans légende ; capuche, poche, cordons et logo visuellement proches de la source. Fidélité non garantie au pixel près. La source est déjà portée : cela ne valide pas la transformation d’un packshot à plat en porté.
- Artefacts locaux : /private/tmp/feedplug-harcour-test/source.jpg, generated.png, rejected-caption.png et test.json.
- Test de régression ajouté sur le prompt transmis au fournisseur ; 14 tests ciblés réussis.
- Le test local PostgreSQL de l’atelier avait réussi le 9 octobre (isolation des comptes, réservations de crédits, conflits et application idempotente avec génération simulée). L’application et l’export de CE nouveau visuel dans le parcours applicatif réel restent non validés : le compte ouvert ne contenait que le catalogue pilote et le code corrigé n’est pas déployé. Ne pas présenter l’essai fournisseur comme une validation bout en bout de production.
