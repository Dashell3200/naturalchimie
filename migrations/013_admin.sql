-- Mode admin des essais : le joueur ne manque jamais de rien.
ALTER TABLE players ADD COLUMN admin boolean NOT NULL DEFAULT false;
