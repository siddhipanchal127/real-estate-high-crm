# Stage 2 Customer Account Area

The Customer Account Area is the Next.js frontend for customer self-service in
Real Estate High CRM. Its server-side API proxy connects to the CRM backend;
customer data is stored and served by the backend, not by the frontend.

## Features

- Customer registration and sign-in
- Customer profile viewing and editing
- Authenticated booking list and booking status
- Invoice list, payment status, and stored PDF downloads
- Support request creation, request history, and customer/staff conversations

The main page is implemented in [`src/app/page.tsx`](src/app/page.tsx).

## Requirements

- Node.js 20 or newer and npm
- A running PostgreSQL database for the CRM backend
- The CRM backend configured and reachable by the portal

The frontend alone cannot load customer records or authenticate accounts. Start
and configure the backend and database before using the portal.

## Local development

Run the backend and portal in separate terminals.

### 1. Configure and start the backend

From the repository root:

```powershell
npm ci
Copy-Item .env.example .env
```

Set `DATABASE_URL` in the root `.env` to your PostgreSQL connection string and
set `JWT_SECRET` to a unique secret of at least 32 characters. Keep this file
private and out of source control. Then apply the schema and start the API:

```powershell
npm run migrate
npm run dev
```

The backend listens on port `3000` by default. Configure a different `PORT` if
needed, and update the portal's `CUSTOMER_API_BASE_URL` to match.

### 2. Configure and start the portal

In another terminal:

```powershell
Set-Location customer-portal
npm ci
```

Create `customer-portal/.env.local` with the local portal settings:

```dotenv
CUSTOMER_API_BASE_URL=http://localhost:3000
CUSTOMER_PORTAL_ALLOWED_ORIGINS=http://localhost:3001
```

`CUSTOMER_API_BASE_URL` must be the backend origin only (scheme, host, and
optional port; no API path). The portal origin is explicitly set to port `3001`
because the backend uses port `3000` by default.

Start the frontend on port `3001`:

```powershell
npm run dev -- --port 3001
```

Open `http://localhost:3001`. If you use another portal hostname or port, set
`CUSTOMER_PORTAL_ALLOWED_ORIGINS` to that exact origin. When the variable is
omitted, local development allows only `http://localhost:3000` and
`http://localhost:3001`.

## Authentication and session security

Registration and login are sent through the portal's same-origin API routes to
the CRM backend. The backend validates customer credentials and issues a signed
customer token. The portal stores the token in an `HttpOnly` session cookie; it
is not exposed to browser JavaScript or stored in local storage. The cookie uses
`SameSite=Lax`, is marked `Secure` in production, and expires after eight hours.
The server-side proxy forwards the token to the backend for authenticated
requests and clears the cookie on logout or an invalid session.

Requests that change data, including registration, login, profile updates,
support actions, and logout, require an `Origin` matching a configured trusted
portal origin. Use HTTPS for production origins. Do not put backend secrets or
customer tokens in frontend code or `NEXT_PUBLIC_*` variables.

## Environment variables

| Variable | Where | Purpose |
| --- | --- | --- |
| `CUSTOMER_API_BASE_URL` | Portal | Required origin of the CRM API. Use the local backend origin during development and the HTTPS backend origin in production. Do not include a path. |
| `CUSTOMER_PORTAL_ALLOWED_ORIGINS` | Portal | Comma-separated list of complete trusted portal origins, including scheme and host (and port if applicable), with no paths. Required in production unless the portal itself is hosted on Render with its Render hostname available. |
| `DATABASE_URL` | Backend | Required PostgreSQL connection string. Configure only in the backend environment. |
| `JWT_SECRET` | Backend | Required signing secret of at least 32 characters. Configure only in the backend environment. |

The portal's origin allowlist is for the frontend's public origin, not the
backend URL. For example, if the frontend is hosted on Vercel and the backend
on Render, set the frontend's `CUSTOMER_PORTAL_ALLOWED_ORIGINS` to the Vercel
origin and `CUSTOMER_API_BASE_URL` to the Render backend origin. Add owned
custom frontend domains to the allowlist as needed. When no local allowlist is
configured, development accepts only `http://localhost:3000` and
`http://localhost:3001`. In production, configured origins and the backend API
URL must use HTTPS.

## Build, lint, and tests

From `customer-portal`:

```powershell
npm run lint
npm run build
npm start
```

`npm start` serves the production build. From the repository root,
`npm run build` type-checks/builds the backend and `npm test` runs its API and
database integration tests.

## Deployment

Deploy the backend and frontend as separate services, and provision PostgreSQL
for the backend.

1. **Backend:** The repository's root `render.yaml` defines the CRM backend
   service. Deploy it with a persistent PostgreSQL provider and configure
   `DATABASE_URL` and a private `JWT_SECRET` in the backend environment. The
   backend applies its migrations at startup. Use its HTTPS service origin as
   the portal's `CUSTOMER_API_BASE_URL`.
2. **Frontend:** Deploy the `customer-portal` Next.js app to a Next.js-capable
   host such as Vercel or Render. Configure `CUSTOMER_API_BASE_URL` and
   `CUSTOMER_PORTAL_ALLOWED_ORIGINS` in the frontend service environment. Set
   the latter to the frontend's HTTPS origin, including each custom domain
   customers will use. If the frontend itself runs on Render, its Render
   hostname is also accepted automatically; a separately hosted backend's
   hostname is not a substitute for the frontend origin.
3. **Verify:** Confirm the frontend can reach the backend over HTTPS, then test
   customer registration/sign-in and authenticated account features against
   the deployed services. Keep database connection strings, signing secrets,
   and any bootstrap credentials only in the appropriate hosting environment;
   never commit or expose them in frontend code.
