-- Chaque joueur choisit son personnage une fois. Jusque-là, il garde celui tiré au hasard à l'inscription.
ALTER TABLE players ADD COLUMN face_chosen boolean NOT NULL DEFAULT false;
