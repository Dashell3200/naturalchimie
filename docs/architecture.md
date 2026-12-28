# Architecture

Ce document décrit le code tel qu'il est. Les choix et leurs raisons sont dans [`adr/`](adr/), l'avancement du chantier dans [`suivi.md`](suivi.md).

## Vue d'ensemble

```
     navigateur                    nginx                  serveur Node.js              PostgreSQL
┌──────────────────┐      ┌──────────────────┐ /api ┌──────────────────────┐  SQL  ┌────────────┐
│ client/          │ ───> │ pages construites│ ───> │ server/              │ ────> │ server/    │
│ React, PixiJS    │      │ (client/dist)    │      │ Fastify, règles      │       │ migrations │
└────────┬─────────┘      └──────────────────┘      └──────────┬───────────┘       └────────────┘
         │                ┌──────────────────┐                 │
         └──────────────> │ common/          │ <───────────────┘   puzzle, contrat de l'API, limites, données
                          └──────────────────┘
```

Ce sont trois modules npm, chacun avec ses dépendances : le serveur n'installe ni React ni PixiJS. `common` s'importe par son nom, `@naturalchimie/common/…`.

Le serveur rejoue chaque partie avec le même moteur que le navigateur : le score et les gains ne viennent jamais du client.

| Dossier | Rôle | Peut importer |
| --- | --- | --- |
| `common/src/engine` | Règles du puzzle. Ni affichage, ni horloge, ni `Math.random` | lui-même |
| `common/src` | Ce que les deux côtés partagent : contrat de l'API, limites, noms | `engine` |
| `server/src` | API, comptes, règles du monde, accès à la base | `common` |
| `client/src` | Pages React, scènes PixiJS et canvas | `common` |
| `tools` | Conversions de l'archive et lancement chez soi | tout, sauf `client` |

Chaque module range ses données dans son dossier `data` ; celles que les deux côtés lisent sont dans `common/data`.

## Qui détient quel état

| État | Détenu par | Seul point de modification |
| --- | --- | --- |
| Kubors, pyrams, expérience, inventaire | `players`, `inventory_items` | `change` (`wallet.ts`), qui écrit aussi `ledger` |
| Réputation | `reputations` | `changeReputation` (`schools.ts`), qui écrit aussi `ledger` |
| Objets possédés ou non, drapeaux des dialogues | `belongings` | `belongings.ts` |
| Compteurs et titres | `counters` | `count` et `reach` (`counters.ts`) |
| Cadeaux en attente | `gifts` | `sendGift` (`gifts.ts`) puis `claimGifts` (`giftDelivery.ts`) |
| Smileys et encres du forum | `forum_perks` | `forumPerks.ts` |
| Partie en cours | `plays` : configuration, graine et actions | `plays.ts` ; `classRace.ts` y note une partie doublée ; l'état du plateau se recalcule |
| Quêtes | `player_quests`, `quests_done` | `quests.ts` |
| Session | `sessions` (empreinte du jeton), cookie `HttpOnly` | `auth.ts` |
| Identité du joueur | Eternaltwin ; le jeu ne fait que la lire | `signIn.ts` (`dev/passwords.ts` en développement) |
| Début, nom et fin d'un compte, lien avec Eternaltwin | `users`, `identities` | `accounts.ts` ; à part, le rôle de modérateur (`moderator.ts`), la date d'envoi des statistiques (`statistics.ts`) et le mot de passe (`dev/passwords.ts`) |
| Jeton du joueur chez Eternaltwin, et ce qu'il permet | `identities.access_token`, chiffré | `playerTokens.ts` |
| Messages privés, notifications, sous-forums communs | Eternaltwin ; le jeu n'en garde aucune copie | `threads.ts`, `notifications.ts`, `community.ts` |
| Lettres du jeu | `letters` | `letters.ts` ; mêlées aux fils par `inbox.ts` |
| Contacts et liste noire | `contacts`, `player_blocks` | `contacts.ts` |
| État des pages | Relu du serveur par `useApi` ; `Me` est tenu par `App` | `refresh`, passé aux pages |

Règle de concurrence : une requête verrouille **son** joueur (`asPlayer`) et ne touche jamais à celui d'un autre. Ce qui revient à un autre passe par `sendGift`, et lui est remis à sa prochaine visite.

## Où ajouter quoi

| Besoin | Endroit unique |
| --- | --- |
| Une route | `app.post(url, { schema }, (request) => asPlayer<Réponse>(request, …))`, schéma écrit avec `routes.ts` |
| Une réponse de l'API | son type dans `contract.ts` ; le navigateur le lit traduit, par `answers.ts` |
| Une erreur montrée au joueur | `throw new HttpError(code, say("errors.…"))` et sa clé dans `errors.json` |
| Un nom du jeu (objet, lieu, quête, école…) | `names.ts` (`common`) et `names.json` |
| Un jour, une heure, une durée | `calendar.ts` (serveur), `dates.ts` (affichage) |
| Un tirage au hasard | `random.ts` ; avec `seeded` quand il vaut pour tout le royaume |
| Une action d'une page, son attente, son erreur | `useAct` ou `useAction`, `Loading`, `Failure` (`requests.tsx`) |
| Une limite vérifiée par un formulaire et par l'API | `limits.ts`, `community.ts` (textes) ou `classRules.ts` |
| Un texte | `client/translation/<langue>/<domaine>.json`, dans les dix langues, lu par `t` ou `<T>` (`client/i18n.tsx`), ou envoyé par le serveur avec `say` (`text.ts`) |
| Une langue | `LANGUAGES` (`client/language.ts`) et son dossier dans `client/translation` |
| Une date de fête | `seasonDates.ts` ; `formatYearly` (`client/dates.ts`) l'écrit dans la langue du joueur |
| Le coffre d'une classe | `changeChest` (`classes.ts`) |
| Le nom d'un lieu à machine (chaudron, puits, roue) | `landmarks.ts` |
| Une couleur de la palette | sa variable dans `style.css` |
| Une variable d'environnement | `config.ts` et le tableau du README ; `.env.example` et `compose.prod.yaml` si la production s'en sert |
| Un appel à Eternaltwin | `eternaltwin.ts`, seul à lui parler ; au nom d'un joueur, par `asMember.ts` |
| Ce qui ne sert qu'au développement | `server/src/dev` et `client/src/dev`, absents de la production |

`test/architecture.test.ts` refuse les cycles, les imports vers une couche interdite, une seconde écriture d'une table partagée, un appel vers l'extérieur hors de `eternaltwin.ts`, les copies de ces règles et les exports inutiles.

## Contraintes à respecter

- **Parties en cours** : `plays.config` est rejoué. Changer une règle impose d'augmenter `RULES_VERSION` et de clore ou convertir les parties en cours : la version est notée, mais le moteur ne connaît que les règles actuelles.
- **Migrations** : une migration publiée ne se modifie plus ; leurs noms sont en base.
- **Contrats externes** : adresses `/api/*`, nom et forme du cookie, variables d'environnement, `Jouer.bat` et `Jouer.command`, `npm run moderator`.
- **Fidélité** : textes, valeurs et tirages viennent de l'archive de Motion Twin. Les graines des tirages (`seeded`) font partie des règles : les changer change le jeu.
