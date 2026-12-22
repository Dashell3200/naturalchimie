-- Titres, coiffeur et fête de Noël.

-- Compteurs des titres : voir src/data/titles.json.
CREATE TABLE counters (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  counter text NOT NULL,
  value integer NOT NULL CHECK (value > 0),
  PRIMARY KEY (user_id, counter)
);
CREATE TABLE visited_places (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  place_id text NOT NULL,
  PRIMARY KEY (user_id, place_id)
);
-- Titre affiché, comme « quest:15 ».
ALTER TABLE players ADD COLUMN title text;

-- Photos souvenirs avec le Poum Noël : une par apparence et par Noël.
CREATE TABLE christmas_photos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  -- Année où commence la fête.
  year integer NOT NULL,
  face integer[] NOT NULL,
  -- Dessin complet, avec l'uniforme du moment.
  avatar text NOT NULL,
  taken_at timestamptz NOT NULL DEFAULT now(),
  -- Jour où la photo a fait la une.
  won_on date UNIQUE,
  UNIQUE (user_id, year, face)
);
