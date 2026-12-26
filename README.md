# Chiave

Coffre-fort personnel pour mots de passe, sur iPhone et sur ordinateur (application web installable, ou PWA).
Tout est chiffré sur l'appareil avant d'être envoyé : le serveur ne reçoit que des données illisibles.

- **Simple :** copier un identifiant prend moins de 5 secondes au téléphone.
- **Robuste :** fonctionne hors ligne, sauvegarde automatique chaque nuit, kit de secours imprimable.
- **Sobre :** aucun script tiers, aucune statistique de visite, très peu de dépendances.

Sécurité expliquée simplement : [SECURITE.md](SECURITE.md). Notions apprises en construisant l'app : [LECONS.md](LECONS.md).

## Sommaire

1. [Ce que fait la version 1](#ce-que-fait-la-version-1)
2. [Architecture](#architecture)
3. [Développer et tester](#développer-et-tester)
4. [Mise en service (actions manuelles)](#mise-en-service-actions-manuelles)
5. [Sauvegarde et restauration](#sauvegarde-et-restauration)
6. [Mettre à jour l'app sur les appareils](#mettre-à-jour-lapp-sur-les-appareils)
7. [Feuille de route](#feuille-de-route)

## Ce que fait la version 1

| Écran | Contenu |
| --- | --- |
| Création du coffre | Mot de passe maître avec jauge de robustesse (zxcvbn-ts, dictionnaire français), seuil élevé, suggestion de phrase de 6 mots, kit de secours obligatoire. |
| Déverrouillage | Mot de passe maître, délai croissant après 3 erreurs, verrouillage après 5 min d'inactivité et dès le passage en arrière-plan, bouton « Verrouiller » toujours visible. |
| Liste | Recherche instantanée, favoris en tête, filtres par type, dossier, étiquette, archives et corbeille ; copie de l'identifiant ou du mot de passe en un geste. |
| Fiche | Mot de passe masqué, historique des 10 dernières versions, alertes (faible, réutilisé, plus d'un an). Saisie rapide : 4 champs visibles, le reste replié. |
| Générateur | 12 à 64 caractères (20 par défaut), types de caractères, sans caractères ambigus ; phrase de passe en français (6 mots par défaut). |
| Kit de secours | Clé de 52 caractères + contrôle, affichée une seule fois, imprimable en PDF ; un nouveau kit annule l'ancien. |
| Santé | Mots de passe faibles, réutilisés, anciens ; fuites connues (Have I Been Pwned) seulement sur clic, sans jamais envoyer le mot de passe. |
| Import | CSV de Chrome / Gestionnaire de mots de passe Google, CSV iCloud, JSON Bitwarden non chiffré, CSV quelconque avec correspondance des colonnes. |
| Export | Export chiffré (mot de passe d'export) ; export CSV en clair sous double confirmation et mot de passe maître. |
| Réglages | Délais de verrouillage et de presse-papiers, thème, changement du mot de passe maître, nouveau kit, renforcement du calcul de clé, corbeille. |
| Mode démo | 30 éléments fictifs, mot de passe affiché, coffre séparé qui reste sur l'appareil. |

Hors version 1 : partage, remplissage automatique, extension de navigateur, codes de double authentification (TOTP, laissés à une app séparée), accès par une IA.

## Architecture

```
Navigateur (iPhone, ordinateur)                         Supabase (Paris, eu-west-3)
┌──────────────────────────────────────────┐           ┌──────────────────────────────┐
│ Interface (TypeScript, sans framework)   │           │ Auth : e-mail + mot de passe │
│ Clé du coffre en mémoire seulement       │  HTTPS    │        + MFA TOTP obligatoire│
│ Chiffrement AES-256-GCM, Argon2id        │ ───────▶  │ Tables coffre, elements,     │
│ Copie locale chiffrée (IndexedDB)        │  chiffré  │ historique : que du chiffré, │
│ Service worker : marche hors ligne       │           │ RLS propriétaire + MFA       │
└──────────────────────────────────────────┘           └──────────────────────────────┘
        ▲ servi par GitHub Pages (fichiers statiques)            │ chaque nuit
                                                                 ▼
                                                   Dépôt GitHub privé de sauvegarde
```

| Dossier | Rôle |
| --- | --- |
| `src/crypto/` | Dérivation de clé, chiffrement, enveloppes, kit de secours. |
| `src/donnees/` | Copie locale (IndexedDB), accès Supabase, synchronisation et conflits. |
| `src/coffre.ts` | Session du coffre : création, ouverture, enregistrement, corbeille. |
| `src/outils/` | Générateur, robustesse, import, export, santé, démo, verrouillage, presse-papiers. |
| `src/ui/` | Écrans et composants (aucun `innerHTML`). |
| `supabase/` | Schéma SQL (`migrations/001_chiave.sql`) et tests d'isolation. |
| `sauvegarde/` | Scripts et workflow de sauvegarde quotidienne, restauration. |
| `tests/` | Tests unitaires (Vitest) et tests de recette dans un navigateur (Playwright). |
| `docs/` | Revue de sécurité, spécifications des blocs 2 et 3. |

Dépendances d'exécution, toutes en version exacte (fichier `package-lock.json`) : `hash-wasm` (Argon2id), `@zxcvbn-ts/*` (robustesse), `@supabase/supabase-js` (serveur).

## Développer et tester

Node 22 ou plus récent.

```bash
npm ci
```

```bash
npm run dev
```

L'app s'ouvre sur `http://localhost:5173/chiave/`. Sans fichier `.env.local`, seul le mode démo est disponible.

| Commande | Ce qu'elle vérifie |
| --- | --- |
| `npm test` | Tests unitaires : chiffrement, kit, synchronisation à deux appareils, conflits, hors ligne, import, export, santé, fiches liées, scénarios d'attaque du serveur (48 tests). |
| `npm run e2e` | Recette dans Chromium sur la version construite : parcours complet du mode démo, téléphone et ordinateur, clair et sombre, hors ligne, CSP et Trusted Types, rotation, cache piégé, raccourcis de champs et fiches liées, console sans erreur (23 tests). Nécessite Playwright. |
| `bash supabase/tests/tester_rls.sh` | Isolation entre deux comptes, MFA exigée, suppression impossible, sur un Postgres jetable. |
| `npm run test:reel` | Recette sur le vrai projet Supabase avec deux comptes de test fictifs (`chiave-test-a@example.com`, `chiave-test-b@example.com`) : rien de lisible sur le serveur, second appareil, isolation RLS, MFA exigée, retour en arrière refusé. Variables : `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `CHIAVE_TEST_A_EMAIL`, `CHIAVE_TEST_A_MDP`, `CHIAVE_TEST_B_EMAIL`, `CHIAVE_TEST_B_MDP` ; derrière un proxy, ajouter `NODE_USE_ENV_PROXY=1`. La MFA des comptes de test est enrôlée puis retirée par le test. Supprimer les deux comptes dans Supabase efface aussi leurs données. |
| `bash supabase/tests/tester_sauvegarde.sh` | Sauvegarde puis restauration identique dans une autre base, sous un autre compte. |

Règle des tests : uniquement des valeurs fictives, préfixées `TEST` quand elles sont créées à la main.

## Mise en service (actions manuelles)

Ces étapes sont à faire par Franck : elles demandent ses identifiants. Aucune ne demande de donner un mot de passe ou une clé secrète à Claude.

### 0. Organisation GitHub réservée à Chiave

Le navigateur cloisonne les données par « origine » (le nom de domaine). Tous les sites Pages d'un même compte, `franckscom.github.io/…`, partagent la même. Chiave est donc publié depuis une organisation qui ne publie rien d'autre : son adresse `https://chiave-app.github.io/chiave/` lui est réservée (constat I1 de la revue de sécurité).

1. github.com, avatar > **Your organizations** > **New organization** > offre **Free**. Nom : `chiave-app` (ou un autre s'il est pris), adresse de contact : la vôtre, « My personal account ».
2. Dans l'organisation : **Settings > Authentication security** > cocher **Require two-factor authentication for everyone**.
3. Dans le dépôt `franckscom/chiave` : **Settings > General > Danger Zone > Transfer** > nouveau propriétaire : l'organisation, confirmer avec le nom `franckscom/chiave`. GitHub redirige l'ancienne adresse du dépôt.
4. Dans le dépôt transféré : **Settings > General > Danger Zone > Change repository visibility > Public**. Une organisation gratuite ne publie sur Pages que des dépôts publics. Le code peut être public : il ne contient aucune donnée ni clé secrète, et la sécurité ne repose pas sur son secret (voir SECURITE.md).
5. **Règle à garder :** aucun autre dépôt de l'organisation n'active GitHub Pages. Un deuxième site partagerait de nouveau l'origine de Chiave.

### 1. Projet Supabase

1. Sur supabase.com, dans l'organisation Franckscom : **New project**, nom `chiave`, région **Europe West (Paris) eu-west-3**, mot de passe de base de données généré et rangé hors de Chiave pendant la phase de test.
2. **SQL Editor > New query** : coller tout le contenu de `supabase/migrations/001_chiave.sql`, puis **Run**.
3. **Authentication > Sign In / Providers > Email** : laisser l'e-mail activé ; désactiver **Allow new users to sign up** (personne d'autre ne peut créer de compte).
4. **Authentication > Users > Add user > Create new user** : votre adresse et un mot de passe de connexion (différent du futur mot de passe maître), cocher **Auto Confirm User**.
5. **Authentication > Multi-Factor** : vérifier que **TOTP** est activé.
6. **Authentication > Rate Limits** : garder les limites par défaut, sans les augmenter (elles freinent les essais de connexion et de code MFA).
7. **Project Settings > API** : copier l'**URL du projet** et la clé **anon public**. Ce sont des valeurs publiques. Ne jamais copier la clé `service_role`, ni la coller nulle part.

### 2. Valeurs publiques dans GitHub

Dans le dépôt `chiave-app/chiave` : **Settings > Secrets and variables > Actions > Variables > New repository variable**, deux fois :

| Nom | Valeur |
| --- | --- |
| `VITE_SUPABASE_URL` | l'URL du projet (`https://….supabase.co`) |
| `VITE_SUPABASE_ANON_KEY` | la clé anon public |

### 3. Déploiement sur GitHub Pages (après validation)

1. **Settings > Pages > Build and deployment > Source : GitHub Actions**.
2. Fusionner la pull request dans `main` : le workflow « Déploiement » construit et publie l'app sur `https://chiave-app.github.io/chiave/`.
3. Protection de `main` conseillée : **Settings > Rules > Rulesets > New branch ruleset**, cible `main`, cocher **Require a pull request before merging** et **Require status checks to pass** (choisir « tests »), **Block force pushes**.

### 4. Installer l'app

- **iPhone (Safari) :** ouvrir l'adresse, bouton Partager, **Sur l'écran d'accueil**.
- **Ordinateur (Chrome ou Edge) :** ouvrir l'adresse, icône d'installation dans la barre d'adresse.

### 5. Premier coffre

1. Se connecter (e-mail et mot de passe de connexion), puis enregistrer la MFA : scanner le QR code avec l'app d'authentification et saisir le code.
2. Choisir le mot de passe maître (une phrase de 6 mots convient), l'écrire sur papier.
3. Imprimer le kit de secours, le ranger loin de l'ordinateur.
4. Importer les mots de passe (Réglages > Importer), puis **supprimer le fichier CSV** et vider la corbeille de l'ordinateur.

## Sauvegarde et restauration

Chaque nuit, un workflow copie les trois tables (chiffrées) dans un **dépôt GitHub privé séparé**. Le fichier est illisible sans le mot de passe maître ou le kit de secours.

### Mettre en place (une fois)

1. Créer dans l'organisation un dépôt **privé** `chiave-sauvegardes` (sans README, sans Pages).
2. Y ajouter le fichier `.github/workflows/sauvegarde.yml` avec le contenu de `sauvegarde/workflow_sauvegarde.yml`.
3. Dans Supabase : bouton **Connect** en haut du projet, onglet **Connection string**, méthode **Session pooler** (compatible avec GitHub). Copier la chaîne et y remplacer `[YOUR-PASSWORD]` par le mot de passe de la base.
4. Dans le dépôt privé : **Settings > Secrets and variables > Actions > New repository secret**, nom `CHIAVE_DB_URL`, valeur : la chaîne de l'étape 3.
5. Onglet **Actions > Sauvegarde Chiave > Run workflow** pour un premier essai : un fichier `sauvegardes/chiave_JJ.MM.AA.sql.gz` doit apparaître.

Si le workflow échoue avec « server version mismatch », ajouter dans le dépôt privé une variable `PG_VERSION` égale à la version de Postgres du projet (Project Settings > Infrastructure).

### Restaurer

Cas d'usage : projet Supabase perdu ou corrompu. Il faut Postgres client (`psql`) sur l'ordinateur.

1. Créer un nouveau projet Supabase et refaire les étapes 1.2 à 1.7 de la mise en service.
2. Dans **Authentication > Users**, copier l'identifiant (UUID) du compte.
3. Télécharger depuis le dépôt privé le fichier de sauvegarde voulu.
4. Lancer, avec la chaîne de connexion du nouveau projet :

```bash
CHIAVE_DB_URL='postgresql://…' bash sauvegarde/restaurer.sh chiave_JJ.MM.AA.sql.gz UUID-DU-COMPTE
```

5. Mettre à jour les variables `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` dans GitHub, relancer le déploiement, se connecter et déverrouiller avec le mot de passe maître habituel.

Le script refuse d'écraser un coffre qui contient déjà des données. La restauration a été testée de bout en bout sur des bases jetables (`supabase/tests/tester_sauvegarde.sh`) ; la sauvegarde automatique a tourné avec succès sur le vrai projet le 24.12.26.

Seconde protection, indépendante de Supabase : **Réglages > Exporter > export chiffré**, à garder sur une clé USB.

## Mettre à jour l'app sur les appareils

Après chaque déploiement, l'app affiche le bandeau « Une nouvelle version de Chiave est disponible ». Appuyer sur **Mettre à jour**. Sans bandeau : **Réglages > Rechercher une mise à jour**.

## Feuille de route

- **Bloc 1 (cette version) :** coffre complet, hors ligne, import, export, santé, sauvegarde.
- **Bloc 2 :** pièces jointes chiffrées, et peut-être un code rapide par appareil (pas de biométrie, décision du 26.12.26). Voir `docs/specification_bloc2_21.12.26.md`.
- **Bloc 3 :** étude d'une extension de navigateur pour le remplissage. Voir `docs/specification_bloc3_21.12.26.md`.
