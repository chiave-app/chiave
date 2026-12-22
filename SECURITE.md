# Sécurité de Chiave

Ce document explique, en langage simple, ce que Chiave protège, ce qu'il ne protège pas, et comment.
Détails techniques et constats de la relecture indépendante : [docs/revue_securite_22.12.26.md](docs/revue_securite_22.12.26.md).

## L'idée en une phrase

Vos mots de passe sont chiffrés **sur votre appareil**, avec une clé tirée de votre mot de passe maître ; le serveur ne garde qu'un coffre fermé dont il n'a pas la clé.

## Deux verrous

| Verrou | Sert à | Où il est vérifié |
| --- | --- | --- |
| 1. Compte Supabase (e-mail + mot de passe de connexion + code MFA) | Empêcher un inconnu de **télécharger** le coffre chiffré. | Sur le serveur. Une fois par appareil, puis l'appareil reste connecté jusqu'à 30 jours sans usage. |
| 2. Mot de passe maître | **Ouvrir** le coffre. | Uniquement sur l'appareil. Il n'est jamais envoyé, jamais enregistré, jamais écrit dans un journal. Demandé à chaque déverrouillage. |

Le second verrou suffit à protéger le contenu : même avec une copie complète du serveur, sans le mot de passe maître (ou le kit de secours), le coffre reste illisible.

## Ce qui est chiffré

Tout le contenu : titres, identifiants, mots de passe, URL, notes, dossiers, étiquettes, champs personnalisés, historique.
Y compris l'état d'un élément (archivé, à la corbeille, supprimé) : le serveur ne peut ni le lire ni le changer.
Restent lisibles sur le serveur, parce que la synchronisation en a besoin : le nombre d'éléments, leur type (identifiant, carte…), leurs dates et leur numéro de version. La taille des chiffrés est arrondie par paliers de 256 octets, pour ne pas trahir la longueur d'un mot de passe ou d'une note.

## Comment (version courte)

1. **Mot de passe maître → clé.** Argon2id, réglé lent exprès (64 Mio de mémoire, 3 passes, réglable plus haut dans Réglages) : chaque essai coûte cher à un attaquant. Un « sel » aléatoire rend chaque coffre unique.
2. **Clé du coffre.** Une clé aléatoire de 256 bits chiffre les éléments (AES-256-GCM). Elle est elle-même rangée dans deux « enveloppes » : l'une s'ouvre avec le mot de passe maître, l'autre avec le kit de secours. Changer le mot de passe maître ne change que la première enveloppe ; un nouveau kit remplace la seconde.
3. **Chaque élément** est chiffré avec un nombre aléatoire unique (IV) et « attaché » à son identifiant, à son type et à son numéro de version : le serveur ne peut ni échanger deux éléments, ni modifier un chiffré, ni faire passer une ancienne version pour une nouvelle sans que l'app s'en aperçoive (la modification reçue est alors refusée).
4. **Les enveloppes sont signées.** Un numéro (compteur) augmente à chaque changement d'enveloppe et chaque appareil retient le plus grand qu'il a vu. Le compteur, les sels, les réglages Argon2id et les deux enveloppes sont authentifiés ensemble : le serveur ne peut pas remettre une ancienne enveloppe (avec un ancien mot de passe ou un ancien kit) ni affaiblir les réglages sans être repéré. L'appareil remet alors la dernière version valide qu'il connaît.
5. **En mémoire seulement.** Une fois déverrouillée, la clé du coffre est gardée par le navigateur sous une forme non exportable ; elle n'est jamais écrite sur le disque. Au verrouillage, elle est oubliée et l'écran est vidé.
6. **Kit de secours.** 256 bits aléatoires écrits en 13 groupes de 4 caractères, plus un groupe de contrôle qui repère une faute de recopie avant tout calcul.

## Modèle de menace

### Protégé

| Situation | Pourquoi c'est protégé |
| --- | --- |
| Fuite de la base Supabase | Elle ne contient que du chiffré ; deviner le mot de passe maître coûte un calcul Argon2id par essai. |
| Accès au dépôt GitHub public | Il ne contient que le code, aucune donnée, aucune clé secrète. Le code peut être public : la sécurité ne repose pas sur son secret. |
| Vol du téléphone verrouillé | La copie locale est chiffrée ; l'app se verrouille au passage en arrière-plan et après 5 minutes d'inactivité. |
| Écoute du réseau (Wi-Fi public) | HTTPS, et le contenu est déjà chiffré avant d'être envoyé. |
| Autre compte Supabase | Règles d'accès (RLS) : chaque ligne n'est visible que par son propriétaire, et seulement après la MFA. Testé avec deux comptes. |
| Suppression accidentelle | Pas de suppression directe : archive, puis corbeille ; vider la corbeille demande deux confirmations. Sauvegarde chaque nuit. |
| Serveur ou jeton Supabase volé qui tente de tromper l'app | Il ne peut ni lire, ni modifier, ni ramener en arrière un élément, ni remettre une ancienne enveloppe, ni imposer une suppression : tout est authentifié et l'app refuse ce qui ne l'est pas. Il peut seulement refuser de servir les données. |
| Appareil, sauvegarde ou ancien kit compromis | « Renouveler la clé du coffre » (Réglages) : nouvelle clé, tout est chiffré de nouveau, l'historique est effacé, l'ancien kit ne sert plus à rien. |
| Erreurs répétées au déverrouillage | Après 3 erreurs, attente de 5 s, doublée à chaque erreur jusqu'à 5 min. C'est un ralentisseur à l'écran, pas une protection contre quelqu'un qui a copié les données. |

### Non protégé

| Situation | Ce qu'il faut savoir |
| --- | --- |
| Logiciel espion sur l'appareil pendant que le coffre est ouvert | Il peut lire l'écran, le clavier ou la mémoire. Aucune app ne peut l'empêcher. Garder ses appareils à jour. |
| Mot de passe maître faible ou réutilisé | L'app refuse les mots de passe trop faibles à la création, mais ne peut pas savoir si vous l'utilisez ailleurs. Ne jamais le réutiliser. |
| Autre site sur la même adresse GitHub Pages | Si Chiave est servi depuis `<compte>.github.io`, tous les sites Pages du compte partagent la même « origine » pour le navigateur. Le service worker vérifie l'empreinte de chaque fichier de l'app et refuse un fichier modifié, mais une faille dans un autre site du compte pourrait lire le jeton de connexion ou piloter une fenêtre de Chiave ouverte. Parade complète : une adresse réservée à Chiave (sous-domaine personnel). |
| Modification malveillante du code déployé | Si quelqu'un prenait le contrôle du dépôt GitHub ou de GitHub Pages, il pourrait livrer une version qui envoie le mot de passe maître. Parades : MFA sur le compte GitHub, protection de la branche `main`, chaque modification passe par une pull request validée. |
| Perte du mot de passe maître **et** du kit de secours | Le coffre est perdu pour toujours. Personne, pas même l'administrateur du serveur, ne peut l'ouvrir. |

## Choix et limites techniques assumés

- **CSP par balise `<meta>`.** GitHub Pages ne permet pas d'envoyer des en-têtes HTTP. La politique interdit tout script, style ou connexion qui ne vient pas de l'app elle-même, de Supabase ou de l'API Have I Been Pwned. `'wasm-unsafe-eval'` est autorisé : il est nécessaire au module Argon2id (WebAssembly). La protection contre l'affichage dans le cadre d'un autre site (`frame-ancestors`) n'existe pas en balise `<meta>` : elle est remplacée par un contrôle en JavaScript au démarrage.
- **Intégrité des fichiers.** Tout le code est empaqueté et servi depuis la même adresse, sans fichier externe (le SRI serait sans objet). Le service worker connaît l'empreinte SHA-256 de chaque fichier de la version : il refuse d'installer une version incomplète ou modifiée, et ne sert jamais un fichier dont l'empreinte ne correspond pas.
- **Trusted Types.** La CSP interdit au navigateur d'insérer du HTML ou un script à partir d'une chaîne : la règle « jamais d'innerHTML » est vérifiée par le navigateur lui-même, pas seulement par la relecture. Seule exception : l'adresse du service worker de l'app, autorisée par une politique unique.
- **Chaînes de caractères JavaScript.** Le mot de passe maître et les éléments déchiffrés passent par des chaînes que le navigateur ne permet pas d'effacer de force ; elles disparaissent quand le navigateur libère la mémoire. Les tableaux d'octets (clé dérivée, kit) sont, eux, mis à zéro dès qu'ils ne servent plus.
- **Presse-papiers.** Vidé après 30 secondes (réglable de 15 à 120 s). L'app ne vérifie pas que le presse-papiers contient encore sa copie avant de le vider (il faudrait l'autorisation de le lire) : une copie faite entre-temps peut donc être effacée. Sur iPhone, une app web ne peut vider le presse-papiers que si elle est au premier plan : si vous changez d'app, il sera vidé à votre retour, et un message le rappelle.
- **Serveur malveillant.** Le serveur ne peut ni lire, ni modifier, ni ramener en arrière un élément ou l'enveloppe sans que ce soit détecté. Il peut refuser de servir des données, ou ne pas transmettre une modification récente à un appareil qui ne l'a jamais vue : un appareil ne peut refuser que ce qui est plus ancien que ce qu'il connaît déjà.
- **Conflits.** Le plus récent gagne, selon l'horloge de l'appareil qui a modifié ; la version perdante va toujours dans l'historique.
- **Export chiffré.** Il exige le mot de passe maître, et un mot de passe d'export jugé fort : le fichier peut être attaqué hors ligne s'il circule.
- **Have I Been Pwned.** Seuls les 5 premiers caractères de l'empreinte SHA-1 du mot de passe sont envoyés (méthode dite de « k-anonymat »), avec un remplissage qui masque la taille de la réponse, et seulement quand vous appuyez sur le bouton.
- **Export en clair.** Le fichier CSV contient tout en clair. Il exige le mot de passe maître et deux confirmations ; à supprimer dès que possible.

## Bonnes pratiques

1. Mot de passe maître : une phrase de 6 mots tirés au hasard, écrite sur papier pendant les premières semaines.
2. Kit de secours : imprimé, rangé ailleurs que l'ordinateur (pas en photo, pas dans un fichier).
3. MFA du compte Supabase et du compte GitHub dans une app d'authentification.
4. Phase de test : d'abord les comptes secondaires ; la messagerie principale et la banque restent ailleurs tant que Chiave n'a pas fait ses preuves.
5. Après un import : supprimer le fichier source et vider la corbeille de l'ordinateur.
