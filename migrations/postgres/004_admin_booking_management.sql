ALTER TABLE bookings
  DROP CONSTRAINT IF EXISTS bookings_status_check;

ALTER TABLE bookings
  ADD CONSTRAINT bookings_status_check
  CHECK (status IN ('pending', 'confirmed', 'in_progress', 'completed', 'cancelled', 'rejected'));

CREATE INDEX idx_bookings_admin_date_id
  ON bookings (booking_date DESC, id DESC);

CREATE INDEX idx_bookings_admin_status_date_id
  ON bookings (status, booking_date DESC, id DESC);

CREATE TABLE booking_status_events (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  staff_actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  staff_role_at_time TEXT NOT NULL CHECK (staff_role_at_time IN ('admin', 'manager')),
  action TEXT NOT NULL CHECK (action IN ('approve', 'reject')),
  from_status TEXT NOT NULL CHECK (from_status = 'pending'),
  to_status TEXT NOT NULL CHECK (to_status IN ('confirmed', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT booking_status_events_booking_owner_fkey
    FOREIGN KEY (booking_id, customer_id)
    REFERENCES bookings(id, customer_id) ON DELETE CASCADE,
  CONSTRAINT booking_status_events_transition_check CHECK (
    (action = 'approve' AND to_status = 'confirmed')
    OR (action = 'reject' AND to_status = 'rejected')
  ),
  CONSTRAINT booking_status_events_booking_key UNIQUE (booking_id)
);
