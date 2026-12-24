# Chiave · Spécification du bloc 2

Date : 21.12.26. Prérequis : bloc 1 en service depuis au moins quelques semaines sans incident.
Décision déjà prise : les codes de double authentification (TOTP) **ne sont pas** stockés dans Chiave ; ils restent dans une app d'authentification séparée.

## 1. Objectifs

1. **Déverrouillage biométrique** (Face ID, Touch ID, empreinte Windows Hello) sans affaiblir le modèle zero-knowledge.
2. **Pièces jointes chiffrées** (scan de carte d'identité, attestation, fichier de clé) liées à un élément.

## 2. Déverrouillage biométrique (WebAuthn PRF)

### 2.1 Principe

L'extension **PRF** de WebAuthn permet à une clé d'accès (passkey) de produire un secret de 32 octets, stable pour un sel donné, sans que ce secret quitte l'appareil d'authentification autrement qu'après une vérification biométrique. Ce secret sert de clé pour une **troisième enveloppe** de la clé du coffre, à côté des enveloppes « maître » et « secours ».

```
Face ID ─▶ passkey (PRF, sel fixe) ─▶ 32 octets ─HKDF─▶ KEK biométrique ─▶ ouvre l'enveloppe « appareil »
                                                                          ─▶ clé du coffre
```

### 2.2 Compatibilité (à revérifier au moment du développement)

| Plateforme | PRF | Remarque |
| --- | --- | --- |
| iPhone, Safari, iOS 18 et plus | Oui avec les passkeys iCloud | À tester sur l'appareil de Franck ; en PWA installée et dans Safari. |
| Chrome / Edge, Windows Hello | Oui (versions récentes) | Selon le matériel. |
| Navigateur sans PRF | Non | Le bouton biométrique n'apparaît pas ; le mot de passe maître reste disponible. |

Ces informations évoluent vite : le développement commence par un écran de diagnostic qui teste la prise en charge réelle sur chaque appareil, plutôt que de se fier à un tableau.

### 2.3 Modèle de données

Nouvelle table `appareils` (une ligne par appareil enrôlé) :

| Colonne | Type | En clair ? | Rôle |
| --- | --- | --- | --- |
| `id` | uuid | oui | Identifiant de l'enrôlement. |
| `user_id` | uuid | oui | Propriétaire (RLS). |
| `credential_id` | text | oui | Identifiant de la passkey (public par nature). |
| `sel_prf` | text | oui | Sel de 32 octets passé à PRF. |
| `cle_app` / `iv_app` | text | non (chiffré) | Enveloppe de la clé du coffre, AAD `chiave/v2/enveloppe/appareil/<id>/<id_cle>`. |
| `id_cle` | uuid | oui | Clé du coffre enveloppée ; une rotation rend l'enveloppe caduque (réenrôlement au déverrouillage suivant). |
| `nom` | text | non (chiffré par la clé du coffre) | « iPhone de Franck ». |
| `cree_le`, `dernier_usage` | timestamptz | oui | Gestion et révocation. |

RLS identique aux autres tables (propriétaire + aal2). Suppression autorisée (c'est une révocation, pas une donnée).

### 2.4 Parcours

1. **Activer** (Réglages > Face ID) : coffre déverrouillé, saisie du mot de passe maître pour confirmer, création de la passkey avec PRF, écriture de l'enveloppe « appareil ».
2. **Déverrouiller** : bouton « Déverrouiller avec Face ID » au-dessus du champ mot de passe ; en cas d'échec, retour au mot de passe maître.
3. **Garde-fous :**
   - le mot de passe maître est redemandé tous les 14 jours (réglable 7 à 30), pour ne pas l'oublier ;
   - après un changement du mot de passe maître ou un nouveau kit, les enveloppes « appareil » restent valides (même clé du coffre) ; un bouton « Révoquer tous les appareils » les supprime ;
   - la liste des appareils enrôlés est visible et chaque appareil révocable.
4. **Hors ligne** : l'enveloppe est aussi copiée dans IndexedDB ; PRF fonctionne sans réseau.

### 2.5 Risques

| Risque | Parade |
| --- | --- |
| Personne connaissant le code de l'iPhone et pouvant enrôler son visage | Limite assumée : la biométrie protège autant que le téléphone. Option « mot de passe maître seulement » pour les éléments marqués sensibles (à décider). |
| Passkey synchronisée sur un autre appareil iCloud | La KEK reste liée à la passkey ; l'autre appareil doit aussi passer le verrou 1 (compte + MFA). Documenter dans SECURITE.md. |
| Implémentations PRF inégales | Écran de diagnostic, aucune dépendance à PRF pour ouvrir le coffre. |

### 2.6 Tests d'acceptation

1. Enrôlement, verrouillage, déverrouillage biométrique sur iPhone et sur PC.
2. Refus biométrique → retour au mot de passe maître, aucune fuite.
3. Révocation d'un appareil : son enveloppe disparaît du serveur et de la copie locale.
4. Rappel du mot de passe maître au bout du délai.
5. Navigateur sans PRF : aucun bouton, aucune erreur dans la console.
6. Relecture sécurité indépendante du code ajouté.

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
| Diagnostic PRF + enveloppe appareil + écrans | 1 session |
| Pièces jointes (chiffrement par morceaux, Storage, écrans) | 1 à 2 sessions |
| Tests, relecture sécurité, documentation | 1 session |
