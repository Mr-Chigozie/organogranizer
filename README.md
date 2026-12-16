# Organize — Organogram Engine MVP

A React dashboard with a Node.js/Express API and MySQL data model.

## Run locally

Requirements: Node.js 20.19+ and MySQL 8+.

1. Install dependencies with `npm install`.
2. Create a local database: `mysql -u root -p -e "CREATE DATABASE organogram_engine CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"`.
3. Create the tables and default tenant: `Get-Content .\server\schema.sql | mysql -u root -p organogram_engine`.
4. For local sample records only, load `server/seed.sql`: `Get-Content .\server\seed.sql | mysql -u root -p organogram_engine`.
5. Copy `.env.example` to `.env` and set the database values.
6. Start the API and frontend with `npm run dev`.
7. Open the Vite URL (usually `http://localhost:5173`). The first person to register becomes the workspace admin; registration then closes and further members join by invitation.

The API listens on port 4000 by default. `GET /api/health` reports service health without exposing database details. The first admin account is created once; admins can invite additional members from Workspace settings. Invitation links expire after 48 hours and must be shared securely. No invitation email is sent.

Roles are `admin`, `editor`, and `viewer`. All workspace API routes require a valid session; only admins and editors can make changes. Passwords must be at least 12 characters. Sessions use secure, HTTP-only cookies in production.

## Data and database

`server/schema.sql` creates the production tables without sample employee or position records. The optional `server/seed.sql` contains local demonstration data; do not load it into a production database. Import the organization's approved dataset after creating the schema.

The sample tenant ID is `11111111-1111-4111-8111-111111111111`. Set `TENANT_ID` if the production dataset uses another tenant ID.

## Deploy

Railway hosts everything. It builds the frontend with `npm run build`, and the Express server serves `dist` and `/api/*` from the same address, keeping browser sessions same-origin.

1. Create a Railway MySQL service. Missing tables are created before each deploy by `npm run migrate`; import the approved organization data separately.
2. Deploy the repository as a Railway service in the same project as MySQL, so it can use the private network. Its start command, health check and pre-deploy step are defined in `.railway/railway.ts`. Pushing changes to that file does not apply them: preview with `railway config plan`, then run `railway config apply`. Variables are managed in the Railway dashboard.
3. Configure the Railway service variables: `NODE_ENV=production`, `MYSQLHOST`, `MYSQLPORT`, `MYSQLUSER`, `MYSQLPASSWORD`, `MYSQLDATABASE`, `TENANT_ID`, `ALLOWED_ORIGINS`, and `APP_BASE_URL`. Set the last two to the Railway service's public HTTPS origin. Never commit production secrets.
4. Register the first administrator immediately after the first deploy: until then, anyone who opens the site can claim the admin account. Pushes to `main` trigger Railway deploys.

`netlify.toml` and `netlify/functions` belong to the earlier Netlify site, which proxied `/api/*` to Railway. They are not used by the Railway deployment.

## API

- `GET /api/health` — service health
- `GET /api/auth/session` — current session and first-admin setup status
- `POST /api/auth/setup` — first-admin registration (only while no users exist)
- `POST /api/auth/login` and `POST /api/auth/logout` — sign in/out
- `GET /api/org-chart` — authenticated organisation chart
- `GET /api/dashboard` — authenticated organisation metrics
- `GET /api/change-requests` and `POST /api/change-requests` — authenticated requests
- `POST /api/positions` — create a vacant position
- `PATCH /api/positions/:id/manager` — change who a position reports to (used by org-chart drag and drop)

This remains an MVP: approval routing, employee administration, password recovery, and a complete security/compliance review are not implemented. Do not load sensitive personnel data until deployment settings and access controls have been verified.
