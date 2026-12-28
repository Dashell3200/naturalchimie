-- Étape 4, première partie : les classes, des groupes de joueurs d'une même école.

CREATE TABLE classes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  school text NOT NULL,
  presentation text NOT NULL DEFAULT '',
  -- Points gagnés en finissant parmi les dix premières d'une lutte.
  grade integer NOT NULL DEFAULT 0 CHECK (grade >= 0),
  recruiting boolean NOT NULL DEFAULT true,
  -- Kubors du coffre commun.
  gold bigint NOT NULL DEFAULT 0 CHECK (gold >= 0),
  created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX classes_name ON classes (lower(name));

CREATE TABLE class_members (
  user_id bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  class_id bigint NOT NULL REFERENCES classes ON DELETE CASCADE,
  -- Droits du membre : voir RIGHTS dans src/classRights.ts.
  rights text[] NOT NULL DEFAULT '{}',
  joined_at timestamptz NOT NULL
);
CREATE INDEX class_members_class ON class_members (class_id);

-- Une seule candidature à la fois. Refusée, elle reste jusqu'à ce que le joueur la ferme et reprenne ses kubors.
CREATE TABLE class_applications (
  user_id bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  -- Sans classe quand elle a été dissoute.
  class_id bigint REFERENCES classes ON DELETE SET NULL,
  refused boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL
);
CREATE INDEX class_applications_class ON class_applications (class_id);

CREATE TABLE class_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  class_id bigint NOT NULL REFERENCES classes ON DELETE CASCADE,
  -- Auteur, ou rien s'il a supprimé son compte.
  user_id bigint REFERENCES users ON DELETE SET NULL,
  kind text NOT NULL,
  -- Joueur concerné par l'action, quand ce n'est pas l'auteur.
  target_id bigint REFERENCES users ON DELETE SET NULL,
  gold bigint,
  created_at timestamptz NOT NULL
);
CREATE INDEX class_log_class ON class_log (class_id, id DESC);

-- Quitter sa classe pendant une lutte impose un délai.
ALTER TABLE players ADD COLUMN no_class_until timestamptz;
