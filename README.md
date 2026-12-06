# Real Estate High CRM

Stage 1 backend foundation for a rental and resale agency: an authenticated REST API, relational SQLite schema, auditable pipeline, deduplication, role-based access, seed records, automated tests, and a small dark-first lead desk.

## Run locally

Requirements: Node.js 20+ and npm.

```powershell
npm install
Copy-Item .env.example .env
npm run migrate
npm run seed
npm test
npm run build
npm run dev
```

Open `http://localhost:3000`. For production, set `JWT_SECRET` to a unique random value of at least 32 characters and configure `DB_PATH`/`PORT`. Demo users all use the development-only password `DemoPass123!`:

| Role | Email |
| --- | --- |
| Admin | `admin@realestatehigh.test` |
| Manager | `manager@realestatehigh.test` |
| Agent | `agent@realestatehigh.test` |

Demo users all use the development-only password `DemoPass123!`; the login form does not prefill any credentials. Do not use the demo credentials or default seed data in a deployed environment.

## Publish a live service (Render)

The Render Blueprint is in [`render.yaml`](render.yaml). To publish from your own accounts:

1. Keep `.env`, `data/`, and other private files out of Git (the provided `.gitignore` excludes them). Create a **private GitHub repository**, then commit and push this project from VS Code.
2. In Render, choose **New → Blueprint**, connect that GitHub repository, and apply `render.yaml`. The service uses the Node build/start commands, health check, and a persistent disk mounted at `/var/data`; persistent disks require a paid Render plan.
3. When prompted for `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_EMAIL`, and `BOOTSTRAP_ADMIN_PASSWORD`, set your own admin details. Use a unique password of at least 12 characters. Render generates `JWT_SECRET`; leave it private.
4. On first startup, migrations run and the app creates a single hashed admin account. After the service is healthy, remove the `BOOTSTRAP_ADMIN_*` environment values from Render. Do **not** run `npm run seed` in production: it creates documented demo accounts.
5. Render assigns a public HTTPS URL (for example, `https://real-estate-high-crm.onrender.com`). Add a custom domain later in the Render dashboard if you own one.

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

The create endpoint checks inside a SQLite `BEGIN IMMEDIATE` transaction before writing:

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

The SQL migration is `migrations/001_initial.sql`. The entity relationship diagram is available as [`docs/er-diagram.png`](docs/er-diagram.png) and as its vector source [`docs/er-diagram.svg`](docs/er-diagram.svg). A seeded dashboard capture is included at [`docs/dashboard.png`](docs/dashboard.png).

The lead desk uses CSS custom properties as design tokens in `web/styles.css` (surface, text, accent, borders, radii, and shadows). The theme switch persists dark/light preference in local storage and defaults to dark.

## Verification

`npm test` covers authentication, validation (including bcrypt byte limits and safe integer budgets), email/phone/fallback deduplication, role-based visibility, seed idempotency after an email change, first-admin bootstrap, initial and subsequent stage history, account credential changes, and invalid stage transitions. `npm run build` performs strict TypeScript compilation; `npm start` runs the compiled server. The latest passing run is saved as [`docs/test-run.png`](docs/test-run.png), with raw output in [`docs/test-run.txt`](docs/test-run.txt).
