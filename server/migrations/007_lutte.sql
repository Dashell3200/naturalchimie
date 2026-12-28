-- Étape 4, second volet : la lutte des classes.

-- Luttes finies et comptées, avec le rang de chaque école.
CREATE TABLE races (
  season integer PRIMARY KEY,
  school_ranks jsonb NOT NULL
);

-- Une ligne par classe et par lutte. Les rouages se dépensent pendant la trêve qui suit.
CREATE TABLE class_races (
  class_id bigint NOT NULL REFERENCES classes ON DELETE CASCADE,
  season integer NOT NULL,
  school text NOT NULL,
  -- Objectifs accomplis.
  level integer NOT NULL DEFAULT 0,
  needs jsonb NOT NULL,
  objective_since timestamptz NOT NULL,
  last_completed_at timestamptz,
  school_points integer NOT NULL DEFAULT 0,
  wheels integer NOT NULL DEFAULT 0 CHECK (wheels >= 0),
  -- Points de savoir à dépenser, et tous ceux obtenus.
  knowledge_points integer NOT NULL DEFAULT 0 CHECK (knowledge_points >= 0),
  knowledge_earned integer NOT NULL DEFAULT 0,
  knowledge jsonb NOT NULL DEFAULT '{}',
  spied text,
  jokers integer NOT NULL DEFAULT 0 CHECK (jokers >= 0),
  jokers_bought integer NOT NULL DEFAULT 0,
  -- Objectif pendant lequel chaque action spéciale a servi, téléporteurs du jour, points avant le prochain rouage.
  used jsonb NOT NULL DEFAULT '{}',
  rank integer,
  PRIMARY KEY (class_id, season)
);
CREATE INDEX class_races_season ON class_races (season);

-- Objectifs accomplis : un membre arrivé en cours de route doit en avoir vécu un entier pour être récompensé.
CREATE TABLE class_objectives (
  class_id bigint NOT NULL REFERENCES classes ON DELETE CASCADE,
  season integer NOT NULL,
  level integer NOT NULL,
  started_at timestamptz NOT NULL,
  completed_at timestamptz NOT NULL,
  PRIMARY KEY (class_id, season, level)
);

-- Objets du coffre : récompenses à distribuer, et actions à partager jusqu'à la fin de la lutte.
CREATE TABLE class_items (
  class_id bigint NOT NULL REFERENCES classes ON DELETE CASCADE,
  item text NOT NULL,
  quantity integer NOT NULL CHECK (quantity >= 0),
  PRIMARY KEY (class_id, item)
);

ALTER TABLE classes
  ADD COLUMN guild_reputation integer NOT NULL DEFAULT 0 CHECK (guild_reputation >= 0),
  ADD COLUMN school_reputation integer NOT NULL DEFAULT 0 CHECK (school_reputation >= 0),
  ADD COLUMN victories integer NOT NULL DEFAULT 0;
ALTER TABLE class_log ADD COLUMN details jsonb;

-- Gains obtenus par la classe : chacun les reçoit à sa prochaine visite.
CREATE TABLE class_gifts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  cause text NOT NULL,
  gift jsonb NOT NULL
);
CREATE INDEX class_gifts_user ON class_gifts (user_id);

-- Une partie ou une recette ne se double qu'une fois.
ALTER TABLE plays ADD COLUMN doubled boolean NOT NULL DEFAULT false;
ALTER TABLE players ADD COLUMN last_brew jsonb;
