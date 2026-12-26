# Chiave · Spécification du bloc 2

Date : 21.12.26. Prérequis : bloc 1 en service depuis au moins quelques semaines sans incident.
Décision déjà prise : les codes de double authentification (TOTP) **ne sont pas** stockés dans Chiave ; ils restent dans une app d'authentification séparée.

## 1. Objectifs

1. **Pièces jointes chiffrées** (scan de carte d'identité, attestation, fichier de clé) liées à un élément.
2. **Code rapide par appareil** (6 à 8 chiffres), sans biométrie (voir section 2).

## 2. Déverrouillage : pas de biométrie

**Décision de Franck (26.12.26) : pas de Face ID, Touch ID ni Windows Hello, ni maintenant ni plus tard.** Le déverrouillage reste fondé sur ce que Franck mémorise.

Alternative **retenue par Franck (26.12.26)** : le code rapide par appareil, décrit ci-dessous.

- **Code rapide par appareil (6 à 8 chiffres)**, en plus du mot de passe maître. Après un déverrouillage complet, l'appareil garde la clé du coffre dans une enveloppe « appareil », chiffrée par une clé non exportable du navigateur (WebCrypto, stockée dans IndexedDB) combinée au code (Argon2id). Rien ne part sur le serveur. Garde-fous : 5 essais puis effacement de l'enveloppe et retour au mot de passe maître ; mot de passe maître redemandé tous les 14 jours (réglable 7 à 30) ; code désactivable et révocable depuis Réglages.
- **Limite à documenter :** le compteur d'essais est appliqué par l'app ; quelqu'un qui dispose du téléphone déverrouillé et de compétences techniques pourrait le contourner et essayer toutes les combinaisons. Le code protège donc moins que le mot de passe maître : adapté aux comptes secondaires de la phase de test.
- **Sans code rapide**, le confort passe par les réglages existants (délai de verrouillage, verrouillage en arrière-plan).

Tests d'acceptation du code rapide : activation après saisie du mot de passe maître ; déverrouillage par code ; 5 erreurs → enveloppe effacée ; rappel du mot de passe maître au bout du délai ; enveloppe absente du serveur et inutilisable sur un autre appareil ; relecture sécurité indépendante.

## 3. Pièces jointes chiffrées

### 3.1 Principe

Chaque fichier est chiffré dans le navigateur avec une **clé de fichier** aléatoire (AES-256-GCM), elle-même enveloppée par la clé du coffre. Le fichier chiffré va dans **Supabase Storage** (bucket privé `pieces`), les métadonnées chiffrées dans une table.

### 3.2 Modèle de données

Table `pieces` : `id`, `user_id`, `element_id`, `id_cle`, `version`, `cle_fichier` + `iv_cle` (enveloppe, AAD `chiave/v2/piece/<id>/<version>`), `meta` + `iv_meta` (nom, type MIME, taille, état corbeille, chiffrés et complétés par paliers), `taille_chiffree` (en clair, pour le quota), dates. Mêmes règles que les éléments depuis la revue de sécurité : clé `(user_id, id)`, version croissante imposée par le serveur, état dans le chiffré, pierre tombale chiffrée. La rotation rechiffre seulement les clés de fichier, pas les fichiers.
Objet Storage : chemin `<user_id>/<id>`, contenu chiffré par morceaux de 1 Mio (IV dérivé du numéro de morceau + AAD avec l'index) pour supporter les gros fichiers sans tout charger en mémoire.

### 3.3 Règles

- Taille maximale : 10 Mio par fichier, 200 Mio au total (offre gratuite de Supabase : 1 Go de stockage).
- Politiques Storage : lecture et écriture seulement dans le dossier `<user_id>/`, avec aal2.
- Aperçu dans l'app pour les images et les PDF, via une URL `blob:` révoquée dès la fermeture ; ajouter `blob:` à `img-src` dans la CSP.
- Corbeille et historique comme pour les éléments ; vidage = suppression de l'objet Storage.
- Sauvegarde : le workflow nocturne copie aussi le bucket (outil `supabase storage` ou API S3 compatible), toujours chiffré.
- Pas de copie hors ligne par défaut (place sur le téléphone) ; option « garder hors ligne » par pièce.

### 3.4 Tests d'acceptation

1. Ajout d'une image fictive de 5 Mio, aperçu, téléchargement identique au bit près.
2. L'objet dans Storage est illisible ; un autre compte ne peut ni le lister ni le lire.
3. Corbeille puis restauration ; vidage supprime l'objet.
4. Fichier modifié côté serveur → refus de déchiffrer.
5. Sauvegarde et restauration incluant les pièces.

## 4. Estimation

| Lot | Charge indicative |
| --- | --- |
| Code rapide par appareil (enveloppe appareil + écrans) | 1 session |
| Pièces jointes (chiffrement par morceaux, Storage, écrans) | 1 à 2 sessions |
| Tests, relecture sécurité, documentation | 1 session |
