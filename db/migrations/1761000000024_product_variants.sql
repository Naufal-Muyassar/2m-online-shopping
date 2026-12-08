-- Up Migration

-- Size variants (docs/design/product-variants.md): every size stays a full SKU with its own price, stock and
-- weight; a group only ties them together for display. An "ecer" SKU is one the shop packs itself.
CREATE TABLE product_groups (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL UNIQUE CHECK (btrim(name) <> ''),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE product_groups ENABLE ROW LEVEL SECURITY;

ALTER TABLE products
  ADD COLUMN group_id      uuid REFERENCES product_groups (id),
  ADD COLUMN variant_label text,
  ADD COLUMN variant_sort  integer NOT NULL DEFAULT 0,
  ADD COLUMN is_ecer       boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT products_variant_label_with_group CHECK ((group_id IS NULL) = (variant_label IS NULL)),
  ADD CONSTRAINT products_variant_label_len CHECK (variant_label IS NULL OR char_length(variant_label) BETWEEN 1 AND 24);
CREATE UNIQUE INDEX products_group_label_uq ON products (group_id, lower(variant_label)) WHERE group_id IS NOT NULL;

-- Down Migration

DROP INDEX products_group_label_uq;
ALTER TABLE products
  DROP CONSTRAINT products_variant_label_with_group,
  DROP CONSTRAINT products_variant_label_len,
  DROP COLUMN group_id,
  DROP COLUMN variant_label,
  DROP COLUMN variant_sort,
  DROP COLUMN is_ecer;
DROP TABLE product_groups;
