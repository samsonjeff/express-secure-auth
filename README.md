# express-secure-auth

An open-source, security-hardened authentication REST API built for students and developers who want to learn how to implement production-grade login and session management using Express.js and PostgreSQL (Supabase).

Going beyond basic tutorials that store sessions in server RAM or leave endpoints vulnerable to enumeration and race conditions, this project demonstrates layered backend security: memory-hard password hashing with **Argon2id** (`argon2`), persistent PostgreSQL sessions (`connect-pg-simple`), cross-device session revocation, atomic SQL brute-force lockouts with exponential backoff, distributed PostgreSQL-backed rate limiting across replicas, strict schema validation (`zod`), security headers (`helmet`), CSRF `Origin` checks, verified database TLS, and structured audit logging (`pino`).

> Step-by-step implementation details and full code listings are documented in [GUIDE.md](GUIDE.md).

## What You Will Learn

- Structuring a hardened Express.js (v5) API with clean route, utility, and middleware separation
- Connecting Node.js to Supabase PostgreSQL over **verified TLS** (`rejectUnauthorized: true` with CA certificate pinning) and a least-privilege database role
- Hashing passwords with **Argon2id** (`argon2`), screening against common/breached passwords (optional Have I Been Pwned k-anonymity check), and preventing password reuse
- Validating and normalizing (`NFKC`) request payloads strictly with `zod` (`.strict()`) to block unexpected fields and malformed inputs
- Managing HTTP-only session cookies (`__Host-sid` in production HTTPS, `sid` in local dev) with sliding + absolute session lifetimes, session ID regeneration, and **cross-device session revocation** on password change or account deletion
- Defending against user enumeration, race-condition brute-force attacks (`SELECT ... FOR UPDATE` + exponential backoff), password spraying (distributed PostgreSQL `express-rate-limit` store + Nginx `limit_req_zone`), and CSRF (`Origin`/`Referer` verification + `SameSite=Strict`)
- Emitting structured JSON security audit logs with `pino` and `pino-http` (with automatic secret redaction) and preventing stack-trace leaks via a global error handler
- Running 3 hardened Express replicas (`read_only`, `cap_drop: [ALL]`, `no-new-privileges`) behind an Nginx load balancer with Docker Compose

## Tech Stack

| Category | Technology | Purpose |
| :--- | :--- | :--- |
| Runtime | Node.js | Executes JavaScript on the server |
| Framework | Express.js (v5) | Handles HTTP requests, JSON parsing, and API routing |
| Database | PostgreSQL (Supabase) | Stores user accounts, persistent sessions, recovery codes, and shared rate limits |
| Database Driver | `pg` (`node-postgres`) | Connects Express to Supabase PostgreSQL via a verified-TLS connection pool |
| Session Auth | `express-session` | Issues and validates signed HTTP-only session cookies (`__Host-sid` / `sid`) |
| Session Store | `connect-pg-simple` | Persists sessions in PostgreSQL so logins survive restarts and work across replicas |
| Password Hashing | `argon2` *(or `bcrypt` 12+)* | Hashes and verifies passwords using memory-hard **Argon2id** |
| Input Validation | `zod` | Enforces strict schemas (`.strict()`), length bounds, and Unicode normalization |
| Security Headers | `helmet` | Sets HSTS, CSP, `X-Content-Type-Options`, `X-Frame-Options`, and `Referrer-Policy` |
| Rate Limiting | `express-rate-limit` | Throttles global and auth requests using a shared PostgreSQL store |
| Audit Logging | `pino` & `pino-http` | Produces fast JSON request/security logs with correlation IDs and secret redaction |
| Environment Config | `dotenv` | Loads environment configuration from `.env` |
| Optional MFA / Bot Gate | `otpauth`, `qrcode`, Turnstile | Optional TOTP multi-factor authentication and Cloudflare Turnstile bot challenge |
| Development Tool | `nodemon` | Automatically restarts the server during development |
| Containerization & Proxy | Docker Compose & Nginx | Runs 3 hardened Express containers behind a rate-limiting Nginx load balancer |

## Project File Structure

```text
express-secure-auth/
├── certs/
│   └── prod-ca-2021.crt        # Supabase SSL root CA certificate (for verified DB TLS)
├── nginx/
│   └── nginx.conf              # Nginx reverse proxy, load balancer, rate limits & headers
├── src/
│   ├── config/
│   │   └── db.js               # Verified-TLS PostgreSQL connection pool for Supabase
│   ├── middleware/
│   │   ├── auth.js             # requireAuth guard (absolute session lifetime + active check)
│   │   └── security.js         # Audit logger, CSRF Origin check & PG rate-limit store
│   ├── routes/
│   │   └── auth.routes.js      # Hardened register, login, logout, me, profile, account delete
│   └── utils/
│       └── password.js         # Argon2id config, common-password deny-list & optional HIBP check
├── test/
│   └── security.test.js        # Automated security tests (concurrency, headers, CSRF, payloads)
├── .dockerignore               # Files excluded from Docker image builds
├── .env                        # Local environment secrets (excluded from Git)
├── .env.example                # Example environment variables template
├── .gitignore                  # Files and folders ignored by Git
├── docker-compose.yml          # Runs 3 hardened Express instances behind Nginx
├── Dockerfile                  # Non-root production Node.js container image
├── GUIDE.md                    # Complete step-by-step hardened implementation guide
├── LICENSE                     # Open-source MIT License
├── package.json                # Project metadata, scripts, and dependencies
├── README.md                   # Project overview and setup tutorial
└── server.js                   # Express app entry point, Helmet, sessions & global error handler
```

## Setup Tutorial

### 1. Prerequisites

- [Node.js](https://nodejs.org/) v18 or newer installed on your machine
- A free [Supabase](https://supabase.com/) account for the PostgreSQL database
- An API client such as Postman, Thunder Client, or `curl`

### 2. Clone the Repository and Install Dependencies

```bash
git clone https://github.com/samsonjeff/express-secure-auth.git
cd express-secure-auth
npm install
npm install helmet express-rate-limit zod argon2 pino pino-http
```

*(Optional for TOTP MFA: `npm install otpauth qrcode`.)*

### 3. Prepare the Supabase Database & SSL Certificate

1. Create a new project in your Supabase Dashboard and save your database password.
2. Open **SQL Editor** in Supabase, create a new query, and run the SQL below to create the required tables, indexes, and Row Level Security (RLS) rules:

```sql
CREATE TABLE IF NOT EXISTS public.users (
  id SERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL CHECK (email = LOWER(email)),
  password_hash TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  lockout_count INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  password_changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_secret_enc TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_recovery_codes (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "IDX_recovery_codes_user_id"
  ON public.user_recovery_codes (user_id);

CREATE TABLE IF NOT EXISTS public."session" (
  sid VARCHAR NOT NULL COLLATE "default",
  sess JSON NOT NULL,
  expire TIMESTAMP(6) NOT NULL,
  CONSTRAINT session_pkey PRIMARY KEY (sid)
);

CREATE INDEX IF NOT EXISTS "IDX_session_expire"
  ON public."session" (expire);

CREATE INDEX IF NOT EXISTS "IDX_session_user_id"
  ON public."session" ((sess->>'userId'));

CREATE TABLE IF NOT EXISTS public.rate_limits (
  key TEXT PRIMARY KEY,
  hits INTEGER NOT NULL DEFAULT 1,
  reset_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS "IDX_rate_limits_reset_at"
  ON public.rate_limits (reset_at);

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."session" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
```

*(For production, also create the least-privilege `app_user` role shown in Phase 2 of [GUIDE.md](GUIDE.md) instead of connecting as the `postgres` superuser.)*

3. Click **Connect** at the top of the Supabase Dashboard, select **URI** under Connection String, and choose **Session Pooler** (port `5432`, IPv4 compatible). Keep the URI clean without `?sslmode=require`.
4. Download your Supabase SSL Root CA certificate from **Project Settings → Database → SSL Configuration** and save it at `certs/prod-ca-2021.crt`.

### 4. Configure Environment Variables

Create a `.env` file in the project root folder:

```env
PORT=3000
NODE_ENV=development

# Minimum 32 characters (64 hex chars recommended)
SESSION_SECRET=replace_with_a_long_random_64_char_hex_secret
SESSION_SECRET_PREVIOUS=

# Exact reverse-proxy hop count in production (1 = Nginx only, 2 = Cloudflare/ALB + Nginx)
TRUST_PROXY_HOPS=1

# Comma-separated allowlist for CSRF Origin/Referer checks
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:8080

DATABASE_URL=postgresql://postgres.your_project_ref:your_database_password@aws-0-region.pooler.supabase.com:5432/postgres
PG_SSL_CA_PATH=./certs/prod-ca-2021.crt

# Optional security integrations
HIBP_ENABLED=false
TURNSTILE_SECRET_KEY=
MFA_ENCRYPTION_KEY=

LOG_LEVEL=info
```

URL-encode any special characters in your database password (for example, `@` becomes `%40`).

Generate a strong `SESSION_SECRET` with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 5. Start the Server & Run Tests

For development with automatic restarts:

```bash
npm run dev
```

For production/standard execution:

```bash
npm start
```

Run automated security tests:

```bash
npm test
```

The API listens at `http://localhost:3000`.

### 6. Run with Docker & Nginx Load Balancer (Optional)

Once `server.js` and the routes from [GUIDE.md](GUIDE.md) are implemented, you can run **3 hardened Express containers** (`api-1`, `api-2`, `api-3`) behind an **Nginx load balancer**. Because both sessions (`session`) and rate limits (`rate_limits`) live in Supabase PostgreSQL, session state and brute-force throttling stay synchronized across all replicas.

```bash
docker compose up --build
```

To stop the containers:

```bash
docker compose down
```

> **HTTPS & `__Host-sid` Cookie Note:** `Dockerfile` runs with `NODE_ENV=production`, which enables `secure: true` cookies named `__Host-sid`. Browsers only store and send `secure: true` cookies over **HTTPS**—so in production, terminate TLS at Nginx (port `443`) or behind a managed HTTPS load balancer (Cloudflare, Render, Railway, AWS ALB) that forwards `X-Forwarded-Proto: https`.

## How to Use the API

### Available Endpoints

| Method | Endpoint | Auth Required | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | No | Verifies Express and Supabase database connectivity (`{ "status": "ok" }`) |
| `POST` | `/api/auth/register` | No | Validates input, screens password, and registers user with a uniform `202` anti-enumeration response |
| `POST` | `/api/auth/login` | No | Authenticates credentials (atomic lockout + exponential backoff) and sets session cookie |
| `GET` | `/api/auth/me` | Yes | Returns the profile of the currently authenticated user |
| `PUT` | `/api/auth/profile` | Yes | Updates password, rejects password reuse, **revokes all other sessions**, and rotates current session |
| `POST` | `/api/auth/logout` | Yes / Session | Destroys the current session in PostgreSQL and clears the session cookie |
| `DELETE` | `/api/auth/account` | Yes | Verifies password, revokes all active sessions, and deletes the user account |

### Example Requests Using `curl`

The examples below save the session cookie (`sid` in development, `__Host-sid` in production HTTPS) to `cookies.txt` (`-c cookies.txt`) and send it back on protected routes (`-b cookies.txt`), along with an allowed `Origin` header. On Windows PowerShell, use `curl.exe` instead of `curl`.

#### 1. Check Server and Database Health

```bash
curl http://localhost:3000/api/health
```

#### 2. Register a New Account

```bash
curl -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -d '{"full_name":"Juan Dela Cruz","email":"juan@example.com","password":"StrongUniquePass!2026"}'
```

#### 3. Log In (Issues Session Cookie)

```bash
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -c cookies.txt \
  -d '{"email":"juan@example.com","password":"StrongUniquePass!2026"}'
```

#### 4. Get the Logged-In User (`requireAuth` Protected Route)

```bash
curl http://localhost:3000/api/auth/me -b cookies.txt
```

#### 5. Change Password (Revokes All Other Device Sessions)

```bash
curl -X PUT http://localhost:3000/api/auth/profile \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -b cookies.txt \
  -c cookies.txt \
  -d '{"currentPass":"StrongUniquePass!2026","newPass":"NextStrongUniquePass!2027"}'
```

#### 6. Log Out

```bash
curl -X POST http://localhost:3000/api/auth/logout \
  -H "Origin: http://localhost:3000" \
  -b cookies.txt \
  -c cookies.txt
```

#### 7. Delete Account

```bash
curl -X DELETE http://localhost:3000/api/auth/account \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -b cookies.txt \
  -d '{"password":"NextStrongUniquePass!2027"}'
```

## License

This project is open-source and released under the [MIT License](LICENSE) for anyone who wants to learn secure login and session authentication using Express.js.
