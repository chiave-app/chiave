# Leçons de la Bottega : ce que Chiave enseigne

Quatre notions de sécurité, chacune avec l'idée, l'analogie, le piège à éviter et l'endroit du code où la voir.

## 1. La dérivation de clé (KDF)

**L'idée.** Un mot de passe n'est pas une clé de chiffrement : il est trop court et trop prévisible. Une fonction de dérivation (KDF, *key derivation function*) le transforme en clé de 256 bits.

**Pourquoi lente exprès.** Si un attaquant vole le coffre chiffré, il va essayer des milliards de mots de passe. Argon2id coûte volontairement du temps et surtout de la **mémoire** (64 Mio par essai) : sur une carte graphique, qui calcule vite mais avec peu de mémoire par cœur, chaque essai devient cher. Pour vous, un calcul par déverrouillage, moins d'une seconde ; pour lui, des siècles sur une phrase de 6 mots.

**Le sel.** Une valeur aléatoire de 16 octets, différente pour chaque coffre et stockée en clair. Elle empêche de précalculer une table « mot de passe → clé » valable pour tout le monde.

**Le piège.** Utiliser SHA-256 directement sur le mot de passe : c'est rapide, donc rapide à attaquer. Autre piège : laisser le serveur fournir des paramètres affaiblis (1 passe, 1 Mio). Chiave refuse tout réglage sous le minimum.

**Dans le code :** `src/crypto/crypto.ts`, fonctions `deriverKekMaitre` et `verifierParametres`.

## 2. Le chiffrement authentifié

**L'idée.** Chiffrer ne suffit pas : il faut aussi savoir si quelqu'un a **modifié** le chiffré. AES-GCM fait les deux : il chiffre et ajoute une étiquette de contrôle (16 octets). Un seul bit changé, et le déchiffrement échoue au lieu de produire n'importe quoi.

**L'IV.** Chaque chiffrement utilise un nombre aléatoire de 12 octets (IV, *initialization vector*), stocké à côté du chiffré. Réutiliser un IV avec la même clé casse AES-GCM : c'est la règle d'or. Chiave en tire un nouveau à chaque enregistrement avec `crypto.getRandomValues`.

**Les données associées (AAD).** On peut « attacher » au chiffré un texte qui n'est pas chiffré mais qui est vérifié : ici, `chiave/v2/element/<identifiant>/<type>/<version>`. Résultat : le serveur ne peut pas copier le chiffré de l'élément « Banque » à la place de l'élément « Forum », ni resservir la version 3 en la présentant comme la version 5 ; l'étiquette ne correspondrait plus.

**Le piège.** AES-CBC sans contrôle d'intégrité, ou un IV fixe « pour simplifier ».

**Dans le code :** `src/crypto/crypto.ts`, fonctions `chiffrerOctets`, `dechiffrerOctets` et l'objet `AAD`.

## 3. L'enveloppe de clé

**L'idée.** On ne chiffre pas les éléments avec la clé tirée du mot de passe maître. On tire au hasard une **clé du coffre**, qui chiffre tout, puis on range cette clé dans une enveloppe chiffrée par la clé du mot de passe maître. Une seconde enveloppe, chiffrée par la clé du kit de secours, contient la même clé du coffre.

**L'analogie.** Un coffre-fort dont la clé est dans une boîte à code. Changer le code de la boîte ne demande pas de changer la serrure du coffre. Et une deuxième boîte, avec un autre code (le kit), contient un double de la clé.

**Ce que ça permet.**
- Changer le mot de passe maître en une seconde : on refait seulement l'enveloppe, sans rechiffrer les centaines d'éléments.
- Un kit de secours qui fonctionne sans connaître le mot de passe maître.
- Un nouveau kit qui annule l'ancien : on remplace la seconde enveloppe.

**Le vérificateur.** Un petit texte connu, chiffré avec la clé du coffre, permet de savoir tout de suite si la clé est la bonne.

**Dans le code :** `src/crypto/cles_coffre.ts` (`creerCoffre`, `changerMotDePasse`, `regenererSecours`) et `src/crypto/secours.ts`.

## 4. La politique de sécurité du contenu (CSP)

**L'idée.** La plus grande menace pour une app web, c'est un script étranger qui s'exécute dans la page (XSS, *cross-site scripting*) : il verrait tout ce que voit l'app. La CSP (*Content Security Policy*) dit au navigateur : « n'exécute que les scripts qui viennent de mon adresse, ne te connecte qu'à ces serveurs-là ».

**La politique de Chiave.** `default-src 'none'` (tout est interdit par défaut), puis on autorise seulement : les scripts et styles de l'app, les images de l'app, les connexions vers Supabase et l'API des fuites. Aucun script en ligne, aucun `eval`.

**La défense en profondeur.** La CSP est un filet. La première barrière, c'est de ne jamais insérer de texte comme du HTML : Chiave construit l'interface avec `textContent` et `createElement`, jamais `innerHTML`. Un titre d'élément qui contiendrait `<script>` s'afficherait comme du texte.

**La limite.** Sur GitHub Pages, la CSP passe par une balise `<meta>` : la directive `frame-ancestors` (interdire l'affichage dans le cadre d'un autre site) n'y fonctionne pas. Chiave la remplace par un contrôle en JavaScript au démarrage.

**Dans le code :** `vite.config.ts` (insertion de la CSP au build), `src/ui/dom.ts` (fonction `h`), `src/main.ts` (contrôle anti-cadre). Le test « CSP active » de `tests/e2e/recette.test.mjs` vérifie qu'un script injecté est bloqué.

## Bonus : synchroniser sans serveur qui comprend

Le serveur ne peut pas fusionner deux versions d'un élément : il ne les lit pas. Chiave utilise donc des **numéros de version** : un appareil n'écrase un élément que si le serveur a toujours la version de départ. Sinon, c'est un conflit : la version la plus récente gagne, l'autre part dans l'historique, rien n'est perdu.

Ces numéros servent aussi de protection. Un appareil refuse toute version plus petite ou égale à celle qu'il a déjà, et le numéro est attaché au chiffré : le serveur ne peut pas « remonter le temps ». Même principe pour l'enveloppe des clés : un compteur qui ne fait que monter, retenu par chaque appareil, et un « manifeste » chiffré qui atteste ensemble du compteur, des sels, des réglages et des deux enveloppes.

## Bonus 2 : la rotation

Changer le mot de passe maître ne change pas la clé du coffre : c'est rapide, mais quelqu'un qui aurait copié l'ancienne enveloppe et connaîtrait l'ancien mot de passe pourrait encore ouvrir les nouvelles données. La rotation règle ce cas : une nouvelle clé aléatoire, tous les éléments chiffrés de nouveau, l'historique effacé (il était chiffré avec l'ancienne clé), un nouveau kit. C'est plus long, donc réservé au cas où on soupçonne une fuite.

**Dans le code :** `src/crypto/cles_coffre.ts` (`rotationCoffre`, `controlerVerificateur`) et `src/coffre.ts` (`rotation`).

**Dans le code :** `src/donnees/synchro.ts` et les tests `tests/unit/synchro.test.ts`.
