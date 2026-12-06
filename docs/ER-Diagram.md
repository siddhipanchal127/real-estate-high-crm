# Real Estate High CRM — Entity Relationship Diagram

This diagram reflects the PostgreSQL schema in [`migrations/postgres/001_initial.sql`](../migrations/postgres/001_initial.sql). It also includes `schema_migrations`, which the PostgreSQL migration runner creates in [`src/postgres/db.ts`](../src/postgres/db.ts).

```mermaid
erDiagram
    USERS ||--o{ LEADS : assigned_to
    USERS ||--o{ LEADS : created_by
    LEADS ||--o{ LEAD_STAGE_HISTORY : has
    USERS ||--o{ LEAD_STAGE_HISTORY : changed_by

    USERS {
        TEXT id PK "NOT NULL"
        TEXT email UK "NOT NULL"
        TEXT password_hash "NOT NULL"
        TEXT full_name "NOT NULL"
        TEXT role "NOT NULL; CHECK admin, manager, agent"
        TIMESTAMPTZ created_at "NOT NULL; DEFAULT CURRENT_TIMESTAMP"
    }

    LEADS {
        TEXT id PK "NOT NULL"
        TEXT full_name "NOT NULL"
        TEXT normalized_name "NOT NULL"
        TEXT email "NULL"
        TEXT normalized_email "NULL"
        TEXT phone "NULL"
        TEXT normalized_phone "NULL"
        TEXT source "NOT NULL; CHECK website, referral, phone, walk_in, portal, social, other"
        TEXT property_type "NOT NULL; CHECK rental, resale"
        TEXT preferred_area "NULL"
        TEXT normalized_area "NULL"
        TEXT postal_code "NULL"
        BIGINT budget_min "NULL; CHECK >= 0"
        BIGINT budget_max "NULL; CHECK >= 0"
        TEXT notes "NOT NULL; DEFAULT empty string"
        TEXT stage "NOT NULL; DEFAULT new; CHECK valid pipeline stages"
        TEXT assigned_to FK "NOT NULL; REFERENCES USERS.id"
        TEXT created_by FK "NOT NULL; REFERENCES USERS.id"
        TIMESTAMPTZ created_at "NOT NULL; DEFAULT CURRENT_TIMESTAMP"
        TIMESTAMPTZ updated_at "NOT NULL; DEFAULT CURRENT_TIMESTAMP"
    }

    LEAD_STAGE_HISTORY {
        TEXT id PK "NOT NULL"
        BIGINT history_order UK "IDENTITY; NOT NULL"
        TEXT lead_id FK "NOT NULL; REFERENCES LEADS.id ON DELETE CASCADE"
        TEXT from_stage "NULL; CHECK valid pipeline stages or NULL"
        TEXT to_stage "NOT NULL; CHECK valid pipeline stages"
        TEXT changed_by FK "NOT NULL; REFERENCES USERS.id"
        TEXT note "NOT NULL; DEFAULT empty string"
        TIMESTAMPTZ changed_at "NOT NULL; DEFAULT CURRENT_TIMESTAMP"
    }

    SCHEMA_MIGRATIONS {
        TEXT name PK "NOT NULL"
        TIMESTAMPTZ applied_at "NOT NULL; DEFAULT CURRENT_TIMESTAMP"
    }
```

## Relationships and cardinality

- **User → leads assigned to them:** one user can be assigned zero or many leads; each lead must reference exactly one user through `assigned_to`.
- **User → leads they created:** one user can create zero or many leads; each lead must reference exactly one user through `created_by`.
- **Lead → stage history:** one lead can have zero or many history entries; each history entry belongs to exactly one lead. Deleting a lead cascades to its history.
- **User → history entries they changed:** one user can change zero or many history entries; each history entry must reference exactly one user through `changed_by`.
- **Schema migrations:** this table tracks applied migration filenames and timestamps. It has no relationship to CRM records.

There are no one-to-one or many-to-many relationships in this schema.

## Additional schema constraints and indexes

- The `users.email` and `lead_stage_history.history_order` columns are unique.
- `leads.budget_min` and `budget_max` cannot be negative. When both are present, `budget_max` must be at least `budget_min`.
- `lead_stage_history.from_stage` may be `NULL`; otherwise it and `to_stage` must be valid pipeline stages.
- Indexes cover `leads.normalized_email`, `normalized_phone`, `stage`, `assigned_to`, and `created_at`; history is indexed by `(lead_id, changed_at, history_order)`.
