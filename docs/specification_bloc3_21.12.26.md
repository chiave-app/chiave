# Chiave · Spécification du bloc 3 : étude d'une extension de navigateur

Date : 21.12.26. Nature : **étude**, pas encore une décision de construire. Livrable attendu du bloc 3 : un prototype limité à l'ordinateur et une recommandation « on y va / on n'y va pas ».

## 1. Le besoin

Sur ordinateur, éviter les allers-retours entre l'onglet Chiave et le site : proposer l'identifiant du site ouvert et le remplir sur demande.
Hors du champ : iPhone (Safari iOS n'accepte les extensions que via une app native de l'App Store ; une PWA ne peut pas fournir le remplissage automatique du système). Pour l'iPhone, la copie en un geste du bloc 1 reste la solution.

## 2. Options

| Option | Principe | Pour | Contre |
| --- | --- | --- | --- |
| A. Extension autonome | L'extension contient son propre code de déchiffrement, se connecte à Supabase, garde la clé en mémoire de son service worker. | Fonctionne seule. | Deuxième surface d'attaque à maintenir ; deux codes crypto à garder identiques ; publication sur le Chrome Web Store (compte développeur, frais d'inscription unique). |
| B. Extension « passerelle » | L'extension ne déchiffre rien : elle demande à l'onglet Chiave ouvert (via `externally_connectable`) l'élément correspondant au domaine. | Un seul code crypto ; l'extension ne voit qu'un identifiant à la fois. | Il faut que Chiave soit ouvert et déverrouillé dans un onglet. |
| C. Pas d'extension | Bouton « Copier » + raccourci clavier dans l'app (`Ctrl+K` recherche, `Entrée` copie). | Aucun risque nouveau. | Moins fluide. |

**Recommandation provisoire :** prototyper B. Si l'usage réel montre que l'onglet fermé gêne trop, réévaluer A.

## 3. Exigences de sécurité (option B)

1. **Correspondance stricte des domaines** : l'URL enregistrée et l'onglet doivent avoir le même domaine enregistrable (liste publique des suffixes, *Public Suffix List*) ; jamais de remplissage sur un sous-domaine inattendu, jamais en `http://` si l'URL enregistrée est en `https://`.
2. **Remplissage seulement sur geste** (clic sur l'icône ou raccourci), jamais automatique au chargement : protège contre les formulaires invisibles qui aspirent les identifiants.
3. **Pas dans les cadres** (`iframe`) d'un autre domaine que la page principale.
4. **Permissions minimales** : `activeTab` et `scripting` au lieu de l'accès à tous les sites ; `externally_connectable` limité à `https://<organisation>.github.io/chiave/*` (origine réservée à Chiave).
5. **Message minimal** : la page Chiave renvoie uniquement identifiant et mot de passe de l'élément choisi, après confirmation dans l'onglet Chiave si plusieurs correspondances.
6. **Côté Chiave** : vérification de l'identifiant de l'extension (`sender.id`) avant toute réponse ; option désactivée par défaut dans Réglages.
7. Mêmes règles que le bloc 1 : CSP stricte, dépendances épinglées, relecture sécurité indépendante.

## 4. Prototype

- Manifest V3, Chrome et Edge sur PC ; Firefox en second temps.
- Écran : liste des éléments du domaine courant, bouton « Remplir », bouton « Copier ».
- Installation manuelle (mode développeur) pour la phase de test ; publication sur le store seulement après décision de Franck.

## 5. Critères de décision

| Critère | Seuil pour continuer |
| --- | --- |
| Gain de temps mesuré sur 10 connexions | Au moins 50 % plus rapide que la copie. |
| Faux positifs de correspondance | Zéro sur les comptes de test. |
| Relecture sécurité | Aucun point bloquant. |
| Maintenance | Pas plus d'une mise à jour imposée par trimestre par les navigateurs. |

## 6. Tests d'acceptation du prototype

1. Remplissage correct sur 3 sites de test (formulaire simple, formulaire en deux étapes, formulaire dans un cadre du même domaine).
2. Refus sur un domaine voisin (`exemple.com` vs `exemple.com.attaquant.test`) et en `http://`.
3. Aucune réponse quand Chiave est verrouillé ; message clair.
4. Aucune donnée persistée par l'extension (stockage vide après fermeture).
