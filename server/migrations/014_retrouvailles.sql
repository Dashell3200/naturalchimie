-- Ce qui restait des sources d'origine : rappels de Chouettex, contacts, archives de messages, discussions lues.

-- Parties finies depuis le début ou la fin d'une quête.
ALTER TABLE players ADD COLUMN idle_plays integer NOT NULL DEFAULT 0;

CREATE TABLE contacts (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  contact_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, contact_id)
);

ALTER TABLE messages ADD COLUMN archived boolean NOT NULL DEFAULT false;

-- Dernière lecture d'une discussion, ou de tout un forum d'un coup.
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
