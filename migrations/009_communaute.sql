-- Forums, messages privés, articles et petites annonces du journal.

ALTER TABLE users ADD COLUMN moderator boolean NOT NULL DEFAULT false;
ALTER TABLE players ADD COLUMN muted_until timestamptz;

CREATE TABLE messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Vrai pour un message écrit par le jeu. Sans auteur ni ce signe, le compte de l'auteur a été supprimé.
  from_game boolean NOT NULL DEFAULT false,
  sender_id bigint REFERENCES users ON DELETE SET NULL,
  recipient_id bigint REFERENCES users ON DELETE SET NULL,
  subject text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  sender_deleted boolean NOT NULL DEFAULT false,
  recipient_deleted boolean NOT NULL DEFAULT false
);
CREATE INDEX messages_inbox ON messages (recipient_id, id DESC) WHERE NOT recipient_deleted;
CREATE INDEX messages_sent ON messages (sender_id, id DESC) WHERE NOT sender_deleted;

-- Le joueur ne reçoit plus les messages de ceux qu'il bloque.
CREATE TABLE player_blocks (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  blocked_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  PRIMARY KEY (user_id, blocked_id)
);

CREATE TABLE topics (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- « general », une école, ou « class » avec la classe à côté.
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
  -- Le texte d'un message effacé n'est plus montré, mais sa place reste.
  removed_by text CHECK (removed_by IN ('author', 'moderator'))
);
CREATE INDEX posts_topic ON posts (topic_id, id);
CREATE INDEX posts_user ON posts (user_id);

CREATE TABLE reports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reporter_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  post_id bigint REFERENCES posts ON DELETE CASCADE,
  message_id bigint REFERENCES messages ON DELETE CASCADE,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CHECK (num_nonnulls(post_id, message_id) = 1),
  UNIQUE (reporter_id, post_id),
  UNIQUE (reporter_id, message_id)
);

-- Articles (« article ») et petites annonces (« ad ») des joueurs.
CREATE TABLE press (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  -- Annonce passée au nom d'une classe, et payée par son coffre.
  class_id bigint REFERENCES classes ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('article', 'ad')),
  rubric integer,
  title text NOT NULL DEFAULT '',
  body text NOT NULL,
  days integer,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'accepted', 'refused', 'published')),
  refusal text,
  submitted_at timestamptz,
  decided_at timestamptz,
  published_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'article') = (rubric IS NOT NULL)),
  CHECK ((kind = 'ad') = (days IS NOT NULL))
);
CREATE INDEX press_user ON press (user_id);
CREATE INDEX press_queue ON press (kind, status, decided_at);

-- Jours où le journal est déjà composé.
CREATE TABLE editions (day date PRIMARY KEY);
