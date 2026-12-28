# Architecture

Ce document décrit le code tel qu'il est. Les choix et leurs raisons sont dans [`adr/`](adr/), l'avancement du chantier dans [`suivi.md`](suivi.md).

## Vue d'ensemble

```
        navigateur                                   serveur Node.js                 PostgreSQL
┌──────────────────────────┐   JSON, cookie   ┌──────────────────────────┐   SQL   ┌────────────┐
│ src/client               │ ───────────────> │ src/server               │ ──────> │ migrations/│
│ React (pages), PixiJS    │                  │ Fastify, règles du monde │         └────────────┘
└────────────┬─────────────┘                  └────────────┬─────────────┘
             │              ┌───────────────┐              │
             └────────────> │ src/engine    │ <────────────┘   règles du puzzle, déterministes
             └────────────> │ src/*.ts      │ <────────────┘   contrat de l'API, limites, noms
             └────────────> │ src/data      │ <────────────┘   données converties de l'archive
                            └───────────────┘
```

Le serveur rejoue chaque partie avec le même moteur que le navigateur : le score et les gains ne viennent jamais du client.

| Dossier | Rôle | Peut importer |
| --- | --- | --- |
| `src/engine` | Règles du puzzle. Ni affichage, ni horloge, ni `Math.random` | lui-même |
| `src/*.ts` | Ce que les deux côtés partagent : contrat de l'API, limites, noms | `engine`, `data` |
| `src/server` | API, comptes, règles du monde, accès à la base | `engine`, partagé, `data` |
| `src/client` | Pages React, scènes PixiJS et canvas | `engine`, partagé, `data` |
| `tools` | Conversions de l'archive et lancement chez soi | tout, sauf `client` |

## Qui détient quel état

| État | Détenu par | Seul point de modification |
| --- | --- | --- |
| Kubors, pyrams, expérience, inventaire | `players`, `inventory_items` | `change` (`wallet.ts`), qui écrit aussi `ledger` |
| Réputation | `reputations` | `changeReputation` (`schools.ts`), qui écrit aussi `ledger` |
| Objets possédés ou non, drapeaux des dialogues | `belongings` | `belongings.ts` |
| Compteurs et titres | `counters` | `count` et `reach` (`counters.ts`) |
| Cadeaux en attente | `gifts` | `sendGift` (`gifts.ts`) puis `claimGifts` (`giftDelivery.ts`) |
| Smileys et encres du forum | `forum_perks` | `forumPerks.ts` |
| Partie en cours | `plays` : configuration, graine et actions | `plays.ts` ; l'état du plateau se recalcule |
| Quêtes | `player_quests`, `quests_done` | `quests.ts` |
| Session | `sessions` (empreinte du jeton), cookie `HttpOnly` | `auth.ts` |
| État des pages | Relu du serveur par `useApi` ; `Me` est tenu par `App` | `refresh`, passé aux pages |

Règle de concurrence : une requête verrouille **son** joueur (`asPlayer`) et ne touche jamais à celui d'un autre. Ce qui revient à un autre passe par `sendGift`, et lui est remis à sa prochaine visite.

## Où ajouter quoi

| Besoin | Endroit unique |
| --- | --- |
| Une route | `app.post(url, { schema }, (request) => asPlayer<Réponse>(request, …))`, schéma écrit avec `routes.ts` |
| Une réponse de l'API | son type dans `contract.ts`, importé des deux côtés |
| Une erreur montrée au joueur | `throw new HttpError(code, message)` |
| Un jour, une heure, une durée | `calendar.ts` (serveur), `dates.ts` (affichage) |
| Un tirage au hasard | `random.ts` ; avec `seeded` quand il vaut pour tout le royaume |
| Une action d'une page, son attente, son erreur | `useAct` ou `useAction`, `Loading`, `Failure` (`requests.tsx`) |
| Une limite vérifiée par un formulaire et par l'API | `limits.ts`, `community.ts` (textes) ou `classRules.ts` |
| Un texte de l'interface | `src/translation/<langue>/<domaine>.json`, dans les neuf langues, lu par `t` ou `<T>` (`client/i18n.tsx`) |
| Une langue | `LANGUAGES` (`client/language.ts`) et son dossier dans `src/translation` |
| Une date de fête | `seasonDates.ts`, avec la phrase du serveur ; `formatYearly` (`client/dates.ts`) l'écrit dans la langue du joueur |
| Le coffre d'une classe | `changeChest` (`classes.ts`) |
| Le nom d'un lieu à machine (chaudron, puits, roue) | `landmarks.ts` |
| Une couleur de la palette | sa variable dans `style.css` |
| Une variable d'environnement | `config.ts` |

`test/architecture.test.ts` refuse les cycles, les imports vers une couche interdite, une seconde écriture d'une table partagée, les copies de ces règles et les exports inutiles.

## Contraintes à respecter

- **Parties en cours** : `plays.config` est rejoué. Changer une règle impose d'augmenter `RULES_VERSION` et de clore ou convertir les parties en cours : la version est notée, mais le moteur ne connaît que les règles actuelles.
- **Migrations** : une migration publiée ne se modifie plus ; leurs noms sont en base.
- **Contrats externes** : adresses `/api/*`, nom et forme du cookie, variables d'environnement, `Jouer.bat` et `Jouer.command`, `npm run moderator`.
- **Fidélité** : textes, valeurs et tirages viennent de l'archive de Motion Twin. Les graines des tirages (`seeded`) font partie des règles : les changer change le jeu.
