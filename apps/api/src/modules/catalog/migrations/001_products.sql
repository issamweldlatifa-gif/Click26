CREATE TABLE catalog.products (
  id text PRIMARY KEY CHECK (length(id) > 0),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_ar text NOT NULL CHECK (length(name_ar) > 0),
  name_fr text NOT NULL CHECK (length(name_fr) > 0),
  description_ar text,
  description_fr text,
  price_minor bigint NOT NULL CHECK (price_minor BETWEEN 0 AND 9007199254740991),
  currency_code text NOT NULL DEFAULT 'TND' CHECK (currency_code = 'TND'),
  image_url text,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'ARCHIVED')),
  seller_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Browsing needs the newest active products first; keyset pagination walks this index.
CREATE INDEX products_active_created_idx ON catalog.products (created_at DESC, id DESC) WHERE status = 'ACTIVE';
