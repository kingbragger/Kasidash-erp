# KasiDash Enterprise ERP — Deployment & Installation Guide

Owner: KasiDash & BuildForge (Pty) Ltd
Stack: React + TypeScript + Vite + Tailwind + Shadcn UI | Node.js + Express (ESM) | Supabase (PostgreSQL/Auth/Realtime/Storage)

## 1. Prerequisites

- Node.js >= 20 (see `engines` in `package.json`)
- A Supabase project (create at https://supabase.com)
- Meta WhatsApp Business Cloud API app (optional, for WhatsApp inbox)
- Free.ai API key (optional, for AI assistant)
- SMTP server (optional, for invitations/password resets/notifications)
- Stripe and/or PayFast credentials (optional, for payments)

## 2. Clone & install

```bash
git clone <repository>
cd /workspace/app
npm install            # installs backend + frontend workspaces
```

## 3. Environment configuration

Copy the example file and fill in real values. **Never commit real credentials.**

```bash
cp .env.example .env
```

### Required values

| Variable | Source | Notes |
|---|---|---|
| `SUPABASE_URL` | Supabase Dashboard > Settings > API | `https://<project-ref>.supabase.co` |
| `SUPABASE_ANON_KEY` | Supabase Dashboard > Settings > API | public anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase Dashboard > Settings > API | secret key, server-side only |
| `INITIAL_ADMIN_PASSWORD` | You set this | Used ONLY once to create the CTO admin (Henry Ndlovu). No hardcoded credentials. |
| `JWT_SECRET` | Generate a strong random string | custom token signing |
| `SESSION_SECRET` | Generate a strong random string | session signing |
| `ENCRYPTION_KEY` | 32-byte value | field-level encryption |

### Optional integrations (leave blank in dev if unused)

`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_WEBHOOK_URL`, `FREE_AI_API_KEY`, `FREE_AI_API_URL`, `SMTP_*`, `STRIPE_*`, `PAYFAST_*`, `S3_*`.

### South African payroll rates (verify before production use)

`ZA_UIF_RATE`, `ZA_UIF_MAX_EARNINGS`, `ZA_SDL_RATE`, `ZA_SDL_THRESHOLD` — review against current SARS/UIF legislation before running payroll.

## 4. Database setup

### 4.1 Create the Supabase project

Create a new project in the Supabase Dashboard. Note the Project URL, anon public key, and service role key; add them to `.env`.

### 4.2 Apply the schema

Open **Supabase Dashboard > SQL Editor** and run the full contents of:

```
supabase/migrations/0001_initial_schema.sql
```

This creates all tables, row-level security (RLS) policies, indexes, and seed permissions. Apply migrations via the SQL Editor (not the `db:migrate` script, which requires the `pg_exec` RPC that is not enabled by default).

```bash
# Optional helper (requires pg_exec RPC enabled in Supabase):
npm run db:migrate
```

### 4.3 Seed the CTO admin account

```bash
npm run db:seed-admin
# or: node backend/scripts/seed-admin.js
```

This creates:
- **CTO Admin:** Henry Ndlovu, `cto@kasidash.co.za`, password from `INITIAL_ADMIN_PASSWORD`, verified badge `KD0001`

The seed is idempotent-safe and writes no credentials to the repo. After seeding, rotate `INITIAL_ADMIN_PASSWORD` out of `.env` or leave it unset — it is only consumed during initial setup.

## 5. Running the application

### Backend (port 5000)

```bash
cd backend
npm run dev        # watch mode
# or
npm start          # production
```

Verify: `curl http://localhost:5000/health` → `{"status":"ok"}`

### Frontend (port 5173)

```bash
cd frontend
npm run dev
```

Verify: open `http://localhost:5173/` in a browser. Login at `/login` with the CTO credentials seeded above.

### Production build

```bash
cd frontend
npm run build      # tsc + vite build -> frontend/dist/
npm run preview    # local preview of production build
```

Serve `frontend/dist/` behind a reverse proxy (nginx/Caddy) and point it at the backend `APP_URL`.

## 6. Backend tests

```bash
cd /workspace/app
node --test backend/test/*.js     # 12 tests, calculations module
```

## 7. Frontend tests

```bash
cd /workspace/app/frontend
npx vitest run                    # 4 tests, utils
```

## 8. Security & compliance (POPIA)

- **RLS:** every user-scoped table has row-level security; users see only their own company's data.
- **Service-role client:** used only for system setup (migration, admin seed). All user operations go through the anon client + RLS.
- **Audit logs:** all mutating endpoints write to `audit_logs` via `backend/src/middleware/audit.js`.
- **MFA:** supported on the auth flow; enforce at company/policy level.
- **Verified badges:** employees receive `KD####` badges; public verification at `GET /api/badges/public/verify/KD0001`.
- **No hardcoded credentials:** `INITIAL_ADMIN_PASSWORD`, JWT/session/encryption secrets, and Supabase keys must come from environment variables only.
- **No fake stats/placeholders:** all dashboard figures are computed from real data via `backend/src/lib/calculations.js`.

## 9. End-to-end verification checklist

- [ ] `.env` contains real `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `INITIAL_ADMIN_PASSWORD`
- [ ] `0001_initial_schema.sql` applied in Supabase SQL Editor
- [ ] `npm run db:seed-admin` created Henry Ndlovu CTO account
- [ ] `node --test backend/test/*.js` → 12 pass
- [ ] `npx vitest run` (frontend) → 4 pass
- [ ] `npm run build` (frontend) → succeeds
- [ ] Backend `/health` returns `{"status":"ok"}`
- [ ] Frontend dev server loads `http://localhost:5173/`
- [ ] Login with `cto@kasidash.co.za` / `INITIAL_ADMIN_PASSWORD` succeeds
- [ ] `GET /api/badges/public/verify/KD0001` returns the seeded employee

## 10. Directory reference

```
backend/src/index.js          Express app entry, route mounting
backend/src/supabase.js       Supabase anon + admin (service-role) clients
backend/src/middleware/auth.js authenticate, resolveCompany, requirePlatformOwner
backend/src/middleware/rbac.js permission checks
backend/src/middleware/audit.js audit logging
backend/src/routes/           one route file per module (auth, companies, employees, badges, quotes, invoices, payroll, hr, ...)
backend/src/lib/calculations.js pure line-item / document-number / payslip math
backend/test/calculations.test.js backend test suite
supabase/migrations/0001_initial_schema.sql full schema + RLS + seed permissions
backend/scripts/seed-admin.js   CTO admin seeder
backend/scripts/run-migrations.js migration runner helper
frontend/src/App.tsx          React Router routes
frontend/src/context/AuthContext.tsx auth state provider
frontend/src/pages/*.tsx      page components
frontend/src/lib/utils.ts     currency/date formatting
```

## 11. Production Deployment

### 11.1 Frontend — Netlify

Deploy the frontend to Netlify:

1. Push the `frontend/` directory to a Git repository
2. Connect the repository to Netlify
3. Configure build settings:
   - Build command: `npm run build`
   - Publish directory: `dist`
   - Base directory: `frontend/`
4. Add environment variables in Netlify Dashboard > Site settings > Environment variables:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_API_URL` (your Azure backend URL)
5. Deploy

The `frontend/netlify.toml` handles SPA routing and API proxy configuration.

### 11.2 Backend — Microsoft Azure

Deploy the backend to Azure App Service (Linux):

1. Push the `backend/` directory to a Git repository or Azure Git
2. Create an Azure App Service (Linux, Node.js 20 LTS)
3. Configure environment variables in Azure Portal > App Service > Configuration:
   - `NODE_ENV=production`
   - `PORT=5000`
   - `FRONTEND_URL` (your Netlify URL)
   - `APP_URL` (your Azure URL)
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `INITIAL_ADMIN_PASSWORD`
   - `JWT_SECRET`
   - `SESSION_SECRET`
   - `ENCRYPTION_KEY`
   - Plus optional integrations (WhatsApp, Free.ai, SMTP, Stripe, PayFast, S3)
4. Set startup command: `npm start`
5. Deploy and verify: `https://your-app.azurewebsites.net/health`

See `backend/azure-deployment.yaml` for the full environment variable reference.

### 11.3 Database — Supabase

The database remains on Supabase. No changes needed — both Netlify and Azure connect to your existing Supabase project.

### 11.4 Supabase Auth Redirect URLs

In Supabase Dashboard > Authentication > URL Configuration, add:

- **Site URL:** `https://your-netlify-site.netlify.app`
- **Redirect URLs:** `https://your-netlify-site.netlify.app/`, `https://your-netlify-site.netlify.app/login`, `https://your-netlify-site.netlify.app/auth/callback`

### 11.5 External Access (Development)

For external access during development, both servers are bound to `0.0.0.0`:

- Frontend: `http://10.0.0.1:5173` (network) or via localtunnel HTTPS
- Backend: `http://10.0.0.1:5000` (network) or via localtunnel HTTPS

To expose via HTTPS, use `npx localtunnel --port 5173` and `npx localtunnel --port 5000`.

