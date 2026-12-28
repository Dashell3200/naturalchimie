# Installation

## Playing at home

`npm ci`, then `npm run play`. The game and its database run on your computer and nothing is put online.

- You get 50 tokens a day instead of 5, and an admin mode, under your character, to try everything.
- The first account created becomes a moderator the next time the game starts.
- `npm run play -- --network` opens the game to devices on the same Wi-Fi.
- Accounts are kept in the `naturalchimie-trial` folder of your home folder. Delete it to start afresh.

## On a server

You need Docker, PostgreSQL 16 or later, and an application declared on [Eternaltwin](https://eternaltwin.org) with:

- the callback address `https://example.org/api/auth/callback`;
- the events address `https://example.org/api/auth/events`;
- the rights `forum:write`, `messages:write` and `notifications:read`, without which nobody can sign in.

Copy `.env.example` to `.env`, which must never be shared, and fill in the public address, the Eternaltwin credentials and the database. Then, from the root of the project:

```sh
docker build -t naturalchimie-server -f source/server/Dockerfile .
docker build -t naturalchimie-client -f source/client/Dockerfile .
docker network create naturalchimie
docker run -d --restart unless-stopped --network naturalchimie --network-alias server --env-file .env -e TRUST_PROXY=1 naturalchimie-server
docker run -d --restart unless-stopped --network naturalchimie --env-file .env -p 3000:8080 naturalchimie-client
```

The database must be reachable from that network. Only the web server should be able to reach the game server.

Put an HTTPS proxy in front, and give its address or network in `TRUSTED_PROXY`. Otherwise all players look like a single visitor and share the same request limit.

## Settings

| Variable | Role | Default |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL database | required |
| `PUBLIC_ORIGIN` | Public address of the site. With `https`, cookies are only sent encrypted | `http://localhost:3000` |
| `ETERNALTWIN_URI`, `OAUTH_CLIENT_ID`, `OAUTH_CLIENT_SECRET` | The Eternaltwin server, and what identifies the game there | required in production |
| `ETERNALTWIN_API` | Eternaltwin's address for the server, if it differs from the browser's | `ETERNALTWIN_URI` |
| `ETERNALTWIN_FORUM` | The game's category in Eternaltwin's forum | `naturalchimie` |
| `TRUSTED_PROXY` | Address or network of the HTTPS proxy, for the web server | `127.0.0.1` |
| `TRUST_PROXY` | `1` when the game server is behind the web server | off |
| `HOST`, `PORT` | Address the game server listens on | `127.0.0.1`, `3001` |
| `DAILY_TOKENS` | Tokens given each day | `5` |
| `SEASON` | Forces a festival, such as `halow` for Halloween | by date |
| `LOG` | `0` to write nothing in the terminal | on |
| `PASSWORD_LOGIN` | `1` allows accounts with a password. Development only, refused in production | off |
| `ADMIN_MODE` | `1` opens the admin mode to every player. Never on a public site | off |

## Moderators

`npm run moderator -- <username>` appoints a moderator; add `remove` to take the role back.
