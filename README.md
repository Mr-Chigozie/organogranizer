# Organize — Organogram Engine MVP

A React and Tailwind CSS organisation dashboard with a Node.js/Express API and MySQL data model. The starter demonstrates the organisation overview, reporting chart, vacancy list, approval prompts, and position creation.

## Run locally

Requirements: Node.js 20.19+ and MySQL 8+.

1. Install dependencies: `npm install`
2. Create and seed the database: `Get-Content .\server\schema.sql | mysql -u root -p`
3. Copy `.env.example` to `.env` and set your MySQL connection values.
4. Start the API and frontend: `npm run dev`
5. Open the Vite URL shown in the terminal (usually `http://localhost:5173`).

The API listens on port 4000 by default. `GET /api/health` reports whether MySQL is connected. If the API is unavailable, the UI shows clearly labelled demo data; positions created in demo mode are not persisted.

## API

- `GET /api/health` — API and database status
- `GET /api/dashboard` — headcount, active units, vacancies, and pending requests
- `GET /api/org-chart` — published active position tree
- `POST /api/positions` — create a vacant position and primary reporting relationship
- `POST /api/change-requests` — save a draft structural change request

The SQL schema and sample Pyrich Group records are in `server/schema.sql`. Configure database access using `.env.example`.

## MVP scope

This is a product prototype, not a production-ready HR system. Authentication/RBAC, approval routing, effective-dated publishing, immutable snapshots, and tenant authorization enforcement still need to be implemented before production use. The sample tenant is intended for local development only.
