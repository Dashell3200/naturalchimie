-- The whole database, as it was when the game first went online. Later changes come in files of their own.

-- Accounts ------------------------------------------------------------------------------------------

CREATE TABLE users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username text NOT NULL CHECK (username ~ '^[A-Za-z0-9_-]{3,20}$'),
  moderator boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_username_key ON users (lower(username));

CREATE TABLE identities (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  provider text NOT NULL,
  subject text NOT NULL,
  -- Development only.
  password_hash text,
  -- Lets the game act for the player on Eternaltwin. Encrypted: see playerTokens.ts.
  access_token text,
  -- The provider must hear of the counters changed since then.
  statistics_sent_at timestamptz,
  PRIMARY KEY (provider, subject),
  UNIQUE (user_id, provider),
  CHECK ((provider = 'password') = (password_hash IS NOT NULL))
);

CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

-- Players -------------------------------------------------------------------------------------------

CREATE TABLE players (
  user_id bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  -- Everyone starts in the attic of Altus.
  place_id text NOT NULL DEFAULT 'grenie',
  grade integer NOT NULL DEFAULT 0 CHECK (grade >= 0),
  xp integer NOT NULL DEFAULT 0 CHECK (xp >= 0),
  gold integer NOT NULL DEFAULT 0 CHECK (gold >= 0),
  tokens integer NOT NULL CHECK (tokens >= 0),
  tokens_refilled_on date NOT NULL,
  -- Moves left.
  energy smallint NOT NULL DEFAULT 3 CHECK (energy >= 0),
  belt_size smallint NOT NULL DEFAULT 1 CHECK (belt_size BETWEEN 0 AND 4),
  -- Recipes offered with a new grade, until the player chooses.
  grade_choice text[],
  -- Plays finished since a quest last started or ended.
  idle_plays integer NOT NULL DEFAULT 0,
  -- A play or a brew is doubled only once.
  last_brew jsonb,
  keeper_away_until timestamptz,
  -- Drawn at random until the player chooses, once.
  face integer[] NOT NULL DEFAULT array_fill(0, ARRAY[27]) CHECK (array_length(face, 1) = 27),
  face_chosen boolean NOT NULL DEFAULT false,
  -- 'gu' is the Guild: no school yet.
  school text NOT NULL DEFAULT 'gu' CHECK (school IN ('gu', 'ap', 'jz', 'gm', 'sk')),
  -- Each departure costs more than the last.
  schools_left smallint NOT NULL DEFAULT 0 CHECK (schools_left >= 0),
  left_school_week integer,
  -- Leaving one's class during a race imposes a delay.
  no_class_until timestamptz,
  -- The title shown, like 'quest:15'.
  title text,
  dedication text,
  sponsor_id bigint REFERENCES users ON DELETE SET NULL,
  muted_until timestamptz,
  -- Trials: the player never lacks anything.
  admin boolean NOT NULL DEFAULT false
);
CREATE INDEX players_sponsor ON players (sponsor_id) WHERE sponsor_id IS NOT NULL;

CREATE TABLE player_effects (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  effect text NOT NULL,
  expires_at timestamptz NOT NULL,
  -- Worn as long as the effect lasts.
  face integer[] NOT NULL,
  PRIMARY KEY (user_id, effect)
);

CREATE TABLE reputations (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  school text NOT NULL CHECK (school IN ('gu', 'ap', 'jz', 'gm', 'sk')),
  -- May be negative: a school can distrust the player.
  points integer NOT NULL,
  PRIMARY KEY (user_id, school)
);

-- What titles count: see data/titles.json.
CREATE TABLE counters (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  counter text NOT NULL,
  value integer NOT NULL CHECK (value > 0),
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, counter)
);

CREATE TABLE visited_places (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  place_id text NOT NULL,
  PRIMARY KEY (user_id, place_id)
);

-- Souvenirs with the Christmas Poum: one for each look and Christmas.
CREATE TABLE christmas_photos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  -- The year in which the feast begins.
  year integer NOT NULL,
  face integer[] NOT NULL,
  -- The whole drawing, with the uniform of that day.
  avatar text NOT NULL,
  taken_at timestamptz NOT NULL DEFAULT now(),
  -- The day it made the front page.
  won_on date UNIQUE,
  UNIQUE (user_id, year, face)
);

-- Possessions ---------------------------------------------------------------------------------------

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

-- One line for each gain or expense. Their sum always gives the player's quantities.
CREATE TABLE ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  item text NOT NULL,
  delta integer NOT NULL CHECK (delta <> 0),
  cause text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ledger_user_idx ON ledger (user_id, id);

-- Collection, teleporters, pockets: the player has them or not.
CREATE TABLE belongings (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  item text NOT NULL,
  -- The last use of a teleporter.
  used_at timestamptz,
  PRIMARY KEY (user_id, item)
);

-- Today's purchases, for what is sold in limited quantity.
CREATE TABLE purchases (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  merchant text NOT NULL,
  product text NOT NULL,
  day date NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (user_id, merchant, product, day)
);

-- Won while away, through one's class or the cup: received on the next visit.
CREATE TABLE gifts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  cause text NOT NULL,
  gift jsonb NOT NULL
);
CREATE INDEX gifts_user ON gifts (user_id);

CREATE TABLE player_recipes (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  recipe text NOT NULL,
  -- False for a recipe made by luck, which is not in the grimoire.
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

-- Plays ---------------------------------------------------------------------------------------------

CREATE TABLE plays (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  place_id text NOT NULL,
  rules_version integer NOT NULL,
  config jsonb NOT NULL,
  seed text NOT NULL,
  -- Moves, choices and items taken from the belt, in order.
  actions text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'finished', 'abandoned')),
  score integer,
  level integer,
  gains jsonb,
  doubled boolean NOT NULL DEFAULT false,
  -- The quest and the goal it is played for, then what it brought them.
  quest text,
  quest_goal smallint,
  quest_report jsonb,
  -- The week of the cup and the school it counts for.
  cup_week integer,
  cup_school text,
  -- The score to beat, set by the goldsmith.
  gold_score integer,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  CHECK ((status = 'finished') = (score IS NOT NULL)),
  CHECK ((status = 'active') = (ended_at IS NULL))
);
-- One play at a time.
CREATE UNIQUE INDEX plays_one_active ON plays (user_id) WHERE status = 'active';
CREATE INDEX plays_user_score_idx ON plays (user_id, score DESC) WHERE status = 'finished';
CREATE INDEX plays_cup ON plays (cup_week) WHERE cup_week IS NOT NULL;
CREATE INDEX plays_ended ON plays (ended_at) WHERE status = 'finished';

-- Weeks of the cup already counted. Each trophy names the school that holds it for the next week.
CREATE TABLE cups (
  week integer PRIMARY KEY,
  place_id text NOT NULL,
  winners jsonb NOT NULL
);

-- Quests --------------------------------------------------------------------------------------------

CREATE TABLE player_quests (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  quest text NOT NULL,
  -- Only one advances at a time, the others wait.
  current boolean NOT NULL,
  -- Goals reached, items set aside and counts: see Progress in quests.ts.
  progress jsonb NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, quest)
);
CREATE UNIQUE INDEX one_current_quest ON player_quests (user_id) WHERE current;

CREATE TABLE quests_done (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  quest text NOT NULL,
  times integer NOT NULL DEFAULT 1 CHECK (times > 0),
  -- For the quests that come back every day.
  last_day date NOT NULL,
  PRIMARY KEY (user_id, quest)
);

-- The dialog under way, and the line on screen.
CREATE TABLE conversations (
  user_id bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  dialog text NOT NULL,
  phase text NOT NULL
);

-- Classes: groups of players of one school ----------------------------------------------------------

CREATE TABLE classes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  school text NOT NULL,
  presentation text NOT NULL DEFAULT '',
  -- Earned by finishing a race among the first ten.
  grade integer NOT NULL DEFAULT 0 CHECK (grade >= 0),
  recruiting boolean NOT NULL DEFAULT true,
  -- The kubors of the common chest.
  gold bigint NOT NULL DEFAULT 0 CHECK (gold >= 0),
  guild_reputation integer NOT NULL DEFAULT 0 CHECK (guild_reputation >= 0),
  school_reputation integer NOT NULL DEFAULT 0 CHECK (school_reputation >= 0),
  victories integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX classes_name ON classes (lower(name));

CREATE TABLE class_members (
  user_id bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  class_id bigint NOT NULL REFERENCES classes ON DELETE CASCADE,
  -- See RIGHTS in classRights.ts.
  rights text[] NOT NULL DEFAULT '{}',
  joined_at timestamptz NOT NULL
);
CREATE INDEX class_members_class ON class_members (class_id);

-- One at a time. Once refused, it stays until the player closes it and takes their kubors back.
CREATE TABLE class_applications (
  user_id bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  -- Empty once the class is dissolved.
  class_id bigint REFERENCES classes ON DELETE SET NULL,
  refused boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL
);
CREATE INDEX class_applications_class ON class_applications (class_id);

CREATE TABLE class_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  class_id bigint NOT NULL REFERENCES classes ON DELETE CASCADE,
  -- The author, empty once their account is deleted.
  user_id bigint REFERENCES users ON DELETE SET NULL,
  kind text NOT NULL,
  -- The player concerned, when it is not the author.
  target_id bigint REFERENCES users ON DELETE SET NULL,
  gold bigint,
  details jsonb,
  created_at timestamptz NOT NULL
);
CREATE INDEX class_log_class ON class_log (class_id, id DESC);

-- The chest: rewards to hand out, and actions to share until the end of the race.
CREATE TABLE class_items (
  class_id bigint NOT NULL REFERENCES classes ON DELETE CASCADE,
  item text NOT NULL,
  quantity integer NOT NULL CHECK (quantity >= 0),
  PRIMARY KEY (class_id, item)
);

-- Races already counted, with the rank of each school.
CREATE TABLE races (
  season integer PRIMARY KEY,
  school_ranks jsonb NOT NULL
);

-- One line for each class and race. Wheels are spent during the truce that follows.
CREATE TABLE class_races (
  class_id bigint NOT NULL REFERENCES classes ON DELETE CASCADE,
  season integer NOT NULL,
  school text NOT NULL,
  -- Objectives completed.
  level integer NOT NULL DEFAULT 0,
  needs jsonb NOT NULL,
  objective_since timestamptz NOT NULL,
  last_completed_at timestamptz,
  school_points integer NOT NULL DEFAULT 0,
  wheels integer NOT NULL DEFAULT 0 CHECK (wheels >= 0),
  -- Knowledge points to spend, and all those ever earned.
  knowledge_points integer NOT NULL DEFAULT 0 CHECK (knowledge_points >= 0),
  knowledge_earned integer NOT NULL DEFAULT 0,
  knowledge jsonb NOT NULL DEFAULT '{}',
  spied text,
  jokers integer NOT NULL DEFAULT 0 CHECK (jokers >= 0),
  jokers_bought integer NOT NULL DEFAULT 0,
  -- The objective during which each special action served, today's teleporters, points before the next wheel.
  used jsonb NOT NULL DEFAULT '{}',
  rank integer,
  PRIMARY KEY (class_id, season)
);
CREATE INDEX class_races_season ON class_races (season);

-- A member who joined on the way is rewarded only for an objective they lived through whole.
CREATE TABLE class_objectives (
  class_id bigint NOT NULL REFERENCES classes ON DELETE CASCADE,
  season integer NOT NULL,
  level integer NOT NULL,
  started_at timestamptz NOT NULL,
  completed_at timestamptz NOT NULL,
  PRIMARY KEY (class_id, season, level)
);

-- Community -----------------------------------------------------------------------------------------

CREATE TABLE contacts (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  contact_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, contact_id)
);

CREATE TABLE player_blocks (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  blocked_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  PRIMARY KEY (user_id, blocked_id)
);

-- What the game writes to the player. Messages between players are on Eternaltwin.
CREATE TABLE letters (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  -- Keys that the browser translates: see letters.ts.
  told jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  archived boolean NOT NULL DEFAULT false
);
CREATE INDEX letters_inbox ON letters (user_id, id DESC);

CREATE TABLE topics (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- 'general', a school, or 'class' with the class beside it.
  forum text NOT NULL,
  class_id bigint REFERENCES classes ON DELETE CASCADE,
  title text NOT NULL,
  pinned boolean NOT NULL DEFAULT false,
  locked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_post_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((forum = 'class') = (class_id IS NOT NULL))
);
CREATE INDEX topics_list ON topics (forum, class_id, pinned DESC, last_post_at DESC);

CREATE TABLE posts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  topic_id bigint NOT NULL REFERENCES topics ON DELETE CASCADE,
  user_id bigint REFERENCES users ON DELETE SET NULL,
  body text NOT NULL,
  color text,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- The text is no longer shown, but its place stays.
  removed_by text CHECK (removed_by IN ('author', 'moderator'))
);
CREATE INDEX posts_topic ON posts (topic_id, id);
CREATE INDEX posts_user ON posts (user_id);

-- The last reading of a topic, or of a whole forum at once.
CREATE TABLE topic_reads (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  topic_id bigint NOT NULL REFERENCES topics ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, topic_id)
);
CREATE TABLE forum_reads (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  forum text NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, forum)
);

-- Smileys in stock and inks.
CREATE TABLE forum_perks (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('smiley', 'color')),
  name text NOT NULL,
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  expires_at timestamptz,
  PRIMARY KEY (user_id, kind, name)
);

CREATE TABLE reports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reporter_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  post_id bigint NOT NULL REFERENCES posts ON DELETE CASCADE,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  UNIQUE (reporter_id, post_id)
);

-- The players' articles and classified ads.
CREATE TABLE press (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  -- An ad in the name of a class, paid from its chest.
  class_id bigint REFERENCES classes ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('article', 'ad')),
  rubric integer,
  title text NOT NULL DEFAULT '',
  body text NOT NULL,
  days integer,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'accepted', 'refused', 'published')),
  -- A key that the browser translates, with the moderator's note.
  refusal jsonb,
  submitted_at timestamptz,
  decided_at timestamptz,
  published_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'article') = (rubric IS NOT NULL)),
  CHECK ((kind = 'ad') = (days IS NOT NULL))
);
CREATE INDEX press_user ON press (user_id);
CREATE INDEX press_queue ON press (kind, status, decided_at);

-- The days whose newspaper is already composed.
CREATE TABLE editions (day date PRIMARY KEY);
