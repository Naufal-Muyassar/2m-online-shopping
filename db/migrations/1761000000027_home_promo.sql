-- Up Migration

-- Shop home (docs/design/home-promo.md): event banners and one product column per branch, set by the admin.

-- The price shoppers see struck through. Display only: carts and orders keep using price.
ALTER TABLE branch_products
  ADD COLUMN compare_at_price integer,
  ADD CONSTRAINT branch_products_compare_at_price_positive CHECK (compare_at_price > 0);

CREATE TABLE promo_banners (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id       uuid NOT NULL REFERENCES branches (id),
  position        integer NOT NULL DEFAULT 0,
  is_active       boolean NOT NULL DEFAULT true,
  -- Shop days in Asia/Jakarta, both inclusive; NULL leaves that side open.
  starts_on       date,
  ends_on         date,
  layout          text NOT NULL CHECK (layout IN ('photo', 'split', 'poster')),
  badge           text NOT NULL DEFAULT '',
  title           text NOT NULL CHECK (btrim(title) <> ''),
  body            text NOT NULL DEFAULT '',
  cta_label       text NOT NULL DEFAULT '',
  link_type       text NOT NULL CHECK (link_type IN ('none', 'products', 'discount', 'category', 'product')),
  -- The category name or the product id; NULL for the other link types.
  link_value      text,
  image_key       text,
  phone_image_key text,
  -- Colours, text placement and the framing of the photo per device; the shape is promoStyleSchema in @2m/shared.
  style           jsonb NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT promo_banners_dates CHECK (ends_on >= starts_on),
  CONSTRAINT promo_banners_link CHECK ((link_type IN ('category', 'product')) = (link_value IS NOT NULL)),
  CONSTRAINT promo_banners_photo CHECK (layout = 'split' OR image_key IS NOT NULL)
);
CREATE INDEX promo_banners_branch_idx ON promo_banners (branch_id, position);
ALTER TABLE promo_banners ENABLE ROW LEVEL SECURITY;

-- The product column beside the banner. A branch without a row shows its best sellers.
CREATE TABLE promo_shelves (
  branch_id   uuid PRIMARY KEY REFERENCES branches (id),
  is_active   boolean NOT NULL DEFAULT true,
  title       text NOT NULL CHECK (btrim(title) <> ''),
  source      text NOT NULL CHECK (source IN ('discount', 'best_seller', 'manual')),
  -- Display order of the hand-picked products; kept while another source is chosen.
  product_ids uuid[] NOT NULL DEFAULT '{}',
  updated_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE promo_shelves ENABLE ROW LEVEL SECURITY;

-- How one product looks in that column, whatever the source. image_key NULL keeps the catalogue photo.
CREATE TABLE promo_product_photos (
  branch_id  uuid NOT NULL,
  product_id uuid NOT NULL,
  image_key  text,
  background text NOT NULL,
  frame      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (branch_id, product_id),
  FOREIGN KEY (branch_id, product_id) REFERENCES branch_products (branch_id, product_id) ON DELETE CASCADE
);
ALTER TABLE promo_product_photos ENABLE ROW LEVEL SECURITY;

-- Down Migration

DROP TABLE promo_product_photos;
DROP TABLE promo_shelves;
DROP TABLE promo_banners;
ALTER TABLE branch_products
  DROP CONSTRAINT branch_products_compare_at_price_positive,
  DROP COLUMN compare_at_price;
