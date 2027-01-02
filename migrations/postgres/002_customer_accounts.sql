CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL CHECK (length(btrim(full_name)) BETWEEN 2 AND 120),
  email TEXT NOT NULL,
  normalized_email TEXT NOT NULL,
  password_hash TEXT NOT NULL CHECK (
    password_hash ~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$'
  ),
  phone TEXT CHECK (
    phone IS NULL OR length(btrim(phone)) BETWEEN 7 AND 40
  ),
  address_line TEXT CHECK (
    address_line IS NULL OR length(btrim(address_line)) <= 500
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT customers_normalized_email_key UNIQUE (normalized_email),
  CONSTRAINT customers_email_is_normalized CHECK (
    email = lower(btrim(email)) AND normalized_email = email
  )
);

CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  property_name TEXT NOT NULL CHECK (length(btrim(property_name)) BETWEEN 1 AND 200),
  property_address TEXT NOT NULL CHECK (length(btrim(property_address)) BETWEEN 1 AND 500),
  booking_date DATE NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'confirmed', 'in_progress', 'completed', 'cancelled')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT bookings_id_customer_key UNIQUE (id, customer_id)
);

CREATE INDEX idx_bookings_customer_date
  ON bookings(customer_id, booking_date DESC, id);

CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  booking_id TEXT NOT NULL,
  invoice_number TEXT NOT NULL UNIQUE CHECK (length(btrim(invoice_number)) BETWEEN 1 AND 80),
  issue_date DATE NOT NULL,
  due_date DATE,
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (
    payment_status IN ('pending', 'paid', 'overdue', 'void')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT invoices_due_date_after_issue CHECK (
    due_date IS NULL OR due_date >= issue_date
  ),
  CONSTRAINT invoices_id_customer_key UNIQUE (id, customer_id),
  CONSTRAINT invoices_booking_owner_fkey FOREIGN KEY (booking_id, customer_id)
    REFERENCES bookings(id, customer_id) ON DELETE CASCADE
);

CREATE INDEX idx_invoices_customer_issue_date
  ON invoices(customer_id, issue_date DESC, id);
CREATE INDEX idx_invoices_customer_payment_status
  ON invoices(customer_id, payment_status);

CREATE TABLE invoice_documents (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL,
  pdf_bytes BYTEA NOT NULL CHECK (
    octet_length(pdf_bytes) BETWEEN 1 AND 26214400
  ),
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by_staff_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT invoice_documents_invoice_owner_fkey FOREIGN KEY (invoice_id, customer_id)
    REFERENCES invoices(id, customer_id) ON DELETE CASCADE
);

CREATE INDEX idx_invoice_documents_customer_invoice
  ON invoice_documents(customer_id, invoice_id);

CREATE TABLE support_requests (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  subject TEXT NOT NULL CHECK (length(btrim(subject)) BETWEEN 1 AND 200),
  category TEXT NOT NULL CHECK (
    category IN ('booking', 'payment', 'property', 'other')
  ),
  status TEXT NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'in_progress', 'resolved')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at TIMESTAMPTZ,
  CONSTRAINT support_requests_id_customer_key UNIQUE (id, customer_id),
  CONSTRAINT support_requests_resolved_timestamp CHECK (
    (status = 'resolved' AND resolved_at IS NOT NULL)
    OR (status <> 'resolved' AND resolved_at IS NULL)
  )
);

CREATE INDEX idx_support_requests_customer_created
  ON support_requests(customer_id, created_at DESC, id);
CREATE INDEX idx_support_requests_status_updated
  ON support_requests(status, updated_at DESC, id);

CREATE TABLE support_messages (
  id TEXT PRIMARY KEY,
  support_request_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  author_type TEXT NOT NULL CHECK (author_type IN ('customer', 'staff')),
  customer_author_id TEXT REFERENCES customers(id) ON DELETE RESTRICT,
  staff_author_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  staff_role_at_time TEXT CHECK (staff_role_at_time IN ('admin', 'manager')),
  message TEXT NOT NULL CHECK (length(btrim(message)) BETWEEN 1 AND 10000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT support_messages_request_owner_fkey
    FOREIGN KEY (support_request_id, customer_id)
    REFERENCES support_requests(id, customer_id) ON DELETE CASCADE,
  CONSTRAINT support_messages_author_matches_owner CHECK (
    (
      author_type = 'customer'
      AND customer_author_id IS NOT NULL
      AND customer_author_id = customer_id
      AND staff_author_id IS NULL
      AND staff_role_at_time IS NULL
    )
    OR (
      author_type = 'staff'
      AND customer_author_id IS NULL
      AND staff_author_id IS NOT NULL
      AND staff_role_at_time IS NOT NULL
      AND staff_role_at_time IN ('admin', 'manager')
    )
  )
);

CREATE INDEX idx_support_messages_request_created
  ON support_messages(support_request_id, created_at, id);
CREATE INDEX idx_support_messages_customer_created
  ON support_messages(customer_id, created_at DESC, id);

CREATE TABLE support_request_events (
  id TEXT PRIMARY KEY,
  support_request_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('customer', 'staff')),
  customer_actor_id TEXT REFERENCES customers(id) ON DELETE RESTRICT,
  staff_actor_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  staff_role_at_time TEXT CHECK (staff_role_at_time IN ('admin', 'manager')),
  from_status TEXT CHECK (
    from_status IS NULL OR from_status IN ('open', 'in_progress', 'resolved')
  ),
  to_status TEXT NOT NULL CHECK (
    to_status IN ('open', 'in_progress', 'resolved')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT support_request_events_request_owner_fkey
    FOREIGN KEY (support_request_id, customer_id)
    REFERENCES support_requests(id, customer_id) ON DELETE CASCADE,
  CONSTRAINT support_request_events_actor_matches_type CHECK (
    (
      actor_type = 'customer'
      AND customer_actor_id IS NOT NULL
      AND customer_actor_id = customer_id
      AND staff_actor_id IS NULL
      AND staff_role_at_time IS NULL
      AND from_status IS NULL
      AND to_status = 'open'
    )
    OR (
      actor_type = 'staff'
      AND customer_actor_id IS NULL
      AND staff_actor_id IS NOT NULL
      AND staff_role_at_time IS NOT NULL
      AND staff_role_at_time IN ('admin', 'manager')
      AND from_status IS NOT NULL
    )
  )
);

CREATE INDEX idx_support_request_events_request_created
  ON support_request_events(support_request_id, created_at, id);
CREATE INDEX idx_support_request_events_customer_created
  ON support_request_events(customer_id, created_at DESC, id);
