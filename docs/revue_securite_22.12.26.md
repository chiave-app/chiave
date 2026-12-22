# Revue de sécurité de Chiave, bloc 1

Revue faite le 22.12.26 par un sous-agent indépendant, qui n'avait pas vu le code s'écrire (section 10 du prompt de lancement). Il a lu tout le code, lancé les tests, et n'a rien modifié. Son rapport est reproduit en entier plus bas. Les corrections ont été faites ensuite, dans la même session.

**Verdict de la revue :** aucune faille bloquante dans le code. Sept points importants, dix mineurs, douze remarques. Le seul point potentiellement bloquant, I1, dépend de l'hébergement (voir « Décision à prendre »).

## Corrections

| Constat | Correction | État |
|---|---|---|
| **I1** Origine github.io partagée | Le service worker connaît l'empreinte SHA-256 de chaque fichier de la version (calculée au build). Il refuse d'installer une version dont un fichier ne correspond pas, et refuse de servir un fichier modifié dans le cache : il le retélécharge et le vérifie, ou renvoie une erreur hors ligne. Testé dans la recette (cache piégé en ligne et hors ligne). Le vol du jeton Supabase et l'accès au DOM par une autre page de la même origine restent possibles : seule une origine dédiée les supprime. | Atténué, **décision à prendre** |
| **I2** Enveloppe remplacée sur la foi de `modifie_le` | L'enveloppe porte un compteur et un identifiant de clé. Le vérificateur chiffré est un manifeste qui authentifie le compteur, l'identifiant, les sels, les paramètres et les deux enveloppes : toute modification est détectée (`CoffreAltere`). Chaque appareil retient le plus grand compteur vu (anti-rejeu) et la dernière enveloppe valide. Une ligne invalide est remplacée par la dernière valide ; une ancienne enveloppe valide fait l'objet d'une question claire à l'utilisateur. Côté serveur : mise à jour conditionnelle sur le compteur et déclencheur qui refuse un compteur décroissant. Deux appareils qui changent l'enveloppe en même temps : le premier gagne, l'autre est averti. | Corrigé |
| **I3** Pas de rotation de clé | « Renouveler la clé du coffre » dans Réglages : nouvelle clé, tous les éléments chiffrés de nouveau, historique effacé, nouveau kit, ancien kit inutilisable. Les autres appareils se verrouillent et migrent leurs éléments en attente au déverrouillage suivant. | Corrigé |
| **I4** Retour en arrière d'un élément, état non authentifié | La version fait partie des données authentifiées du chiffré (`chiave/v2/element/<id>/<type>/<version>`) : une ancienne version ne peut pas être présentée comme récente. Une version reçue n'est acceptée que si elle est plus grande que la version locale. Archivage, corbeille et suppression sont dans le contenu chiffré ; une pierre tombale est un chiffré authentifié, vérifiée avant d'effacer quoi que ce soit (mise de côté si le coffre est verrouillé). Le serveur refuse aussi une version décroissante. | Corrigé |
| **I5** Export chiffré sans mot de passe maître | Mot de passe maître demandé avant l'export chiffré et avant la restauration d'un export. | Corrigé |
| **I6** Écran du kit sans verrouillage | Verrouillage automatique actif dès l'affichage du kit. Un kit non confirmé est signalé au déverrouillage suivant. | Corrigé |
| **I7** Clé primaire globale, une erreur bloque tout | Clé primaire `(user_id, id)`. Chaque élément est envoyé et reçu isolément : une erreur est comptée sans arrêter les autres. | Corrigé |
| **M1** Verrouillage pendant un déchiffrement | Compteur de génération : un déchiffrement commencé avant le verrouillage n'écrit rien après. | Corrigé |
| **M2** DELETE et TRUNCATE pour `authenticated` | `revoke all` avant les droits accordés ; le test RLS vérifie l'absence de DELETE et TRUNCATE. | Corrigé |
| **M3** Restaurer un élément purgé le supprime de nouveau | Restauration sous un nouvel identifiant quand l'élément n'existe plus ; contenu identique ignoré. | Corrigé |
| **M4** Pagination par décalage, `now()` | Curseur `(maj_serveur, id)`, marge de recouvrement de 5 minutes, `clock_timestamp()`. | Corrigé |
| **M5** Paramètres maximums imposables | Plafond 512 Mio, 10 itérations, parallélisme 4 ; les paramètres sont authentifiés par le manifeste (I2). | Corrigé |
| **M6** Mot de passe d'export sans jauge | Jauge de robustesse, export refusé sous le seuil « fort ». | Corrigé |
| **M7** Robustesse de l'import | Messages génériques (aucun extrait du fichier), `depuisBitwarden` protégé, contenu importé ou restauré validé et normalisé. | Corrigé |
| **M8** Presse-papiers | Délai plafonné à 120 s, y compris via localStorage. Vérifier que le presse-papiers contient encore notre copie demanderait l'autorisation de lecture du presse-papiers : écarté, limite écrite dans SECURITE.md. | Partiellement corrigé |
| **M9** Favori qui crée une version | Basculer un favori ne crée plus de version d'historique. | Corrigé |
| **M10** Longueur des chiffrés | Contenu complété par paliers de 256 octets avant chiffrement. | Corrigé |
| Remarque : usages de la KEK | Clé maître limitée à `wrapKey`/`unwrapKey` ; clé d'export dérivée par une fonction distincte. | Corrigé |
| Remarque : recherche gardée après verrouillage | Filtres remis à zéro au verrouillage. | Corrigé |
| Remarque : octets du kit non effacés en cas d'échec | Effacés dans tous les cas (`finally`). | Corrigé |
| Remarque : `signOut` local | Vérifié dans le code de supabase-js : `scope: 'local'` révoque bien le jeton de rafraîchissement de cet appareil sur le serveur. | Sans objet |
| Remarque : Trusted Types | `require-trusted-types-for 'script'` ajouté à la CSP, avec une seule politique autorisée (`chiave`) qui ne laisse passer que l'adresse du service worker. | Corrigé |
| Remarque : LECONS.md et SECURITE.md absents | Écrits et mis à jour avec ce modèle. | Corrigé |
| Remarque : réglages Supabase (inscriptions, débit MFA) | Ajoutés aux actions manuelles du README. | Action manuelle |
| Remarque : horloge du client pour les conflits | Conservé (règle « le plus récent gagne » du cahier des charges) ; la version perdante va toujours dans l'historique. | Limite connue |
| Remarques : CSV non échappé, `restaurer.sh`, entropie du générateur | Choix documentés, sans changement. | Limite connue |

## Vérifications après corrections

- Tests unitaires : 47 sur 47, dont les scénarios d'attaque (enveloppe rejouée, compteur abaissé, élément ramené en arrière, suppression et corbeille imposées par le serveur, rotation propagée, erreur isolée).
- Recette dans un navigateur : 22 sur 22, dont la rotation et le cache piégé.
- Test RLS sur une base qui imite Supabase : tous les contrôles passent (rejeu de version et de compteur refusés, mise à jour conditionnelle, pas de DELETE ni TRUNCATE).
- Sauvegarde puis restauration : données identiques.
- `npm audit --omit=dev` : 0 vulnérabilité.

## Décision à prendre : I1

Sur `franckscom.github.io/chiave/`, Chiave partage son origine avec tous les autres sites Pages du compte. Les empreintes du service worker empêchent qu'un fichier modifié soit exécuté, mais une faille dans un autre site du compte pourrait encore lire le jeton de session Supabase ou piloter une fenêtre de Chiave. Le contenu du coffre reste chiffré et le mot de passe maître n'est jamais stocké, mais un script piloté peut lire ce qui est affiché quand le coffre est ouvert.

La correction complète est une origine dédiée : un sous-domaine personnel (par exemple `chiave.<ton-domaine>`) pointé vers GitHub Pages, réservé à Chiave.


---

## Rapport original de la revue (texte intégral)

Je n'ai modifié aucun fichier. Tout a été lu directement dans le code. J'ai lancé deux suites de tests :
- `npx vitest run` : 36 tests sur 36 passent.
- `bash supabase/tests/tester_rls.sh` : « tous les contrôles sont passés ».

`npm audit --omit=dev` ne signale aucune vulnérabilité.

**Le dépôt a changé pendant ma revue.** Plusieurs fichiers ont été ajoutés ou modifiés par quelqu'un d'autre et ne sont pas commités :
- `sauvegarde/` (nouveau) ;
- `supabase/tests/imitation_supabase.sql` (nouveau) ;
- `supabase/tests/tester_sauvegarde.sh` (nouveau) ;
- `supabase/tests/rls_test.sql` (modifié).

Je les ai relus dans leur état actuel.

---

### 1) Synthèse

**Verdict : aucune faille bloquante dans le code cryptographique ni dans l'interface.**

Ce qui est solide :
- Argon2id est appliqué avec un minimum contrôlé, et les paramètres affaiblis sont refusés.
- AES-GCM utilise un IV aléatoire de 12 octets à chaque chiffrement. Les données additionnelles (AAD) contiennent l'identifiant et le type de l'élément, ce qui empêche d'échanger des chiffrés entre éléments ou entre types.
- Les deux enveloppes (maître et secours) sont séparées par leur AAD.
- Je n'ai trouvé ni innerHTML, ni eval, ni URL `javascript:` exploitable. La CSP est stricte et le service worker ne met en cache que les fichiers de l'app.

Ce qui est **potentiellement bloquant selon le déploiement** : l'hébergement sur une origine GitHub Pages partagée (constat I1). Si le compte GitHub publie, ou publiera un jour, un autre site Pages sans domaine personnalisé, ce point devient bloquant.

Les autres constats importants concernent surtout un serveur malveillant ou un jeton Supabase volé :
- rejeu de l'enveloppe du coffre et des éléments ;
- destruction des copies locales ;
- absence de rotation de la clé du coffre.

S'y ajoutent deux contournements de contrôles prévus par le cahier des charges : l'export chiffré sans mot de passe maître, et l'écran du kit sans verrouillage automatique.

---

### 2) Constats classés par gravité

#### Bloquant
Aucun dans le code tel qu'il est. Le constat I1 le devient sur une origine github.io partagée.

#### Important

**I1 – Origine GitHub Pages partagée : empoisonnement du cache du service worker, vol de session, accès au DOM**
- **Fichiers :** `vite.config.ts:115` (`base: '/chiave/'`), `src/sw.js:28-36`, `src/donnees/supabase.ts:245` (`storageKey: 'chiave.session'` dans localStorage), `src/main.ts:38-41`.
- **Description :** sur `<compte>.github.io/chiave/`, l'origine est la même que pour tous les autres sites Pages du compte. Le stockage du cache (CacheStorage), IndexedDB et localStorage sont partagés par origine, pas par chemin. Le service worker sert les scripts en priorité depuis le cache (`caches.match(..., {cacheName: CACHE})`) sans vérifier leur intégrité.
- **Scénario d'attaque :** un autre projet Pages du même compte contient une faille XSS ou une dépendance compromise.
  1. Son script appelle `caches.keys()` et trouve le cache `chiave-<version>`.
  2. Il y remplace le bundle `/chiave/assets/index-*.js` par sa propre réponse.
  3. Au prochain lancement, Chiave exécute ce code. La règle CSP `script-src 'self'` est respectée puisque le fichier vient de la même origine. Le mot de passe maître est capturé.
  
  Variantes :
  - lire le jeton aal2 Supabase dans localStorage ;
  - ouvrir `/chiave/` avec `window.open` et piloter son DOM (même origine). La vérification anti-iframe ne protège pas contre une fenêtre ouverte ainsi.
- **Correction :** héberger sur une origine dédiée (sous-domaine personnalisé via CNAME, réservé à Chiave). À défaut, dans `sw.js`, intégrer l'empreinte SHA-256 de chaque fichier au build et vérifier chaque réponse avant de la servir. Ce garde-fou réduit l'empoisonnement du cache mais pas le reste. Point annexe : le dépôt s'appelle `franckscom-chiave`, alors que `base` vaut `/chiave/`, ce qui indique un déploiement particulier à vérifier.

**I2 – Enveloppe du coffre remplacée en bloc sur la seule foi de `modifie_le` (rejeu, destruction, perte silencieuse)**
- **Fichiers :** `src/donnees/synchro.ts:81-85` (`synchroCoffre`), `src/coffre.ts:60-64` et `66-71`, `src/crypto/crypto.ts:177-180` (l'AAD des enveloppes ne contient ni version, ni sel, ni paramètres de dérivation).
- **Description :** la ligne `coffre` du serveur écrase la copie locale dès que son `modifie_le` (une valeur en clair, choisie par le client) est plus récent. Aucune validation n'est faite : ni structure, ni compteur authentifié, ni contrôle du vérificateur avec la clé en session.
- **Scénarios d'attaque :**
  - (a) Un serveur malveillant, ou un jeton volé, renvoie une ancienne ligne `coffre` avec une date future. L'ancien mot de passe maître (celui qu'on a changé parce qu'il était compromis) et l'ancien kit de secours redeviennent valides.
  - (b) Un jeton aal2 volé (session de 30 jours dans localStorage, par exemple sur un portable volé, sans le mot de passe maître) suffit pour écrire une ligne `coffre` invalide datée dans le futur. Tous les appareils l'adoptent, écrasent leur copie locale et ne peuvent plus déverrouiller, même hors ligne. Seul un export chiffré permet de récupérer.
  - (c) Sans aucune attaque : l'appareil A change le mot de passe maître pendant que l'appareil B, hors ligne avec une ligne périmée, régénère le kit. La ligne de B est plus récente et gagne : le changement de mot de passe de A est annulé sans avertissement. L'inverse est aussi possible : l'ancien kit redevient valide, ce qui contredit « régénérer le kit invalide l'ancien ».
- **Correction :**
  - Ajouter un compteur de version dans l'AAD des enveloppes, avec sel et paramètres de dérivation. Mémoriser localement le compteur le plus élevé vu et refuser toute ligne inférieure.
  - Côté serveur, faire une mise à jour conditionnelle (`eq('version', attendue)`) et vérifier la croissance dans un déclencheur SQL.
  - Fusionner champ par champ : la partie maître et la partie secours, chacune avec sa propre version.
  - Coffre déverrouillé : refuser une ligne dont le vérificateur ne se déchiffre pas avec la clé courante.
  - Garder la dernière ligne valide connue en secours.

**I3 – Pas de rotation de la clé du coffre : un ancien kit ou un ancien mot de passe, plus une ancienne enveloppe, donnent accès aux données actuelles**
- **Fichiers :** `src/crypto/cles_coffre.ts:112-141` (`changerMotDePasse` et `regenererSecours` ré-enveloppent la même clé), `sauvegarde/sauvegarder.sh` (conserve les lignes `coffre` indéfiniment).
- **Description :** c'est conforme au cahier des charges (« ne change que l'enveloppe maître »). Mais la révocation d'un kit ou d'un mot de passe n'est réelle que si l'attaquant n'a jamais obtenu l'ancienne enveloppe correspondante.
- **Scénario d'attaque :** un kit imprimé a été volé, et l'utilisateur régénère le kit. L'attaquant récupère une ancienne copie de la ligne `coffre` : une sauvegarde `chiave_JJ.MM.AA.sql.gz`, la base IndexedDB d'un ancien appareil, une sauvegarde Supabase ou un rejeu (I2). Avec l'ancien kit il ouvre l'ancienne enveloppe et obtient la clé du coffre, toujours la même. Il déchiffre alors tous les éléments actuels et futurs.
- **Correction :** proposer une « rotation complète » à utiliser en cas de compromission : nouvelle clé de coffre, rechiffrement de tous les éléments et de l'historique, nouvelles enveloppes. La documenter clairement dans l'interface du kit et du changement de mot de passe.

**I4 – Retour à une version antérieure d'un élément et métadonnées non authentifiées**
- **Fichiers :** `src/crypto/crypto.ts:181` (AAD = `element/<id>/<type>`, sans version), `src/coffre.ts:434` (l'historique utilise la même AAD), commentaire `src/donnees/synchro.ts:5-6`, `synchro.ts:117-120` et `184-191`.
- **Description :** un chiffré d'historique, ou tout ancien chiffré du même élément, reste valide comme version courante. Les champs `version`, `modifie_le`, `archive`, `corbeille_le` et `supprime` sont en clair et non authentifiés. Dans `recevoir` (`synchro.ts:191`), la ligne reçue écrase la copie locale sans conserver l'ancienne version, même si elle ne se déchiffre pas. Une pierre tombale (`supprime`) supprime la copie locale et son historique (`local.ts:96-105`).
- **Scénarios d'attaque :**
  - Le serveur, ou un jeton volé, remet en place l'ancien mot de passe d'un compte bancaire après que l'utilisateur l'a changé. La copie locale ne le détecte pas.
  - Il marque tous les éléments `supprime=true`. Tous les appareils effacent leurs copies locales et leur historique.
  - Il envoie des chiffrés invalides : les bonnes copies locales sont remplacées par des éléments « illisibles ».
- **Ce qui est couvert :** l'échange entre éléments ou entre types, et la modification du chiffré (tag GCM).
- **Ce qui n'est pas couvert :** le retour en arrière, le rejeu, la suppression, la mise en corbeille ou l'archivage imposés.
- **Correction :**
  - Mettre un compteur de version dans le contenu chiffré ou dans l'AAD, et garder localement la version la plus haute vue par élément.
  - Utiliser une AAD distincte pour l'historique (`.../historique`) et transformer explicitement l'ancienne version en version courante lors d'une restauration.
  - Ne jamais écraser une copie locale déchiffrable par une ligne indéchiffrable : la mettre en quarantaine et alerter.
  - Placer `archive` et `corbeille_le` dans le contenu chiffré.
  - Pour les pierres tombales, conserver localement la dernière version pendant un délai de grâce.

**I5 – Export chiffré sans mot de passe maître : contourne la protection de l'export CSV**
- **Fichiers :** `src/ui/ecrans/reglages.ts:340-353`, à comparer avec `368-375`.
- **Description :** l'export CSV exige une double confirmation et le mot de passe maître. L'export chiffré se fait avec un mot de passe d'export choisi sur le moment, sans vérifier le mot de passe maître.
- **Scénario d'attaque :** quelqu'un passe devant un coffre resté déverrouillé et exporte tout avec un mot de passe qu'il choisit. Il déchiffre ensuite le fichier hors ligne. C'est équivalent à un export en clair, et la protection de l'export CSV n'a plus d'effet.
- **Correction :** appeler `demanderMaitre` (vérification avec `verifierMotDePasse`) avant `exporterChiffre`. Faire de même avant `restaurerExport`, qui remplace des éléments.

**I6 – Écran du kit à la création : coffre ouvert et clé de secours affichée sans verrouillage automatique**
- **Fichiers :** `src/ui/ecrans/coffre_acces.ts:57-59` et `109-119`, `src/ui/app.ts:139-147` (le verrouillage automatique ne démarre que dans `apresDeverrouillage`, appelé au clic sur « Continuer »), `app.ts:197` (`kit` est hors écrans protégés).
- **Description :** juste après `Session.creer`, la clé du coffre est en mémoire et la clé de secours, le secret le plus puissant puisqu'il survit à un changement de mot de passe, reste dans le DOM. Ni l'inactivité ni le passage en arrière-plan ne déclenchent de verrouillage.
- **Scénario d'attaque :** l'utilisateur crée son coffre, va chercher l'imprimante ou change d'application et laisse l'appareil. La clé de secours reste affichée indéfiniment. Une capture d'écran, ou une simple photo, donne un accès permanent au coffre.
- **Correction :** démarrer le verrouillage automatique (`this.verrou.demarrer()`) dès `creer()`, ou dès l'affichage du kit. Au verrouillage, vider aussi l'écran `kit`, même si la session ne passe pas par `etaitOuvert`.

**I7 – Clé primaire globale `elements.id` : une seule erreur bloque toute la synchronisation**
- **Fichiers :**
  - `supabase/migrations/001_chiave.sql:24` (`id uuid primary key`, sans `user_id`) ;
  - `src/donnees/synchro.ts:61-78` et `88-139` ;
  - `src/coffre.ts:306-322` (`restaurerExport` conserve les identifiants) ;
  - `src/outils/exporter.ts:58` (identifiants non validés).
- **Description :** un insert dont l'identifiant existe déjà chez un autre compte donne un conflit (23505). Ensuite `distant.element(id)` renvoie null à cause de la RLS, l'insert est retenté, et après 4 essais l'erreur `Synchronisation impossible` est levée. `executer` ne rattrape que `HorsLigne`, donc toute la synchronisation s'arrête : ni l'historique, ni les éléments suivants dans l'ordre des identifiants, ni la réception. Toute autre erreur serveur a le même effet, par exemple un `id` qui n'est pas un UUID dans un export trafiqué (code 22P02).
- **Scénario :** l'utilisateur perd sa MFA, crée un second compte dans le même projet et restaure son export chiffré. Tous les identifiants entrent en collision, l'appareil ne synchronise plus rien et les données ne vivent plus qu'en local.
- **Correction :**
  - Utiliser une clé primaire composite `(user_id, id)`, avec la clé étrangère de `historique` adaptée.
  - Isoler les erreurs par élément : marquer l'élément en échec et continuer la synchronisation.
  - Valider le format UUID dans `lireExportChiffre`, ou régénérer les identifiants à la restauration quand ils sont en conflit.

#### Mineur

**M1 – Concurrence entre verrouillage et déchiffrement en cours.** Fichiers : `src/coffre.ts:179-196` (`dechiffrerTout` capture la clé puis assigne `this.elements` après plusieurs attentes), `coffre.ts:71`, `260-263`, `294`. Si le verrouillage arrive pendant un `dechiffrerTout` (déclenché par une synchronisation qui reçoit des modifications), un `enregistrer` ou un `enregistrerLot`, le contenu en clair est remis dans `Session.elements` après `verrouiller()`. L'interface ne l'affiche pas (`aller` vérifie `ouvert`), mais il reste en mémoire jusqu'au prochain déverrouillage. Correction : un compteur de génération, ou la condition `if (this.cle !== cle) return` avant chaque affectation.

**M2 – Droits SQL : `authenticated` peut garder DELETE et TRUNCATE.** Fichiers : `001_chiave.sql:90-93`, `supabase/tests/imitation_supabase.sql`.
- Sur Supabase, les droits par défaut du schéma public accordent souvent `ALL` à `authenticated`. La migration ne retire les droits qu'à `anon` et `public`, puis ajoute des `grant`, ce qui ne retire rien.
- Il n'y a pas de DELETE effectif sur `elements`, faute de politique RLS, et TRUNCATE n'est pas exposé par PostgREST. La protection repose donc sur la RLS, pas sur les droits.
- Le test local réussit uniquement parce que l'imitation n'accorde pas ces droits par défaut : il donne une fausse assurance.
- Correction : `revoke all on ... from authenticated` avant les `grant`, et des vérifications `has_table_privilege(...,'DELETE'/'TRUNCATE')` dans le test, avec des droits par défaut imitant ceux de Supabase.

**M3 – Restaurer un export contenant des éléments purgés les supprime à nouveau.** Fichiers : `coffre.ts:325-351` et `synchro.ts:117-120`. L'élément restauré n'a pas de `version_base`, donc un insert est tenté. Il entre en conflit avec la pierre tombale du serveur, et la règle « la suppression l'emporte » efface la copie locale. L'interface a pourtant annoncé une restauration réussie. Correction : restaurer sous un nouvel identifiant si le serveur a une pierre tombale.

**M4 – Réception paginée par décalage et horodatage `now()`.** Fichiers : `supabase.ts:286-299`, `synchro.ts:174-195`. Avec plus de 500 éléments modifiés pendant la lecture, une ligne peut être sautée définitivement, car `dernier_tirage` dépasse son horodatage. De même, `now()` est l'heure de début de transaction, donc une transaction validée tard peut être manquée. Correction : pagination par curseur `(maj_serveur, id)` et marge de recouvrement.

**M5 – Paramètres de dérivation maximums imposables par le serveur, ce qui permet un déni de service.** Fichier : `crypto.ts:42-44`. Jusqu'à 1 Gio de mémoire, 20 itérations et un parallélisme de 4 sont acceptés sans authentification. Sur téléphone, l'onglet peut planter à chaque essai de déverrouillage. Correction : un plafond plus bas (par exemple 512 Mio) et une authentification des paramètres (voir I2).

**M6 – Mot de passe d'export : 12 caractères suffisent, sans jauge de robustesse.** Fichier : `reglages.ts:346`. Le fichier exporté peut être attaqué hors ligne. Correction : appliquer la jauge, voire le seuil du mot de passe maître.

**M7 – Robustesse de l'import.** Fichiers : `reglages.ts:247-249` et `252`, `importer.ts:35` et `102-143`, `coffre.ts:306`.
- Le message de `JSON.parse` est affiché tel quel. Les moteurs récents y incluent un extrait du fichier importé, qui peut contenir un secret. L'affichage reste local et passe par textContent.
- `depuisBitwarden` est appelé hors du `try`.
- Les dossiers Bitwarden et le contenu restauré ne sont pas validés : des types non chaîne peuvent faire planter l'affichage (déni de service, pas de XSS).
- Correction : un message générique et la validation du schéma de `Contenu`.

**M8 – Presse-papiers.** Fichiers : `presse_papiers.ts:36-46`, `reglages.ts:67`, `reglages.ts:177` (dans `outils`). Le délai est réglable de 15 à 120 s dans l'interface, et jusqu'à 300 s via localStorage, alors que le cahier des charges exige 30 s. L'effacement écrit une chaîne vide sans vérifier que le contenu est encore le nôtre, et peut donc effacer une copie faite ensuite par l'utilisateur. Au verrouillage en arrière-plan, aucun effacement n'est tenté avant l'échéance (limite des navigateurs, déjà signalée dans le code).

**M9 – Basculer un favori crée une version d'historique.** Fichier : `fiche.ts:152`. Dix bascules suffisent à évincer les vrais anciens mots de passe de l'historique (limité à 10 versions). Correction : ne pas versionner un changement limité à `favori`.

**M10 – Longueur des chiffrés.** Fichier : `crypto.ts:157-164`. Le JSON n'est pas complété avant chiffrement, donc la taille du chiffré révèle approximativement celle du contenu (titre, notes, mot de passe). Correction : compléter jusqu'à des paliers fixes, par exemple des multiples de 256 octets.

#### Remarques

- La clé dérivée du mot de passe maître est importée avec les usages `encrypt` et `decrypt` en plus de `wrapKey` et `unwrapKey` (`crypto.ts:58-63`). Ce n'est pas nécessaire, sauf pour l'export : prévoir une fonction distincte.
- `filtres.texte` (la recherche saisie) reste en mémoire après le verrouillage (`app.ts:54`, remis à zéro seulement en `145`).
- Dans l'écran de secours, les octets de la clé ne sont pas effacés en cas d'échec (`coffre_acces.ts:246-257`).
- `signOut({scope:'local'})` ne révoque pas le jeton de rafraîchissement côté serveur (`reglages.ts:123`). La session dure 30 jours (`app.ts:43`).
- Côté Supabase, à vérifier dans la console : inscriptions publiques désactivées, limites de débit sur la MFA.
- Le CSV exporté n'échappe pas les formules : c'est un choix documenté (`csv.ts:187-191`), avec un avertissement dans l'interface.
- Les conflits sont arbitrés avec l'horloge du client : un appareil dont l'horloge avance gagne toujours.
- Pour rendre la règle « jamais d'innerHTML » vérifiable par le navigateur, ajouter `require-trusted-types-for 'script'` à la CSP. Le `connect-src` dépend de `VITE_SUPABASE_URL` au moment du build : le `dist/` présent a été construit sans cette variable, et `.env` est vide mais ignoré par git, ce qui est correct.
- Les documents `LECONS.md` et `SECURITE.md`, cités dans `crypto.ts:3`, n'existent pas.
- Dans `sauvegarde/restaurer.sh`, le dump est injecté tel quel dans psql : ne restaurer que des fichiers dignes de confiance. L'identifiant de compte est bien validé par une expression régulière UUID avant d'être interpolé dans le SQL.
- Générateur : la contrainte « au moins un caractère de chaque jeu » rend l'entropie affichée très légèrement surestimée, ce qui est négligeable.

---

### 3) Points vérifiés et jugés corrects

- **Argon2id :** hash-wasm épinglé en 4.13.0, avec empreinte d'intégrité dans le lockfile. Minimum 64 Mio, 3 itérations, parallélisme 1, sel de 16 octets. Paramètres stockés dans la ligne `coffre` et vérifiés à chaque ouverture et à la lecture d'un export (`crypto.ts:33-49`, `cles_coffre.ts:77-80`, `exporter.ts:50`). Mot de passe normalisé en NFC.
- **AES-256-GCM WebCrypto :** IV de 12 octets tiré par `getRandomValues` à chaque chiffrement, longueur contrôlée au déchiffrement. Je n'ai trouvé aucune réutilisation d'IV.
- **AAD :** distinctes pour l'enveloppe maître, l'enveloppe de secours, le vérificateur, chaque élément (identifiant et type) et l'export. L'échange entre éléments, entre types ou entre enveloppes est refusé, ce qui est testé. Le type est immuable côté SQL (déclencheur `chiave_type_fixe`).
- **Zero-knowledge :** titres, URL, dossiers, étiquettes, notes et champs personnalisés sont dans le JSON chiffré. Le mot de passe maître n'est ni envoyé, ni stocké, ni journalisé. Je n'ai trouvé aucun `console.*` dans le code applicatif : les appels présents dans le bundle viennent de supabase-js. Les erreurs serveur sont rendues génériques (`supabase.ts:268-269`).
- **Clé du coffre :** jamais écrite sur le disque, non extractible en session. Les versions extractibles ne servent qu'à ré-envelopper, dans une variable locale. La référence est supprimée au verrouillage et le DOM vidé (`app.ts:149-163`), les boîtes de dialogue fermées. La copie dans IndexedDB ne contient que du chiffré.
- **Kit de secours :** 256 bits aléatoires, dérivation HKDF-SHA256 avec sel, encodage en base 32 de Crockford (52 caractères) et contrôle de 20 bits tiré de SHA-256. La régénération remplace l'enveloppe de secours (voir les réserves en I2 et I3). Le tableau d'octets de la clé est mis à zéro après affichage.
- **Changer le mot de passe maître ne modifie que l'enveloppe maître,** avec un nouveau sel.
- **Générateur :** tirage par rejet sans biais de modulo, mélange de Fisher-Yates, liste BIP39 française de 2048 mots, tous uniques (vérifié).
- **XSS :** tout le texte passe par `textContent`. Aucun `innerHTML`, `eval` ou `new Function`, aucun `href` construit à partir de données. `ouvrirUrl` n'accepte que http(s) et ouvre avec `noopener,noreferrer`. Le nom du fichier importé n'est jamais affiché. Le QR code TOTP est une image `data:` affichée dans une balise img, sans exécution possible.
- **CSP (balise meta) :** `default-src 'none'`, `script-src 'self' 'wasm-unsafe-eval'`, `style-src 'self'`, `base-uri` et `form-action 'none'`, référent désactivé. Le blocage de l'affichage en iframe est fait en JS.
- **Service worker :** ne traite que les requêtes GET de même origine. Aucun `cache.put` dynamique, donc aucune réponse de Supabase ou de HIBP n'est mise en cache. Les mises à jour ne s'activent qu'après action de l'utilisateur.
- **Supabase :** seule la clé anon est utilisée (aucune trace de service_role). RLS forcée sur les trois tables. La condition « propriétaire et aal2 » passe par `auth.jwt()->>'aal'`, `user_id` est immuable, aucune politique DELETE n'existe sur `elements`, l'historique est rattaché à un élément du propriétaire, `search_path=''` est fixé dans les fonctions. Le test RLS passe.
- **HIBP :** API range, seuls 5 caractères hexadécimaux sont envoyés, en-tête `Add-Padding`, `credentials: omit`, `no-store`, déclenché uniquement au clic (`sante.ts:43`).
- **Import et export :** l'export chiffré utilise Argon2id avec un sel neuf. L'export CSV demande une double confirmation et le mot de passe maître (voir I5). Un export Bitwarden chiffré est refusé.
- **Hors ligne et conflits :** file d'attente dans IndexedDB, écritures atomiques (`modifierElement`), règle « le plus récent gagne », la version perdante va dans l'historique, limité à 10 versions côté serveur et en local.

---

### 4) Limites que l'architecture ne peut pas couvrir

- **Confiance dans le code servi :** une application web n'est jamais plus sûre que l'hébergeur et la chaîne de build, ici GitHub Pages et les dépendances npm. Un code malveillant servi une fois capture le mot de passe maître (voir I1).
- **Effacement mémoire en JavaScript :** il n'est fait qu'au mieux. Les chaînes, comme le contenu déchiffré, le texte du kit ou les valeurs des champs, ne peuvent pas être effacées. Une extension de navigateur ou un logiciel malveillant sur l'appareil voit tout.
- **Serveur malveillant :** il peut toujours retenir, supprimer ou corrompre les données, ce qui touche la disponibilité. Il voit les métadonnées en clair : nombre d'éléments, types, dates, tailles, fréquence des modifications. Le retour à une version antérieure ne pourrait être détecté que par un état mémorisé sur le client (voir I2 et I4), jamais pour un appareil neuf.
- **Appareil volé :** la copie IndexedDB peut être attaquée hors ligne, avec pour seuls freins Argon2id et le seuil de robustesse du mot de passe maître (14 caractères et environ 10^14 essais estimés). La temporisation après échecs (`temporisation.ts`) est un frein d'usage dans localStorage, facile à contourner.
- **Presse-papiers :** l'historique du système et la synchronisation entre appareils (Win+V, Gboard, presse-papiers universel d'Apple) échappent à l'effacement. Le web ne permet pas de marquer une copie comme sensible. L'effacement est impossible tant que la page est en arrière-plan.
- **Impression du kit :** le spouleur d'impression ou un PDF enregistré laissent des traces hors de l'application.
- **MFA et compte Supabase :** leur robustesse (limitation des essais, récupération du compte, inscriptions publiques) dépend de la configuration du projet, qui n'est pas visible dans le code.
