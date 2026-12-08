-- Up Migration

-- WP-51: typo-tolerant catalog search. pg_trgm gives word_similarity(); the words full-text search uses the
-- built-in 'simple' configuration. search_synonyms maps what customers type to what product names say.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE search_synonyms (
  term      text PRIMARY KEY CHECK (term = lower(term) AND term <> ''),
  canonical text NOT NULL CHECK (canonical = lower(canonical) AND canonical <> '')
);
ALTER TABLE search_synonyms ENABLE ROW LEVEL SECURITY;

-- A term is one or two words. Written by the team from common Indonesian grocery wording.
INSERT INTO search_synonyms (term, canonical) VALUES
  ('migor', 'minyak goreng'),
  ('minyak sayur', 'minyak goreng'),
  ('telor', 'telur'),
  ('endog', 'telur'),
  ('beas', 'beras'),
  ('bras', 'beras'),
  ('brs', 'beras'),
  ('gula putih', 'gula pasir'),
  ('indomie', 'mie instan'),
  ('mi instan', 'mie instan'),
  ('aqua', 'air'),
  ('uyah', 'garam'),
  ('cabe', 'cabai'),
  ('lombok', 'cabai'),
  ('brambang', 'bawang merah'),
  ('krupuk', 'kerupuk'),
  ('detergen', 'deterjen'),
  ('rinso', 'deterjen'),
  ('sunlight', 'sabun cuci piring'),
  ('shampo', 'sampo'),
  ('shampoo', 'sampo'),
  ('tissue', 'tisu'),
  ('liter', 'l'),
  ('kilo', 'kg')
ON CONFLICT (term) DO NOTHING;

-- Down Migration

DROP TABLE search_synonyms;
