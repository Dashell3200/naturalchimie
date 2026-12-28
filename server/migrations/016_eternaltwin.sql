-- Sign-in by Eternaltwin, which never gives the address of its members.
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;

-- What the provider must hear of again: the counters changed since the last sending.
ALTER TABLE counters ADD COLUMN changed_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE identities ADD COLUMN statistics_sent_at timestamptz;
