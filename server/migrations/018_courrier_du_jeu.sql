-- Private messages are the threads of Eternaltwin now. The old ones are erased, with their reports, and
-- so are the letters written before the game had keys for its texts: only their French was kept.
DELETE FROM reports WHERE message_id IS NOT NULL;
ALTER TABLE reports DROP COLUMN message_id, ALTER COLUMN post_id SET NOT NULL;

DELETE FROM messages WHERE told IS NULL OR recipient_deleted OR recipient_id IS NULL;
ALTER TABLE messages
  DROP COLUMN from_game, DROP COLUMN sender_id, DROP COLUMN subject, DROP COLUMN body,
  DROP COLUMN sender_deleted, DROP COLUMN recipient_deleted, DROP COLUMN archived,
  DROP CONSTRAINT messages_recipient_id_fkey,
  ALTER COLUMN told SET NOT NULL;
ALTER TABLE messages RENAME TO letters;
ALTER TABLE letters RENAME COLUMN recipient_id TO user_id;
ALTER TABLE letters RENAME CONSTRAINT messages_pkey TO letters_pkey;
ALTER TABLE letters ALTER COLUMN user_id SET NOT NULL, ADD FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
CREATE INDEX letters_inbox ON letters (user_id, id DESC);

UPDATE press SET refusal = NULL WHERE jsonb_typeof(refusal) = 'string';
