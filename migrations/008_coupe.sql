-- La Coupe des écoles, l'aurificateur et le journal.

-- Semaines finies et comptées. Chaque trophée y nomme l'école qui le détient toute la semaine suivante.
CREATE TABLE cups (
  week integer PRIMARY KEY,
  place_id text NOT NULL,
  winners jsonb NOT NULL
);

ALTER TABLE plays
  -- Semaine de coupe et école pour laquelle la partie compte.
  ADD COLUMN cup_week integer,
  ADD COLUMN cup_school text,
  -- Score à battre donné par l'aurificateur.
  ADD COLUMN gold_score integer;
CREATE INDEX plays_cup ON plays (cup_week) WHERE cup_week IS NOT NULL;
CREATE INDEX plays_ended ON plays (ended_at) WHERE status = 'finished';

ALTER TABLE players ADD COLUMN left_school_week integer;

-- La coupe donne aussi des cadeaux.
ALTER TABLE class_gifts RENAME TO gifts;
ALTER INDEX class_gifts_user RENAME TO gifts_user;
