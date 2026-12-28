-- Étape 3, seconde partie : quêtes et dialogues.

-- Les nouveaux joueurs commencent dans le grenier d'Altus, comme dans le jeu d'origine.
ALTER TABLE players ALTER COLUMN place_id SET DEFAULT 'grenie';

CREATE TABLE quests_done (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  quest text NOT NULL,
  times integer NOT NULL DEFAULT 1 CHECK (times > 0),
  -- Dernier jour où la quête a été terminée, pour celles qui reviennent chaque jour.
  last_day date NOT NULL,
  PRIMARY KEY (user_id, quest)
);

CREATE TABLE player_quests (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  quest text NOT NULL,
  -- Une seule quête avance à la fois ; les autres sont en pause.
  current boolean NOT NULL,
  -- Étapes franchies, objets mis de côté et compteurs : voir Progress dans src/server/quests.ts.
  progress jsonb NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, quest)
);
CREATE UNIQUE INDEX one_current_quest ON player_quests (user_id) WHERE current;

-- Dialogue en cours, avec la réplique affichée.
CREATE TABLE conversations (
  user_id bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  dialog text NOT NULL,
  phase text NOT NULL
);

ALTER TABLE plays
  -- Quête et étape pour lesquelles la partie est jouée.
  ADD COLUMN quest text,
  ADD COLUMN quest_goal smallint,
  -- Ce que la partie a apporté à la quête.
  ADD COLUMN quest_report jsonb;

-- Les joueurs déjà inscrits ont commencé sans le prologue : il compte comme terminé.
INSERT INTO quests_done (user_id, quest, last_day)
  SELECT user_id, quest, current_date FROM players, unnest(ARRAY['first', 'bours', 'grim', 'siflex']) AS quest;
INSERT INTO quests_done (user_id, quest, last_day)
  SELECT user_id, 'schoo', current_date FROM players WHERE school <> 'gu' OR schools_left > 0;
INSERT INTO belongings (user_id, item)
  SELECT user_id, item FROM players, unnest(ARRAY['goplay', 'welcom', 'book', 'papote', 'siflex']) AS item
  ON CONFLICT DO NOTHING;
