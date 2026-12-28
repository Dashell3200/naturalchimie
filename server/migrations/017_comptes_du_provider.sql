-- Neither is read any more: Eternaltwin holds the address, and `moderator` replaced the role.
ALTER TABLE users DROP COLUMN email, DROP COLUMN role;

-- Lets the player write on the forum of Eternaltwin from the game. Encrypted: see playerTokens.ts.
ALTER TABLE identities ADD COLUMN access_token text;
