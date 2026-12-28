-- Étape 2 : gains, inventaire, ceinture, chaudron et grimoire.

ALTER TABLE players
  ADD COLUMN belt_size smallint NOT NULL DEFAULT 1 CHECK (belt_size BETWEEN 0 AND 4),
  -- Recettes proposées au passage de niveau, tant que le joueur n'a pas choisi.
  ADD COLUMN grade_choice text[],
  ADD COLUMN keeper_away_until timestamptz,
  ADD COLUMN face integer[] NOT NULL DEFAULT array_fill(0, ARRAY[27]) CHECK (array_length(face, 1) = 27);

CREATE TABLE inventory_items (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  item text NOT NULL,
  quantity integer NOT NULL CHECK (quantity >= 0),
  PRIMARY KEY (user_id, item)
);

CREATE TABLE belt_slots (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 3),
  item text NOT NULL,
  PRIMARY KEY (user_id, position)
);

CREATE TABLE player_recipes (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  recipe text NOT NULL,
  -- Faux pour une recette réussie par chance, sans être dans le grimoire.
  known boolean NOT NULL DEFAULT false,
  uses integer NOT NULL DEFAULT 0 CHECK (uses >= 0),
  PRIMARY KEY (user_id, recipe)
);

CREATE TABLE recipe_ranks (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  category text NOT NULL,
  points integer NOT NULL DEFAULT 0 CHECK (points >= 0),
  PRIMARY KEY (user_id, category)
);

CREATE TABLE player_effects (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  effect text NOT NULL,
  expires_at timestamptz NOT NULL,
  -- Apparence temporaire portée pendant l'effet.
  face integer[] NOT NULL,
  PRIMARY KEY (user_id, effect)
);

-- Smileys en stock et couleurs d'écriture, utilisés par le forum (étape 5).
CREATE TABLE forum_perks (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('smiley', 'color')),
  name text NOT NULL,
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  expires_at timestamptz,
  PRIMARY KEY (user_id, kind, name)
);

-- Une ligne par gain ou dépense. La somme des lignes redonne toujours les quantités du joueur.
CREATE TABLE ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  item text NOT NULL,
  delta integer NOT NULL CHECK (delta <> 0),
  cause text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ledger_user_idx ON ledger (user_id, id);

-- Un coup, un choix ou un objet sorti de la ceinture : tout est une action.
ALTER TABLE plays RENAME COLUMN drops TO actions;
ALTER TABLE plays ADD COLUMN gains jsonb;

-- Les règles changent : les parties en cours sont arrêtées et leur pyram rendu.
UPDATE players SET tokens = tokens + 1 WHERE user_id IN (SELECT user_id FROM plays WHERE status = 'active');
UPDATE plays SET status = 'abandoned', ended_at = now() WHERE status = 'active';

-- Les comptes déjà créés reçoivent la même dotation que les nouveaux.
INSERT INTO inventory_items (user_id, item, quantity)
  SELECT user_id, item, 2 FROM players, unnest(ARRAY['Elt(0)', 'Elt(1)', 'Elt(3)']) AS item;
INSERT INTO player_recipes (user_id, recipe, known) SELECT user_id, 'feuila', true FROM players;
INSERT INTO ledger (user_id, item, delta, cause) SELECT user_id, item, quantity, 'welcome' FROM inventory_items;
INSERT INTO ledger (user_id, item, delta, cause) SELECT user_id, 'tokens', tokens, 'opening' FROM players WHERE tokens > 0;
