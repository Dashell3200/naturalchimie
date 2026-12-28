# Naturalchimie

Remake non commercial, pour navigateur, de Naturalchimie 2 (Motion Twin, 2010). COMPLETEMENT VIBESLOPÉ !!! A VOS RISQUES ET PERILS !

Tout le jeu est là : le puzzle et ses modes, le chaudron, le royaume, les écoles, 177 quêtes, les classes et leur lutte, la coupe, le journal, les forums, les titres et les fêtes. Le site reprend l'habillage d'origine. Le serveur rejoue chaque partie pour calculer le score et les gains.

## Essayer le jeu chez soi

1. Installez [Node.js 24](https://nodejs.org/fr/download), version « LTS ».
2. Téléchargez le projet : bouton « Code », puis « Download ZIP ». Extrayez tout le dossier.
3. Double-cliquez sur `Jouer.bat` (Windows) ou `Jouer.command` (Mac, Linux). La première fois, l'installation prend quelques minutes, puis le navigateur s'ouvre.

Rien n'est mis en ligne : le jeu et sa base de données tournent sur votre ordinateur, tant que la fenêtre reste ouverte. Un pseudo et un mot de passe suffisent.

- L'essai donne 50 pyrams par jour au lieu de 5.
- Le lien « Mode admin », sous votre personnage, donne déplacements, pyrams, kubors et objets sans limite. Il permet aussi de choisir son niveau, son lieu et ses réputations.
- Le premier compte créé devient modérateur au lancement suivant.
- Pour jouer aussi sur un téléphone relié au même Wi-Fi, lancez `Jouer.bat --reseau` depuis un terminal. Les autres appareils du réseau peuvent alors ouvrir le jeu.
- Les comptes sont dans le dossier `naturalchimie-essai` de votre dossier personnel. Supprimez-le pour repartir de zéro.
- Un Mac peut refuser `Jouer.command` parce qu'il vient d'Internet : autorisez-le dans Réglages Système, « Confidentialité et sécurité ».

## Installer sur un serveur

Les joueurs se connectent avec [Eternaltwin](https://eternaltwin.org) : le jeu doit y être déclaré, avec l'adresse de retour `https://exemple.org/api/auth/callback` et l'adresse des événements `https://exemple.org/api/auth/events`. Il doit aussi y avoir le droit de demander `forum:write`, `messages:write` et `notifications:read`, sans quoi Eternaltwin refuse la connexion.

1. Copiez `.env.example` en `.env`, qui ne va jamais dans git.
2. Remplissez-y `PUBLIC_ORIGIN`, `OAUTH_CLIENT_ID`, `OAUTH_CLIENT_SECRET` et `POSTGRES_PASSWORD`.
3. Avec [Docker](https://www.docker.com/) :

```sh
docker compose -f compose.prod.yaml up -d --build
```

Trois conteneurs démarrent : nginx, qui sert les pages et transmet `/api` ; le serveur ; la base, que seul le serveur peut joindre. Le site répond sur le port 3000 (`SITE_PORT` pour en changer). Les migrations s'appliquent au démarrage.

Placez un proxy HTTPS devant, et donnez son adresse ou son réseau dans `TRUSTED_PROXY`. Sans cela, le serveur prend tous les joueurs pour un seul visiteur et limite leurs requêtes ensemble.

### Développer

Il faut Node.js 24 et PostgreSQL 16 ou plus récent. Après `npm ci`, copiez `.env.example` en `.env`, écrivez-y l'adresse de votre base (`DATABASE_URL`), puis lancez `npm run dev:server` et `npm run dev:client` dans deux terminaux. Le site est sur http://localhost:3000. On y entre avec un mot de passe, formulaire qui n'existe pas en production, ou avec Eternaltwin.

Pour essayer la connexion, mettez dans `.env` l'adresse et les identifiants d'un serveur Eternaltwin de développement. Si le serveur du jeu le joint par une autre adresse que le navigateur, donnez-la dans `ETERNALTWIN_API`.

Tous les réglages sont dans `.env` ; `.env.example` décrit les plus utiles, les seuls que `compose.prod.yaml` transmet. Le serveur lit :

| Variable | Rôle | Défaut |
| --- | --- | --- |
| `DATABASE_URL` | Base PostgreSQL | obligatoire |
| `PUBLIC_ORIGIN` | Adresse publique du site. En `https`, le cookie de session devient `Secure` | `http://localhost:3000` |
| `HOST`, `PORT` | Adresse d'écoute | `127.0.0.1`, `3001` |
| `ETERNALTWIN_URI`, `OAUTH_CLIENT_ID`, `OAUTH_CLIENT_SECRET` | Le serveur Eternaltwin, et ce qui y identifie le jeu | obligatoires en production |
| `ETERNALTWIN_API` | Adresse d'Eternaltwin pour le serveur, si elle diffère | `ETERNALTWIN_URI` |
| `ETERNALTWIN_FORUM` | Catégorie du jeu dans le forum d'Eternaltwin : ses sous-forums s'affichent dans le jeu (voir ci-dessous) | `naturalchimie` |
| `PASSWORD_LOGIN` | `1` ouvre les comptes par mot de passe. Mis par `npm run dev:server` et `Jouer`, refusé en production | désactivé |
| `DAILY_TOKENS` | Pyrams disponibles chaque jour | `5` |
| `ADMIN_MODE` | `1` ouvre le mode admin à tous les joueurs. Réservé aux essais chez soi, jamais sur un site public | désactivé |
| `SEASON` | Force une saison, par exemple `halow` pour Halloween | selon la date |
| `LOG` | `0` pour ne rien écrire dans le terminal | activé |
| `TRUST_PROXY` | `1` seulement derrière un proxy de confiance, pour lire la vraie adresse IP : la dernière de `X-Forwarded-For`, celle qu'il ajoute | désactivé |

### Forums par langue

Les sous-forums se créent sur Eternaltwin, par le propriétaire de l'application : page d'édition, onglet « Forum ». Le jeu les affiche aussitôt, sans réglage. La fin de la clé donne la langue :

| Clé | Qui le voit |
| --- | --- |
| `na_aide_fr` | les joueurs en français |
| `na_aide_en` | les joueurs en anglais, et ceux dont la langue n'a pas encore ce forum |
| `na_annonces` | tout le monde |

Langues : `en`, `zh`, `hi`, `es`, `ar`, `fr`, `de`, `ru`, `ja`, `ko`. Un forum qui n'existe qu'en français n'apparaît pas aux autres.

## Tests

Avec [Docker](https://www.docker.com/), sans rien installer d'autre : double-cliquez sur `Verifier.bat`, ou lancez

```sh
docker compose run --rm verify
```

Sans Docker, avec votre propre PostgreSQL :

```sh
npm ci
TEST_DATABASE_URL=postgres://localhost/postgres npm run verify
```

Les tests du serveur créent une base temporaire, puis la suppriment.

## Organisation

Les modules, leurs dépendances permises et l'endroit où ajouter chaque chose sont décrits dans [docs/architecture.md](docs/architecture.md).

- `common/src/engine` : règles du puzzle, partagées par le navigateur et le serveur. Aucune dépendance à l'affichage, à l'horloge ou à `Math.random`.
- `common/src` : ce que le navigateur et le serveur partagent.
- `server/src` : API, comptes, sessions et parties.
- `client/nginx` : configuration du serveur des pages, dont ce qu'une page a le droit de charger.
- `client/src` : interface React et affichage PixiJS.
- `client/translation` : tous les textes du jeu, par langue puis par domaine. Le français sert de référence et `npm test` signale tout oubli. Le serveur n'envoie que des clés, sauf à Eternaltwin. Les longs récits d'origine n'existent encore qu'en français. Les images qui contiennent du texte sont listées dans [docs/images-a-traduire.md](docs/images-a-traduire.md).
- `common/data`, `server/data`, `client/data` : éléments, objets, lieux, recettes et marchands tirés de l'archive de Motion Twin. Leurs convertisseurs ont fini leur travail et restent dans l'historique de git.
- `client/public/objects`, `client/public/people` : images d'origine, tirées des fichiers SWF réunis par [Eternaltwin](https://gitlab.com/eternaltwin/naturalchimie/naturalchimie3-extra).
- `server/data/avatar.json` : les personnages des joueurs, leurs vêtements et leurs couleurs, tirés de `persos_lib.swf` (même dépôt) par `npm run convert:avatars -- <persos_lib.swf> <formes SVG exportées par JPEXS>`. Le serveur en fait une image SVG (`server/src/avatarDrawing.ts`).
- `server/data/avatarMisc.json` : les métamorphoses (courgesprits, bonhomme de neige, livre, fantôme, squelette, fée), tirées de `Naturalchimie2/fla/persos/library/avatar_misc.fla` par `npm run convert:avatars-misc -- <dossier extrait>`. Ce fichier est un zip de fichiers XML, à extraire d'abord.
- `client/public/scenes`, `client/public/shop`, `client/public/smileys`, `client/public/elements/unknown.png` et une partie de `client/public/skin` (boutons, grimoire, cadre de jeu) : images d'origine de Motion Twin, reprises de [naturalchimie3](https://gitlab.com/eternaltwin/naturalchimie/naturalchimie3) d'Eternaltwin, où elles sont sous CC BY-NC-SA 4.0. Seules les images en viennent : son code est sous une autre licence, l'AGPL.
- `client/public/people/demo-*.webp` : personnages de l'animation de la page d'accueil, tirés de `botGame.swf`.
- `client/public/wheel` : la roue de la chance et Katarina, tirées de `wheel.swf` (même dépôt que `client/public/objects`). Le mouvement (`client/src/wheelMotion.ts`) suit le code Haxe d'origine.
- `client/public/game` : écran de jeu, effets et objets de la partie, tirés de `game.swf` et `objectMc.swf` (même dépôt que `client/public/objects`), rangés en planches. Chaque `.json` donne, pour chaque dessin, son échelle et ses images : page, place, taille et décalage. L'affichage (`client/src/game`) reprend les positions, durées et effets du code Haxe d'origine. `modes` contient l'écran de départ et les dessins des quatre modes spéciaux (`modeViews.ts`).
- `client/public/sounds` : bruitages d'origine, tirés de `fla/game/swf/sound.swf` dans l'archive de Motion Twin. Ceux que le jeu téléchargeait à part (dynamite, wombat, vent, gel…) n'y sont pas : ils restent muets. À la fin de la partie, le choc d'une pièce remplace les deux sons perdus.
- `client/public/music` : musiques d'origine de Zotho LHUN. Leur licence n'est pas connue : il faut l'accord de l'auteur avant toute mise en ligne (voir `client/public/music/CREDITS.md`).
- `client/public/skin` : images de l'habillage du site d'origine. Les plumes de `quills` viennent d'une capture de la page de passage de niveau. Le cadre du personnage (`user_*`) est tiré de `userViewer.swf`, dans l'archive de Motion Twin. Les panneaux de pause et de fin de quête (`game_*`) viennent de `game.swf`. Les autres images et celles de `client/public/help` viennent de pages du site d'origine enregistrées par des joueurs. Les parchemins des quêtes (`quest_scroll`), la couronne `quest_won` et la flèche `icon_quest` sont détourés de captures, faute d'original. La puce rouge (`puce_red`) est la verte recolorée ; les autres sont d'origine, dont cinq retrouvées après coup. Les bouchons d'éprouvette et la jauge de réputation basse ont été retrouvés par un joueur.
- `client/public/cauldron` : le chaudron, le puits hermétique, la corde, les bulles, les explosions et les cartes de résultat, tirés de `cauldron.swf` (même dépôt que `client/public/objects`). L'animation (`client/src/cauldron`) suit `fla/cauldron/src`. Les répliques du gardien viennent de `keepers.xml` ; la fréquence de ses commentaires ordinaires, une recette sur trois, est une supposition.
- `client/public/cup/graph.webp` : fond du graphique de la coupe, tiré de `fla/schoolCup/swf/schoolCup.swf`. Les mesures et les couleurs des courbes (`client/src/CupGraph.tsx`) viennent de `SchoolCup.hx`.
- `client/public/scenes/guwell.webp` : décor du puits, repris de naturalchimie3. `puits.webp` y ajoute le puits, pour les joueurs sans objectif en cours.
- `client/data/mapShapes.json`, `client/public/map` : contours des lieux, pierres des chemins et drapeaux de la carte, tirés de `mapData.swf` (même dépôt que `client/public/objects`) par `npm run convert:map -- <mapData.swf> <formes SVG exportées par JPEXS>`. Un trajet peut traverser plusieurs lieux ouverts : le joueur paie la somme des étapes les moins chères.
- `client/public/font` : petits chiffres d'origine des récompenses. Seuls le 0 et le 1 de l'expérience ont été retrouvés : les autres reprennent la forme de ceux des kubors.
- `client/public/fonts` : [Pirata One](https://fonts.google.com/specimen/Pirata+One) (licence OFL, jointe) pour les titres du livre de recettes ; la police d'origine n'est pas libre.
- `server/migrations` : schéma de la base. `001_schema.sql` la crée en entier ; chaque changement s'ajoute ensuite dans un nouveau fichier, et un fichier publié ne se modifie plus.

**Changer une règle :** une partie en cours est rejouée depuis son premier coup. Un changement de règle doit donc augmenter `RULES_VERSION` et prévoir le sort des parties commencées avec l'ancienne version : celle-ci est notée avec la partie, mais le moteur ne sait rejouer que les règles actuelles.

**Changer une quantité :** les pyrams, kubors, points d'expérience et objets passent tous par `change` (`server/src/wallet.ts`), qui écrit aussi dans la table `ledger`. La somme du journal doit toujours donner les soldes.

## Modération

Les modérateurs relisent les articles et les annonces, traitent les signalements, effacent des messages et retirent la parole. Ils lisent tous les forums, sauf ceux des classes, mais pas les messages privés, que modère Eternaltwin. Pour en nommer un :

```
npm run moderator -- <pseudo>
```

Ajoutez `non` après le pseudo pour lui retirer ce rôle.

## Règles reconstituées

Le code du serveur d'origine manque dans l'archive. Ces règles sont donc des choix, faciles à changer :

- **Gains d'une partie** : l'expérience et les kubors suivent la racine carrée du score, plafonnés. Voir `scoreGains` dans `server/src/progress.ts`.
- **Départ** : trois sortes d'éléments en double. La recette Chlorophyzzz vient d'une des premières quêtes.
- **Niveaux** : une recette à choisir par catégorie à chaque passage, niveau 19 au maximum. Le jeu d'origine s'arrêtait au 15. Les titres et les éléments gagnés des niveaux 16 à 19 viennent de l'archive, qui les prévoyait. Leurs paliers d'expérience sont de ce remake : 1 750 points de plus à chaque fois. L'école offre une de ses recettes aux niveaux 17 et 19.
- **Recettes jamais sorties** : Extra Vexillum, Cochonou, Wees-tee et Mouemolle étaient écrites mais désactivées dans l'archive. Elles se trouvent ici au hasard, comme les autres recettes de la Guilde, et Extra Vexillum est très rare.
- **Réputation** : une partie rapporte de la réputation à l'école qui tient le lieu, selon le score. Jouer chez l'école adverse en retire à la vôtre. Les paliers viennent de l'archive, les montants par partie sont dans `server/src/schools.ts`.
- **Apparence** : le personnage se choisit une fois, parmi les choix de départ du jeu d'origine. L'uniforme suit l'école et le niveau, avec une nouvelle tenue aux niveaux 4, 8, 11, 13 et 15, comme dans l'archive.
- **Classes** : les coûts, les niveaux et le nombre de membres viennent de l'archive. Les luttes suivent le calendrier d'origine, trois semaines puis une de trêve (`server/src/race.ts`). Les savoirs, les récompenses et les points des ingrédients viennent de l'archive (`common/data/race.json`).
- **Lutte des classes, règles reconstituées** : le code serveur d'origine manque. La taille des objectifs suit l'historique d'une vraie classe (`server/src/raceRules.ts`). Un objectif impair donne un point de savoir, un objectif pair un rouage. Chaque objectif rapporte à l'école cinq points par membre.
- **Coupe des écoles** : elle va du lundi au dimanche, heure de Paris, dans un lieu qui change chaque semaine, et seul le meilleur score de chacun compte. Les trois trophées et leurs avantages viennent de l'aide du jeu. Les treize meilleurs reçoivent de la réputation, selon un barème de ce remake (`server/src/cup.ts`). Un commissaire se tient sur le lieu de la coupe, et Chouettex passe le jeudi chez ceux qui ne l'ont pas jouée.
- **Aurificateur** : il fixe un score 10 % au-dessus de la moyenne du joueur. Le battre donne 50 % de kubors en plus, et des éléments avec le bon savoir de classe. Ces deux nombres sont de ce remake.
- **Troc Trotteur** : l'archive ne dit pas ce qu'il échange. Quatre échanges sont tirés chaque jour, entre 80 et 120 % de la valeur des éléments (`server/src/troc.ts`).
- **Journal** : il est gratuit et change chaque jour. L'original se vendait.
- **Forums** : celui de la Grande place, un par école et un par classe. Il faut être sur place ou avoir la Boule à papote. Une école laisse lire ceux qui ont la réputation « A bras ouverts », un seuil de ce remake (`server/src/forum.ts`).
- **Articles et petites annonces** : les rubriques, les prix et les limites viennent de l'archive. Un article paraît par jour, dans l'ordre des accords, et huit annonces au plus se partagent la page (`server/src/press.ts`).
- **Repos** : le dortoir rend tous les points de déplacement, sans limite.
- **Boutiques** : le nombre maximum d'un article se compte par joueur et par jour.
- **Quêtes** : quatre en cours au maximum, une seule avance à la fois. Une quête quotidienne se fait une fois par jour, heure de Paris. On ne quitte pas une école avec une quête en cours.
- **Score demandé par une quête** : il suit la moyenne des dix dernières parties normales, entre 2 000 et 40 000 points.
- **Halloween** : du 25 octobre au 7 novembre.
- **Noël** : du 1er décembre au 4 janvier. Les boules de Noël changent de lieu chaque jour. Le Poum Noël offre un cadeau et une photo par apparence, et le journal tire une photo au sort chaque jour (`server/src/christmas.ts`).
- **Titres** : les noms et les paliers viennent de l'archive (`server/data/titles.json`). Les compteurs commencent à zéro avec cette version. Le premier de la semaine d'un mode est désigné à la fin du dimanche, avec les résultats de la coupe (`server/src/cup.ts`).
- **Chouette Roue de la Chance** : les douze cases viennent de l'archive et ont toutes la même chance. Le nombre de potions du lot (cinq) et le choix de l'élément rare (un des deux derniers de sa famille) sont de ce remake (`server/src/wheel.ts`).
- **Parrainage** : l'archive donne trois étapes, 0, 20 et 100, sans dire de quoi. Ce sont ici des parties terminées par le filleul, et la première étape demande une vraie partie (`server/src/sponsors.ts`). Chacune rapporte une chouette d'or au parrain.
- **Coiffeur** : l'archive ne dit pas quelle réponse donne quelle coupe. Elles suivent ici l'ordre des dessins (`server/src/hairdresser.ts`).
- **Classements** : par lieu, sur la semaine ou depuis toujours, pour tout le monde, son école ou ses contacts. « Partout » ne compte que les parties normales, car les scores des modes spéciaux ne se comparent pas (`server/src/rankings.ts`).
- **Visites de Chouettex** : ses textes viennent de l'archive, mais pas leur fréquence. Un débutant est relancé après quatre parties sans avancer dans une quête, et la potion offerte à un joueur épuisé ne l'est qu'une fois (`server/src/owl.ts`).
- **Courges d'Halloween** : l'archive dit qui peut les échanger contre une Chouette d'or, mais pas le prix, fixé ici à 20 courges de chaque sorte (`server/src/troc.ts`).
- **Forums** : 15 smileys par texte au plus (`common/src/community.ts`).
- **Pendulor, Turbulor et Peluchard** : leur code manque dans l'archive. Ils suivent leur description, avec une animation simple.

## Limites actuelles

- Onze lieux n'ont jamais eu de décor, ni jamais ouvert, dans le jeu d'origine.
