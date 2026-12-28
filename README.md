# Naturalchimie

A non-commercial browser remake of *Naturalchimie 2*, the alchemy puzzle game published by Motion Twin in 2010. Combine elements, brew recipes, explore the kingdom, join a school and complete quests. The interface is available in ten languages; the long stories are still in French.

This is a fan project, written largely with the help of AI and provided as is, without warranty.

## Quick start

You need [Node.js](https://nodejs.org) 24.

```sh
npm ci
npm run play
```

The game opens in your browser, with its own local database and nothing to configure. Create an account with any username and password.

## Development

You need Node.js 24 and PostgreSQL 16 or later.

```sh
npm ci
cp .env.example .env    # then fill in DATABASE_URL
npm run dev:server      # API, on port 3001
npm run dev:client      # site, on http://localhost:3000
```

Run every check (types, tests, build) with a PostgreSQL server the tests may create databases on:

```sh
TEST_DATABASE_URL=postgres://postgres:password@localhost/postgres npm run verify
```

| Folder | Content |
| --- | --- |
| `source/client` | React and PixiJS interface, served by nginx |
| `source/server` | Fastify API, PostgreSQL migrations |
| `source/common` | Puzzle engine and API contract, shared by both |
| `test`, `tools` | Tests; local launcher and asset converters |

In production, players sign in with [Eternaltwin](https://eternaltwin.org) (OAuth 2.0).

## Documentation

[Architecture](documentation/architecture.md) · [Accounts and security](documentation/accounts-and-security.md) · [Community](documentation/community.md) · [Languages](documentation/languages.md) · [Game rules](documentation/game-rules.md) · [Installation](documentation/installation.md) · [Assets](documentation/assets.md) · [Images to translate](documentation/images-to-translate.md)

## License

[CC BY-NC-SA 4.0](LICENSE.md), like the original game by Motion Twin. The licence of the music is unknown: ask its author before putting the game online (see its [credits](source/client/public/music/CREDITS.md)).
