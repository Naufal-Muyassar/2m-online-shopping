-- Up Migration

-- A chat message can carry one photo (for example a damaged item for a return). The text may then be empty.
ALTER TABLE chat_messages ADD COLUMN image_key text;

ALTER TABLE chat_messages DROP CONSTRAINT chat_messages_body_check;
ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_body_check
  CHECK (char_length(body) <= 1000 AND (char_length(body) >= 1 OR image_key IS NOT NULL));

-- Down Migration

ALTER TABLE chat_messages DROP CONSTRAINT chat_messages_body_check;
ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_body_check CHECK (char_length(body) BETWEEN 1 AND 1000);
ALTER TABLE chat_messages DROP COLUMN image_key;
