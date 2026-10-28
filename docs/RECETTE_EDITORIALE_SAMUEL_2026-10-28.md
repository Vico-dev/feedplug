# Recette éditoriale et bilan Samuel — 28 octobre 2026

## État du test éditorial

Autorisation explicite de Victor obtenue pour copier dix produits et transmettre leurs données au fournisseur IA configuré, avec consommation IA. Exécution `feedplug-editorial-qa-3a7c365-jtbkt` terminée avec code 0 le 28 octobre 2026 ; marqueur `QA_CLEANUP_OK` confirmé.

Dix produits réels distincts du catalogue Samuel copiés dans un compte et un flux QA temporaires en pause, sans diffusion automatique. Appels via le proxy de production : dix générations de titre et dix de points forts. Aucun résultat appliqué au catalogue client. Suppression du compte, de la source, du flux, des produits QA et de leur compteur d’usage en fin de test ; les journaux techniques et la comptabilisation fournisseur ne sont pas supprimés.

Échantillon réparti alphabétiquement dans au plus 250 titres distincts, un seul marchand spécialisé équitation. Ce n’est pas un échantillon aléatoire ni une validation générale de tous les secteurs.

## Verdict éditorial

La qualité éditoriale n’est pas validée pour une application massive automatique. Les vingt appels réussissent techniquement, mais plusieurs résultats nécessitent une correction.

- Les dix produits reçoivent cinq points forts, y compris des descriptions brutes ajoutées aux propositions. Cela contredit la consigne de ne pas compléter avec du remplissage.
- Répétitions évidentes : cuir doublé du bridon, compatibilité et tailles de cartouche, capuche de la doudoune, forme anatomique de la sangle.
- Fragments incorrects : « Configurer mon produit » et découpage de « 2.0 » en deux lignes ; plusieurs longues phrases tronquées en fin de liste.
- Allégations renforcées : « qualité supérieure » ajoutée au fil acrylique des bandes, sans cette qualification dans la source. Les affirmations de sécurité présentes dans les descriptions ne sont pas vérifiées par cette recette.
- Titres : ajout de caractéristiques souvent utiles, mais accumulation excessive sur le casque ; perte de « FW25 » sur le pantalon Adèle. Le titre de la cartouche reprend deux formats du descriptif sans permettre de déterminer une variante exacte.

### Causes identifiées dans le code

`optimization/highlights-generator.js` : `buildGmcHighlights` ajoute systématiquement les caractéristiques structurées et les fragments de description après les propositions IA. Le découpage des descriptions sur chaque point casse les références comme 2.0. La troncature à 150 caractères peut laisser une phrase incomplète. Le filtre lexical de factualité contient des unités sans frontière de début, donc ne constitue pas une preuve de factualité. Le contexte descriptif IA est limité à 400 caractères : des faits utiles situés plus loin sont absents du prompt.

### Correctif recommandé

1. Ne pas compléter une réponse IA valide avec des extraits bruts ; accepter moins de cinq faits.
2. Revoir le secours : faits structurés sûrs et phrases complètes uniquement, exclusion des textes d’interface, découpage respectant les nombres et références.
3. Exiger la conservation des références modèle/collection/variante dans les titres ; éviter de réunir plusieurs variantes faute de donnée exacte.
4. Ajouter des tests reproduisant ces échecs puis rejouer une évaluation comparative. Aucun correctif de code ni nouveau déploiement n’a été réalisé pendant cette recette.

## Grille de jugement

Pour chaque source et proposition :

- Fidélité aux faits, matière, modèle, couleur, taille et quantités.
- Ordre naturel des mots et conservation des éléments différenciants.
- Absence d’allégations ajoutées, d’informations inventées et de répétitions.
- Points forts concis et informatifs ; un résultat vide n’est acceptable que si les données ne permettent pas de faits utiles.
- Séparer défaut du flux source, défaut de génération et indisponibilité technique.

Ne pas qualifier cette recette de fine-tuning, ni déduire une qualité générale à partir de dix produits.

## Bilan documentaire des retours

| Sujet | État et preuve disponible | À valider / limite |
| --- | --- | --- |
| Mapping, suppression d’association, coûts HT/TTC | Livré dans 17deeb1, tests ciblés et recette locale documentés | Annotation descriptive, aucune conversion fiscale |
| Titres et points forts | Consignes et dédoublonnage livrés dans le lot 3a7c365 | Évaluation réalisée : défauts de remplissage et de conservation des références confirmés |
| Avant/après et application IA | Livré ; transaction PostgreSQL, historique et relecture via proxy authentifié validés | Historique borné, pas rétroactif ni commun à tous les points d’entrée IA |
| Catégories Google | Recherche et validation du référentiel livrées ; route QA validée | Pertinence de la catégorie sur des produits marchands à examiner |
| Règles date, champs personnalisés, historique et lots catalogue | Implémentation et recette PostgreSQL sur 2101 produits documentées dans REGLES_SAMUEL_2026-10-23.md | Rejouer le parcours visible ; reprise automatique après interruption non fournie |
| Regex, numérique, AND/OR, rechercher/remplacer | Exposition et validations améliorées ; moteur déjà présent | Mémoire de valeur limitée ; transformations non idempotentes à ne pas relancer aveuglément |
| Ingestion incohérente | Aperçu mapping puis diagnostics CSV/TSV livrés | Pas de couverture de tous les connecteurs, ni détection de fraude |
| Bouton IA vide | Libellé de secours livré | État initial de Samuel non reproduit avec certitude |
| Catalogue peu clair | Retour initial trop général | Identifier une tâche et une hésitation précises avec Samuel |

Les documents historiques décrivent parfois un état local antérieur : ne pas les utiliser seuls pour affirmer qu’un scénario est validé en production aujourd’hui. La livraison technique du lot est tracée dans DEPLOIEMENT_LOTS_SAMUEL_3A7C365.md.

## Exemples avant/après

### 1. Bandes De Repos Arjuna 3m Unies

Titre proposé : Bandes De Repos Arjuna 3m Fuschia Acrylique Fabrication Française

Constat : Qualification « qualité supérieure » non étayée.

- Fil acrylique français de qualité supérieure
- Idéales après l'effort ou pendant la convalescence
- Fermeture scratch de 50mm pour un maintien sûr
- Les bandes de repos servent à soulager l'articulation du boulet et les tendons
- Bande de repos de 3m vendues par paire

### 2. Bridon Canter Mylord

Titre proposé : Bridon Canter Mylord Marron/vert en Cuir Doublé avec Joncs Paillettes et Rênes Eventer

Constat : Répétition du cuir doublé.

- Fabriqué en cuir doublé résistant
- Frontal et muserolle ornés de joncs à paillettes
- Design frontal et muserolle bombés pour le confort
- Muserolle avec passant amovible pour personnalisation
- Fabriqué en cuir doublé, il est conçu pour la durabilité et le confort

### 3. Cartouche Seaver Pour Airbag

Titre proposé : Cartouche Seaver pour Airbag 24g ou 33g Certifiée UE2016/425

Constat : Compatibilité et tailles répétées ; variante exacte non déterminée.

- Compatible avec les airbags Seaver Safe Fit et Cavalleria Toscana
- Deux tailles disponibles : 24g (XXS-XS) et 33g (S-XL)
- Conçue pour un usage unique après le déclenchement de l'airbag
- La cartouche Seaver, s'adapte sur l'Airbag Seaver Safe Fit et l'Airbag Cavalleria Toscana
- 24g pour les airbags du XXS au XS

### 4. Casque Samshield 2.0 Miss Shield Premium Modèle 52

Titre proposé : Casque Samshield 2.0 Miss Shield Premium Noir Modèle 52 Crystal Fabric Alcantara Certifié CE VG1 ASTM/SEI

Constat : Titre chargé ; texte interface et version 2.0 découpée.

- Élégance féminine avec détails étincelants en Crystal Fabric
- Maintien parfait pour une stabilité optimale lors de l'action
- Coque en alcantara offrant un confort et un toucher premium
- Configurer mon produit L'élégance est au rendez-vous pour cette Miss Shield Premium 2
- 0 avec ses détails ornés de Crystal Fabric

### 5. Doudoune Gem Royale

Titre proposé : Doudoune GEM Equitation Royale Femme Noir, Chaude, Déperlante avec Capuche

Constat : Capuche répétée ; dernière phrase coupée.

- Garde les cavalières bien au chaud durant l'hiver
- Capuche intégrée au style moderne pour plus de protection
- Très chaude et déperlante, elle offre une protection adaptée aux journées froides et aux conditions météorologiques hivernales
- Sa capuche apporte une protection supplémentaire tout en complétant son style moderne
- Fonctionnelle, elle dispose d’une poche intérieure pratique pour ranger votre téléphone ainsi que de poches extérieures doublées en polaire pour

### 6. Gilet Airbag Freejump X'Air Safe

Titre proposé : Gilet Airbag Freejump X'Air Safe Équitation Cross NF S 72 800

Constat : Comparaison de protection répétée ; phrases coupées.

- Airbag intégré pour une protection optimale et efficace
- Protection 8x supérieure à un gilet de cross standard seul
- Les impacts sont ainsi mieux répartis avec une protection qui est huit fois supérieur à un gilet de cross tout seul, mais également quatre fois
- Le générateur de gaz entre la cartouche et l'airbag est ultra-rapide avec un cordon breveté
- La vitesse de gonflement complet est de 89 ms (pour une taille M), ce qui vous garantit une utilisation possible quelle que soit la hauteur de votre

### 7. Mini-Chaps Ego7 Lyra

Titre proposé : Mini-Chaps Ego7 Lyra Cuir Pleine Fleur Marron

Constat : Coupe ajustée répétée ; formulations génériques.

- Idéales pour l'équitation quotidienne
- Fabriquées en cuir de vachette pleine fleur
- Offrent une coupe élégante et ajustée
- Leur coupe élégante et ajustée convient parfaitement à toutes les morphologies grâce à sa charte de taille demi-mesure
- Elle possède un élastique sur l'arrière afin d'apporter du confort et une meilleure adaptation à la forme du mollet

### 8. Pantalon Samshield Adèle FW25

Titre proposé : Pantalon d'équitation Samshield Adèle Feather, cristaux Swarovski, grips genoux, taille moyenne

Constat : Référence FW25 perdue ; points promotionnels et longs.

- Garantit une liberté de mouvement totale à cheval
- Véritable best-seller et coup de cœur des cavalières, le pantalon d’équitation Adèle est la parfaite alliance entre élégance, technicité et confort
- Conçu pour répondre aux exigences des cavalières les plus passionnées, il offre un effet seconde peau incomparable
- Pratique et fonctionnel, il dispose de deux poches zippées à l’avant, d’une poche téléphone discrète et sécurisée
- La ceinture élastique assure un maintien parfait sans compression, tandis que les plis sur le devant apportent une touche élégante au style classique

### 9. Sangle Bavette Kentucky Anatomique Avec Mouton

Titre proposé : Sangle Bavette Kentucky Anatomique Avec Mouton Cuir Artificiel Mousqueton Plat Brun

Constat : Forme anatomique répétée ; phrase coupée.

- Forme anatomique libérant les coudes du cheval
- Sa forme anatomique libère les coudes du cheval, favorisant des mouvements naturels et fluides, tandis que les élastiques aux extrémités assurent une
- Idéale pour les chevaux à la peau sensible, elle est dotée d’une doublure en peau de mouton artificielle offrant un amorti exceptionnel
- Pratique, cette doublure est amovible grâce à un système de Velcro, facilitant son entretien
- Son cuir artificiel haut de gamme résiste à l’eau, à la sueur et à la saleté, garantissant une excellente durabilité

### 10. Veste Samshield Victorine Crystal Fabric

Titre proposé : Veste de Concours Samshield Victorine Crystal Fabric Swarovski Noir

Constat : Longue phrase finale coupée ; intérêt des faits inégal.

- Contrôle l'humidité, assurant un confort sec et optimal
- Conception robuste, très résistante à l'usure
- La veste de concours Victorine Crystal Fabric assure confort et technicité à chaque cavalier
- Élégance assurée avec sa jolie coupe cintrée
- Cette veste possède des matériaux techniques avancés comme le système de contrôle de l'humidité, la protection anti-UV et la matière anti-plis très


## Correctif préparé et comparaison réelle

Modifications locales, non déployées en production :

- Suppression du complément automatique de descriptions après une réponse IA valide.
- Rejet des points trop longs au lieu de leur troncature ; plafond GMC de 12 mots et 150 caractères. Secours limité aux faits structurés ou phrases courtes complètes, sans texte d’interface. Les nombres décimaux ne sont plus découpés.
- Contexte descriptif porté de 400 à 2400 caractères ; consignes contre le remplissage et les qualifications renforcées.
- Titres : consignes de conservation des collections et variantes ; contrôle déterministe des références contenant des chiffres (FW25, 2.0, 52, X-200). Si elles disparaissent, conservation du titre source et motif de rejet, y compris après troncature. Les noms de modèles sans chiffre restent protégés par la consigne, pas par ce contrôle déterministe. Un titre source déjà trop long reste inchangé si le garde-fou rejette la proposition ; il n’est pas déclaré conforme à la limite plateforme.
- Versions de cache modifiées pour éviter de réutiliser les anciennes générations.

Exécution comparative `feedplug-editorial-comparison-v3-s8mgl` réussie, dix titres et dix listes générés par Gemini sur les mêmes données en mémoire, sans accès DB ni modification du catalogue. Code candidat injecté uniquement dans le conteneur de recette, pas dans le service de production.

La comparaison a révélé un faux positif supplémentaire : l’article français « l’ » était reconnu comme une unité litre. Le filtre final exclut les unités isolées sans nombre. Cette dernière modification a été vérifiée localement sur les réponses du job, sans nouvelles générations payantes. Les sorties ci-dessous sont donc les réponses réelles après ce dernier filtrage local, pas un second appel fournisseur.

Résultat sur cet échantillon : 21 points forts, de 1 à 3 par produit, aucun produit vide, aucune phrase tronquée, aucun texte « Configurer mon produit ». Les références FW25, 2.0 et 52 sont conservées. Les 21 points respectent le plafond de 12 mots. Le filtrage réduit aussi certains faits potentiellement utiles : c’est une limite du filtre lexical, pas une compréhension exhaustive du produit. Les allégations présentes dans les sources ne sont pas vérifiées indépendamment. Certains titres restent longs.

Validation : suite serveur 592 tests métier + inventaire des routes + smoke passés avant le dernier ajustement de filtre ; neuf tests ciblés passés après cet ajustement, dont le nouveau cas de l’article français. Aucune nouvelle mise en production pendant ce correctif.

### Résultats finaux de la comparaison

**Produit 1 — Bandes De Repos Arjuna 3m Unies Fuschia, Fil acrylique**

- Fabriquées en fil acrylique de fabrication française
- Fixation sécurisée par scratch auto-agrippant de 50mm

**Produit 2 — Bridon Canter Mylord Marron/vert en cuir doublé, joncs à paillettes**

- Cuir doublé assurant durabilité et confort
- Muserolle avec passant amovible pour personnalisation
- Boucles en acier inoxydable lyre pour robustesse et style

**Produit 3 — Cartouche Seaver Pour Airbag Compatible Safe Fit et Cavalleria Toscana**

- Compatible Airbags Seaver Safe Fit et Cavalleria Toscana
- Certifiée UE2016/425 et NF S72-800-2021

**Produit 4 — Casque Samshield 2.0 Miss Shield Premium Modèle 52 Noir Crystal Fabric Alcantara**

- Coque externe en polycarbonate pour une protection intégrale

**Produit 5 — Doudoune GEM Equitation Royale Chaude Déperlante Noir**

- Matière déperlante protégeant des intempéries hivernales
- Capuche moderne pour un style actuel et protection accrue
- Poches doublées polaire et poche intérieure pour téléphone

**Produit 6 — Gilet Airbag Freejump X'Air Safe NF S 72 800**

- Vitesse de gonflement ultra-rapide de 89 ms (taille M)

**Produit 7 — Mini-Chaps Ego7 Lyra Marron en Cuir de Vachette Pleine Fleur avec Élastique Arrière**

- Conçues en cuir de vachette pleine fleur
- Élastique arrière offrant confort et meilleure adaptation mollet
- Coutures doubles et fermeture éclair renforcée

**Produit 8 — Pantalon Samshield Adèle FW25 Feather avec Cristaux Swarovski et Grips aux Genoux**

- Tissu extensible, respirant et résistant pour une utilisation intense
- Orné de cristaux Swarovski sur cuisse, poches et passants
- Grips aux genoux pour une adhérence renforcée et stable

**Produit 9 — Sangle Bavette Kentucky Anatomique Avec Mouton Cuir Artificiel Résistante à l'Eau Brun**

- Élastiques aux extrémités pour une répartition uniforme de la pression
- Doublure amovible par Velcro pour un entretien simplifié

**Produit 10 — Veste de concours Samshield Victorine Crystal Fabric Cristaux Swarovski Respirante Noir**

- Conception très respirante offrant une grande liberté de mouvement

