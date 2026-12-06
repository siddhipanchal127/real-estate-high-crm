CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'manager', 'agent')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE leads (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  email TEXT,
  normalized_email TEXT,
  phone TEXT,
  normalized_phone TEXT,
  source TEXT NOT NULL CHECK (source IN ('website', 'referral', 'phone', 'walk_in', 'portal', 'social', 'other')),
  property_type TEXT NOT NULL CHECK (property_type IN ('rental', 'resale')),
  preferred_area TEXT,
  normalized_area TEXT,
  postal_code TEXT,
  budget_min INTEGER,
  budget_max INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'new' CHECK (
    stage IN ('new', 'contacted', 'qualified', 'viewing_scheduled', 'offer_made', 'negotiation', 'won', 'lost')
  ),
  assigned_to TEXT NOT NULL REFERENCES users(id),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (budget_min IS NULL OR budget_min >= 0),
  CHECK (budget_max IS NULL OR budget_max >= 0),
  CHECK (budget_min IS NULL OR budget_max IS NULL OR budget_max >= budget_min)
);

CREATE INDEX idx_leads_normalized_email ON leads(normalized_email);
CREATE INDEX idx_leads_normalized_phone ON leads(normalized_phone);
CREATE INDEX idx_leads_stage ON leads(stage);
CREATE INDEX idx_leads_assigned_to ON leads(assigned_to);
CREATE INDEX idx_leads_created_at ON leads(created_at);

CREATE TABLE lead_stage_history (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  from_stage TEXT CHECK (
    from_stage IS NULL OR from_stage IN ('new', 'contacted', 'qualified', 'viewing_scheduled', 'offer_made', 'negotiation', 'won', 'lost')
  ),
  to_stage TEXT NOT NULL CHECK (
    to_stage IN ('new', 'contacted', 'qualified', 'viewing_scheduled', 'offer_made', 'negotiation', 'won', 'lost')
  ),
  changed_by TEXT NOT NULL REFERENCES users(id),
  note TEXT NOT NULL DEFAULT '',
  changed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_stage_history_lead_changed ON lead_stage_history(lead_id, changed_at);

CREATE TABLE IF NOT EXISTS schema_migrations (
  name TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);
