# Architecture

How the project is organised, and the ideas it rests on.

## Overview

```
 Browser                      Web server                 Game server              Database
┌──────────────────┐ pages  ┌──────────────┐   API    ┌───────────────────┐ SQL ┌────────────┐
│ React interface  │ <───── │ nginx        │ ───────> │ Node.js, Fastify  │ ──> │ PostgreSQL │
│ PixiJS puzzle    │ ─────> │              │          │ rules, accounts   │     └────────────┘
└──────────────────┘        └──────────────┘          └─────────┬─────────┘
                                                                │ sign-in, messages, forum
                                                      ┌─────────┴─────────┐
                                                      │ Eternaltwin       │
                                                      └───────────────────┘
```

Everything is written in TypeScript. The pages and the API share one address, so the browser never talks to another site.

## Three modules

| Module | Role | May depend on |
| --- | --- | --- |
| `client` | What the player sees: pages, puzzle, cauldron, texts and images | `common` |
| `server` | What is true: accounts, world rules, rewards, database | `common` |
| `common` | What both must agree on: puzzle engine, shape of the API's answers, limits | nothing |

They live in `source`. Each has its own dependencies: the server installs no display library, and the client knows nothing of the database. Beside them, `test` holds the tests and `tools` the local launcher and the converters of original files.

Inside a module, dependencies form layers and never loop. The puzzle engine is the innermost layer: it knows neither the screen, nor the clock, nor real randomness, so the same moves always give the same result.

## Inside the server

The server follows a light model-view-controller pattern. The pages belong to the client, so its views are only the few things the server draws itself.

| Folder | Role |
| --- | --- |
| `controllers` | Receive a request, find out who is asking, call the models and answer. Short queries that serve a single request stay there |
| `models` | The rules of the game and its data, by subject: player, world, quests, classes, community |
| `views` | The drawing of the players' characters |
| `core` | What the rest stands on: settings, database, calendar, randomness, link with Eternaltwin |
| `dev` | Accounts with a password, left out of production |

## Inside the client

| Folder | Role |
| --- | --- |
| `pages` | One screen each |
| `components` | What several pages show: menu, items, conversations, notices |
| `game`, `cauldron` | The two animated scenes |
| `core` | Navigation, languages, dates, requests to the server |
| `utils` | Small helpers without display |

On both sides, a folder only uses those below it: a page uses components, never the reverse.

## The server decides

The browser plays the puzzle by itself, for smooth animations, and sends the player's moves. The server replays them with the same engine and works out the score and the rewards. A score sent by a browser is never believed.

A play in progress is therefore stored as its settings, its random seed and its moves, never as a picture of the board.

## One owner for each fact

- Each kind of data has a single place allowed to change it: money, reputation, items, quests, sessions and so on.
- Every gain and every expense of money, experience and items is also written in a ledger, whose sum always equals the balance.
- A request locks its own player and never touches another. What someone else must receive waits as a gift, handed over on their next visit. This avoids both conflicts and deadlocks.
- Pages keep no copy of the game's state: they ask the server again after each action.

## One contract for the API

The shape of every answer is described once and used by both sides, so a mismatch is an error before the game even runs. Likewise, one declaration per request gives both the check of what the browser sends and its type.

## Time

The game day changes at midnight in Paris. All computations use UTC, and the Paris offset is applied only at the very end, to name a day or an hour. The offset depends on the date, so both clock changes are handled.

Daily draws (shops, newspaper, special places) come from a seed made of the date: everybody gets the same result, with nothing to store.

## Database

The database is described by numbered files, applied in order when the server starts. The first creates everything. Once a file has been released it is never edited: a change goes in a new one.

## Checks

One command checks the types, runs the tests against a real PostgreSQL database and builds the site. Some tests watch the architecture itself: layers, loops, single owners, routes open to visitors, missing or unused texts. A rule that matters is a rule a test can refuse.
