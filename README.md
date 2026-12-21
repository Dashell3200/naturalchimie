# Naturalchimie

Remake non commercial, pour navigateur, de Naturalchimie 2 (Motion Twin, 2010).

Étape 3 sur 5, première partie : le royaume, les déplacements, les quatre écoles, la réputation et les boutiques s'ajoutent aux comptes, au puzzle, à l'inventaire, au chaudron et au grimoire. Les quêtes, les dialogues et les quatre modes de jeu spéciaux formeront la seconde partie. Le serveur rejoue chaque partie pour calculer le score et les gains.

## Lancer le jeu

Il faut Node.js 22.18 ou plus récent (24 conseillé) et PostgreSQL 16 ou plus récent.

```sh
npm ci
createdb naturalchimie
npm run build
DATABASE_URL=postgres://localhost/naturalchimie npm start
```

Le jeu s'ouvre sur http://localhost:3000. Les migrations s'appliquent au démarrage.

Pour développer, lancez `npm run dev:server` et `npm run dev:client` dans deux terminaux, avec `PUBLIC_ORIGIN=http://localhost:5173` pour le serveur.

| Variable | Rôle | Défaut |
| --- | --- | --- |
| `DATABASE_URL` | Base PostgreSQL | obligatoire |
| `PUBLIC_ORIGIN` | Adresse publique du site. En `https`, le cookie de session devient `Secure` | `http://localhost:3000` |
| `HOST`, `PORT` | Adresse d'écoute | `127.0.0.1`, `3000` |
| `DAILY_TOKENS` | Pyrams disponibles chaque jour | `5` |
| `TRUST_PROXY` | `1` seulement derrière un proxy de confiance, pour lire la vraie adresse IP | désactivé |

## Tests

```sh
npm run check
TEST_DATABASE_URL=postgres://localhost/postgres npm test
```

Les tests du serveur créent une base temporaire, puis la suppriment.

## Organisation

- `src/engine` : règles du puzzle, partagées par le navigateur et le serveur. Aucune dépendance à l'affichage, à l'horloge ou à `Math.random`.
- `src/server` : API, comptes, sessions et parties.
- `src/client` : interface React et affichage PixiJS.
- `src/data` : éléments, objets, lieux, recettes et marchands convertis depuis l'archive par `npm run convert -- <Naturalchimie2/data>`.
- `migrations` : schéma de la base. Une migration publiée ne se modifie plus.

**Changer une règle :** une partie en cours est rejouée depuis son premier coup. Un changement de règle doit donc augmenter `RULES_VERSION` et prévoir le sort des parties commencées avec l'ancienne version.

**Changer une quantité :** les pyrams, kubors, points d'expérience et objets passent tous par `change` (`src/server/wallet.ts`), qui écrit aussi dans la table `ledger`. La somme du journal doit toujours donner les soldes.

## Règles reconstituées

Le code du serveur d'origine manque dans l'archive. Ces règles sont donc des choix, faciles à changer :

- **Gains d'une partie** : l'expérience et les kubors suivent la racine carrée du score, plafonnés. Voir `scoreGains` dans `src/server/progress.ts`.
- **Départ** : trois sortes d'éléments en double et la recette Chlorophyzzz.
- **Niveaux** : trois recettes au choix à chaque passage, niveau 15 au maximum, comme le dit l'aide du jeu.
- **Réputation** : une partie rapporte de la réputation à l'école qui tient le lieu, selon le score. Jouer chez l'école adverse en retire à la vôtre. Les paliers viennent de l'archive, les montants par partie sont dans `src/server/schools.ts`.
- **Première inscription** : les portes ouvertes de la Grande Place y emmènent sans fatigue, en attendant les dialogues d'origine.
- **Repos** : le dortoir rend tous les points de déplacement, sans limite.
- **Boutiques** : le nombre maximum d'un article se compte par joueur et par jour.
- **Prologue** : ses quêtes comptent comme terminées, sinon une partie de la carte resterait fermée.
- **Gardien des chaudrons** : il vend une recette au hasard contre un pyram.
- **Pendulor, Turbulor, Peluchard et Patchinkrop** : leur code manque ou dépendait des réflexes. Ils suivent leur description, et Patchinkrop utilise le hasard de la partie.

## Limites actuelles

- Pas de vérification d'adresse e-mail ni de mot de passe oublié : il faut d'abord choisir un service d'envoi.
- Quatre lieux ont un mode de jeu spécial, pas encore jouable. On peut s'y rendre, mais pas y jouer.
- Les articles réservés à ceux qui ont terminé une quête restent fermés.
- Le Troc Trotteur, la boutique des Courgesprits et le journal manquent.
- L'aurificateur et le pin's Chouettex sont affichés en boutique, mais pas en vente : leur effet n'existe pas encore.
- Les changements d'apparence, les smileys et les couleurs de forum sont enregistrés, mais pas encore visibles.
- Les icônes des objets (`public/objects`) sont des dessins refaits pour ce remake : les originaux ne sont pas dans l'archive.
