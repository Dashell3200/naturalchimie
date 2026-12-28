-- Étape 3 : écoles, réputation, déplacements et boutiques.

ALTER TABLE players
  -- « gu » est la Guilde : le joueur n'a pas encore d'école.
  ADD COLUMN school text NOT NULL DEFAULT 'gu' CHECK (school IN ('gu', 'ap', 'jz', 'gm', 'sk')),
  -- Nombre d'écoles quittées : chaque départ coûte plus cher.
  ADD COLUMN schools_left smallint NOT NULL DEFAULT 0 CHECK (schools_left >= 0),
  -- Points de déplacement.
  ADD COLUMN energy smallint NOT NULL DEFAULT 3 CHECK (energy >= 0);

CREATE TABLE reputations (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  school text NOT NULL CHECK (school IN ('gu', 'ap', 'jz', 'gm', 'sk')),
  -- Peut être négatif : une école peut se méfier du joueur.
  points integer NOT NULL,
  PRIMARY KEY (user_id, school)
);

-- Objets de collection, téléporteurs et poches achetées : le joueur les a ou ne les a pas.
CREATE TABLE belongings (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  item text NOT NULL,
  -- Dernière utilisation d'un téléporteur.
  used_at timestamptz,
  PRIMARY KEY (user_id, item)
);

-- Achats du jour, pour les articles en quantité limitée.
CREATE TABLE purchases (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  merchant text NOT NULL,
  product text NOT NULL,
  day date NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (user_id, merchant, product, day)
);
