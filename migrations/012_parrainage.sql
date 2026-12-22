-- Joueur indiqué comme parrain à l'inscription.
ALTER TABLE players ADD COLUMN sponsor_id bigint REFERENCES users ON DELETE SET NULL;
CREATE INDEX players_sponsor ON players (sponsor_id) WHERE sponsor_id IS NOT NULL;
