# Diagnostic des incidents du 12 octobre — vérifié le 21 octobre

## 11:44:35 Paris : connexion Shopify (HTTP 503)

Requête à 09:44:35 UTC, trace 120956376dd93f85fedb6cf02b2e590b. Les variables SHOPIFY_CONNECTOR_API_KEY, SHOPIFY_CONNECTOR_API_SECRET et SHOPIFY_CONNECTOR_CALLBACK_URL sont absentes sur la révision du jour (visual-2f81939) et sur le service actuel. Le code renvoie explicitement 503 quand SHOPIFY_APPS.connector n'est pas configuré. Pas de preuve d'une panne Shopify ni d'un mauvais mot de passe du client.

Action : configurer l'application Shopify dédiée au connecteur et ses paramètres OAuth, puis tester une vraie autorisation de boutique. Ne pas réutiliser les identifiants de l'autre application Shopify sans validation de son rôle. Aucun secret/permission modifié pendant cette enquête. L'incident reste ouvert.

## 11:55:13 Paris : import CSV (HTTP 500)

Requête upload-csv à 09:55:12.885583 UTC, trace ff898b6b2ee027f57dafddd6ca7edd92. Log à 09:55:13 : `Invalid Closing Quote: found non trimable byte after quote at line 24`.

L'analyseur rejette la syntaxe des guillemets du fichier. Sans le fichier original, on ne peut pas désigner le champ concerné ni corriger son contenu avec certitude. Correction locale : les CsvError renvoient 400 avec ligne et conseil de réexport/correction, sans recopier le contenu du fichier. Les autres erreurs restent 500 avec un message public neutre. Trois tests de régression réussis. Le fichier nécessite toujours une correction ou un nouvel export côté source.

Aucun incident n'a été marqué résolu. Correction de message préparée, pas encore déployée pendant cette enquête.
