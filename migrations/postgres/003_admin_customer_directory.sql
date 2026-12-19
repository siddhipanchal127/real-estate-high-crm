CREATE INDEX idx_customers_created_at_id
  ON customers (created_at DESC, id DESC);
