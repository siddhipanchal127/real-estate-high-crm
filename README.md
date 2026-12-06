# Real Estate High CRM

Stage 1 backend foundation for a rental and resale agency: an authenticated REST API, PostgreSQL schema, auditable pipeline, deduplication, role-based access, seed records, automated tests, and a small dark-first lead desk. The original SQLite implementation remains available as a backup.

## Run locally

Requirements: Node.js 20+, npm, and a PostgreSQL connection string (for example, from Neon).

```powershell
npm install
Copy-Item .env.example .env
# Set DATABASE_URL in .env to your Neon pooled connection string before continuing.
npm run migrate
npm run seed
npm test
npm run build
npm run dev
```

Open `http://localhost:3000`. Set `DATABASE_URL` to the pooled connection string from Neon; do not commit it. For production, set `JWT_SECRET` to a unique random value of at least 32 characters. Demo users all use the development-only password `DemoPass123!`:

| Role | Email |
| --- | --- |
| Admin | `admin@realestatehigh.test` |
| Manager | `manager@realestatehigh.test` |
| Agent | `agent@realestatehigh.test` |

Demo users all use the development-only password `DemoPass123!`; the login form does not prefill any credentials. Do not use the demo credentials or default seed data in a deployed environment.

The original SQLite app is retained unchanged and can still be run with:

- `npm run sqlite:dev`
- `npm run sqlite:migrate`
- `npm run sqlite:seed`
- `npm run sqlite:test`

Use `npm run sqlite:admin` to safely create or update the local SQLite admin without resetting CRM data. PostgreSQL is used by the normal `dev`, `migrate`, `seed`, and `start` commands.

To configure the local admin in PowerShell, enter the name and email and type a new password at the hidden prompt. This updates the existing admin while preserving its ID and all lead/history records; if no admin exists, it adds one. It refuses to modify the database if there are multiple admins or the requested email belongs to another account.

```powershell
$env:BOOTSTRAP_ADMIN_NAME = Read-Host "Admin name"
$env:BOOTSTRAP_ADMIN_EMAIL = Read-Host "Admin email"
$securePassword = Read-Host "New admin password" -AsSecureString
$env:BOOTSTRAP_ADMIN_PASSWORD = (New-Object System.Net.NetworkCredential("", $securePassword)).Password
npm run sqlite:admin
Remove-Item Env:BOOTSTRAP_ADMIN_NAME,Env:BOOTSTRAP_ADMIN_EMAIL,Env:BOOTSTRAP_ADMIN_PASSWORD
```

## Publish a live service (Render)

The Render Blueprint is in [`render.yaml`](render.yaml). To publish from your own accounts:

1. Keep `.env`, `data/`, and other private files out of Git (the provided `.gitignore` excludes them). Create a **private GitHub repository**, then commit and push this project from VS Code.
2. In Render, choose **New → Blueprint**, connect that GitHub repository, and apply `render.yaml`. The service uses the Node build/start commands and health check, with no local database disk.
3. Add `DATABASE_URL` in Render using your Neon pooled connection string. Render's free service filesystem is temporary and the service can spin down while idle; Neon provides the separate persistent database. Free Render services have important limits and are not recommended for production.
4. When prompted for `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_EMAIL`, and `BOOTSTRAP_ADMIN_PASSWORD`, set your own admin details. Use a unique password of at least 12 characters. Render generates `JWT_SECRET`; leave it private.
5. On first startup, migrations run and the app creates a single hashed admin account. After the service is healthy, remove the `BOOTSTRAP_ADMIN_*` environment values from Render. Do **not** run `npm run seed` in production: it creates documented demo accounts.
6. Render assigns a public HTTPS URL (for example, `https://real-estate-high-crm.onrender.com`). Add a custom domain later in the Render dashboard if you own one.

The app is not publicly hosted until you connect and deploy it from your GitHub/Render accounts. The default local `localhost:3000` address is only accessible on your computer.

## API

All routes except health and login require `Authorization: Bearer <token>`.

| Method | Route | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Health check |
| `POST` | `/api/auth/login` | Public | Validate credentials and issue an 8-hour JWT |
| `GET` | `/api/auth/me` | Any signed-in user | Return current identity |
| `PATCH` | `/api/auth/credentials` | Any signed-in user | Verify current password, then change email and/or password |
| `GET` | `/api/users` | Admin, manager | List workspace users |
| `POST` | `/api/users` | Admin | Create a user; passwords are bcrypt-hashed |
| `GET` | `/api/leads` | Any signed-in user | List leads; agents see assigned leads only |
| `POST` | `/api/leads` | Any signed-in user | Create a lead (agents can assign only to themselves) |
| `GET` | `/api/leads/:leadId` | Assigned agent or manager/admin | Read a lead |
| `GET` | `/api/leads/:leadId/history` | Assigned agent or manager/admin | Read stage history |
| `PATCH` | `/api/leads/:leadId/stage` | Assigned agent or manager/admin | Advance/reclassify the pipeline |

Validation errors return `400`; duplicate matches return `409` with the original lead ID and matched rule. Unauthorized requests return `401`, and role/record access violations return `403`.

## Duplicate-lead rules

The create endpoint checks inside a PostgreSQL transaction before writing. Transaction-scoped advisory locks on normalized match keys serialize simultaneous requests for the same email, phone, or fallback key:

1. **Email:** exact match after trimming whitespace and converting to lowercase.
2. **Phone:** exact match after removing formatting and comparing digits.
3. **No usable email or phone:** exact match on whitespace/case-normalized full name + preferred area + property type.

The first matching rule is returned as `duplicateOf.matchReason` (`email`, `phone`, or `name_area_property_type`). Email and phone comparisons are indexed. The fallback intentionally requires the same property intent and area to reduce false positives.

## Pipeline and permissions

Stages: `new → contacted → qualified → viewing_scheduled → offer_made → negotiation → won`, with the defined alternates documented in `src/app.ts`; `lost` is available from active stages. Won/lost are terminal. Every created lead gets an initial history row, and every valid stage change and history row commit together.

| Role | Leads | User administration |
| --- | --- | --- |
| Admin | All leads | List and create users |
| Manager | All leads | List users |
| Agent | Assigned leads only; create and update own leads | None |

## Schema and theme

The PostgreSQL SQL migration is `migrations/postgres/001_initial.sql`; the original SQLite migration remains at `migrations/001_initial.sql`. To copy an existing SQLite database into an empty Neon schema, set `SQLITE_DB_PATH` and `DATABASE_URL` in `.env`, then run `npm run migrate:sqlite-data` **before** deploying the app. Importing is transactional, preserves IDs/password hashes/history ordering, refuses to write into a non-empty PostgreSQL database, and leaves the SQLite file untouched.

The entity relationship diagram is available as [`docs/er-diagram.png`](docs/er-diagram.png) and as its vector source [`docs/er-diagram.svg`](docs/er-diagram.svg). A seeded dashboard capture is included at [`docs/dashboard.png`](docs/dashboard.png).

The lead desk uses CSS custom properties as design tokens in `web/styles.css` (surface, text, accent, borders, radii, and shadows). The theme switch persists dark/light preference in local storage and defaults to dark.

## Verification

`npm test` runs the retained SQLite regression suite and PostgreSQL API integration tests against an embedded PostgreSQL test server. It covers authentication, validation, all duplicate rules (including concurrent requests), role-based visibility, bootstrap and seed idempotency, and concurrent stage updates/history. `npm run build` performs strict TypeScript compilation; `npm start` runs the compiled PostgreSQL server. The SQLite backup can be checked separately with `npm run sqlite:test`.
