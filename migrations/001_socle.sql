CREATE TABLE users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username text NOT NULL CHECK (username ~ '^[A-Za-z0-9_-]{3,20}$'),
  email text NOT NULL,
  role text NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'moderator', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_username_key ON users (lower(username));
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE identities (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  provider text NOT NULL,
  subject text NOT NULL,
  password_hash text,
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

CREATE TABLE players (
  user_id bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  place_id text NOT NULL DEFAULT 'agoraa',
  grade integer NOT NULL DEFAULT 0 CHECK (grade >= 0),
  xp integer NOT NULL DEFAULT 0 CHECK (xp >= 0),
  gold integer NOT NULL DEFAULT 0 CHECK (gold >= 0),
  tokens integer NOT NULL CHECK (tokens >= 0),
  tokens_refilled_on date NOT NULL
);

CREATE TABLE plays (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  place_id text NOT NULL,
  rules_version integer NOT NULL,
  config jsonb NOT NULL,
  seed text NOT NULL,
  drops text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'finished', 'abandoned')),
  score integer,
  level integer,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  CHECK ((status = 'finished') = (score IS NOT NULL)),
  CHECK ((status = 'active') = (ended_at IS NULL))
);
-- Une seule partie en cours par joueur.
CREATE UNIQUE INDEX plays_one_active ON plays (user_id) WHERE status = 'active';
CREATE INDEX plays_user_score_idx ON plays (user_id, score DESC) WHERE status = 'finished';
