-- Le serveur n'enregistre plus de phrases, mais des clés que le navigateur traduit : { "say": "events.adRefused.body", "with": { … } }.
-- Ce qui a été écrit avant reste une phrase en français.

ALTER TABLE messages ALTER COLUMN subject DROP NOT NULL, ALTER COLUMN body DROP NOT NULL, ADD COLUMN told jsonb;
ALTER TABLE messages ADD CONSTRAINT messages_written CHECK (told IS NOT NULL OR (subject IS NOT NULL AND body IS NOT NULL));

ALTER TABLE press ALTER COLUMN refusal TYPE jsonb USING to_jsonb(refusal);

-- « item » désignait tantôt un objet, tantôt le nom de la récompense remise.
UPDATE class_log SET details = (details - 'item') || jsonb_build_object('award', details->'item') WHERE kind = 'awarded' AND details ? 'item';
