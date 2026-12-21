CREATE TABLE properties (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[-a-z0-9]+$'),
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  image_path TEXT NOT NULL CHECK (
    image_path ~ '^/properties/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$'
  ),
  address TEXT NOT NULL CHECK (length(btrim(address)) BETWEEN 1 AND 1000),
  price_minor BIGINT NOT NULL CHECK (price_minor >= 0),
  currency TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX properties_public_listing_idx
  ON properties (name, id)
  WHERE is_published = TRUE;

ALTER TABLE bookings
  ADD COLUMN property_id TEXT REFERENCES properties(id) ON DELETE SET NULL;

CREATE INDEX bookings_property_date_idx
  ON bookings (property_id, booking_date, id)
  WHERE property_id IS NOT NULL;

CREATE UNIQUE INDEX bookings_property_date_active_uidx
  ON bookings (property_id, booking_date)
  WHERE property_id IS NOT NULL AND status NOT IN ('cancelled', 'rejected');
