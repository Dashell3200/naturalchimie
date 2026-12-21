# Naturalchimie

Remake non commercial, pour navigateur, de Naturalchimie 2 (Motion Twin, 2010).

Étape 1 sur 5 : comptes, base de données et puzzle en mode normal. Le serveur rejoue chaque partie pour calculer le score.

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
- `src/data` : éléments, lieux et recettes convertis depuis l'archive par `npm run convert -- <Naturalchimie2/data>`.
- `migrations` : schéma de la base. Une migration publiée ne se modifie plus.

**Changer une règle :** une partie en cours est rejouée depuis son premier coup. Un changement de règle doit donc augmenter `RULES_VERSION` et prévoir le sort des parties commencées avec l'ancienne version.

## Limites actuelles

- Pas de vérification d'adresse e-mail ni de mot de passe oublié : il faut d'abord choisir un service d'envoi.
- Les artefacts, les gains et les autres modes de jeu ne sont pas encore là.
- Le dessin du bloc neutre est provisoire. L'original est dans un fichier Flash à convertir.
