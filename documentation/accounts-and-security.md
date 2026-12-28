# Accounts and security

## Signing in

In production, [Eternaltwin](https://eternaltwin.org) is the only way in, through OAuth 2.0: one account for all its games. It also deals with throwaway accounts, deletions and sanctions.

1. The player leaves for Eternaltwin with a random, single-use value, which must come back unchanged within 15 minutes.
2. Eternaltwin confirms who they are. The game links its account to the member's identifier, never to their name, which can change.
3. The game opens its own session, for 30 days, in a cookie that scripts cannot read. The database only stores a fingerprint of it.

Eternaltwin tells the game about its members. When access is withdrawn or an account is suspended or deleted, the sessions close. When a name changes, the game follows.

Usernames and passwords exist for development only. That code is left out of the production images, and the server refuses to start in production with it switched on.

## Acting for a player

Reading messages or writing on the forum requires the player's permission. They may refuse any of these rights and still play: only the page concerned then offers to sign in again.

The resulting access token lasts 90 days and cannot be renewed. It never leaves the server and is stored encrypted, bound to its player, with a key derived from the application's secret: a copy of the database alone reveals nothing. It is erased as soon as Eternaltwin refuses it.

## Protections

- **Cheating**: the server replays every play and decides every reward.
- **Requests**: each one is checked against a strict description, must come from the site itself, and is limited in number, more tightly for sign-in and writing.
- **Pages**: they may load nothing but the game's own files, and run no inline script.
- **Players' texts**: Eternaltwin sends them as HTML. The browser takes them apart and redraws only the few known marks, so no foreign HTML enters the page.
- **Visitor's address**: only the declared proxy is trusted to state it.
- **Privacy**: the game stores no e-mail address. Players can export their data and delete their game account.
