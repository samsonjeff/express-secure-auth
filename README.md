# express-secure-auth

An open-source authentication REST API built for students and developers who want to learn how to implement basic login and session management using Express.js and PostgreSQL (Supabase).

Instead of storing passwords in plain text or keeping login sessions in temporary server memory, this project demonstrates practical backend fundamentals: hashing passwords with `bcrypt`, storing persistent sessions in PostgreSQL with `connect-pg-simple`, regenerating session IDs after login, and locking accounts temporarily after repeated failed login attempts.

## What You Will Learn

- Setting up an Express.js API server with clean route and middleware separation
- Connecting Node.js to a hosted PostgreSQL database (Supabase) using `pg`
- Registering users and hashing passwords safely with `bcrypt`
- Logging users in and persisting cookie-based sessions with `express-session` and `connect-pg-simple`
- Protecting private routes with a custom `requireAuth` middleware
- Preventing common login vulnerabilities such as session fixation, timing-based email enumeration, and brute-force password guessing
- Scaling multiple Express instances behind an Nginx load balancer using Docker Compose

## Tech Stack

| Category | Technology | Purpose |
| :--- | :--- | :--- |
| Runtime | Node.js | Executes JavaScript on the server |
| Framework | Express.js (v5) | Handles HTTP requests, JSON parsing, and API routing |
| Database | PostgreSQL (Supabase) | Stores registered user accounts and active login sessions |
| Database Driver | `pg` (`node-postgres`) | Connects Express to Supabase PostgreSQL using a connection pool |
| Session Auth | `express-session` | Creates and validates HTTP-only session cookies (`connect.sid`) |
| Session Store | `connect-pg-simple` | Saves `express-session` records inside PostgreSQL instead of RAM |
| Password Hashing | `bcrypt` | Hashes passwords before saving and verifies login credentials |
| Environment Config | `dotenv` | Loads secret configuration from a local `.env` file |
| Development Tool | `nodemon` | Automatically restarts the server when source files change |
| Containerization *(optional)* | Docker & Docker Compose | Packages the API and runs multiple Express containers |
| Load Balancer *(optional)* | Nginx | Distributes requests across multiple Express instances |

## Project File Structure

```text
express-secure-auth/
├── nginx/
│   └── nginx.conf              # Nginx reverse-proxy & multi-instance load balancer config
├── src/
│   ├── config/
│   │   └── db.js               # PostgreSQL connection pool for Supabase
│   ├── middleware/
│   │   └── auth.js             # requireAuth middleware for protected routes
│   └── routes/
│       └── auth.routes.js      # Register, login, logout, session check, password update, account delete
├── .dockerignore               # Files excluded from Docker image builds
├── .env                        # Local environment secrets (excluded from Git)
├── .env.example                # Example environment variables template
├── .gitignore                  # Files and folders ignored by Git
├── docker-compose.yml          # Runs 3 Express instances behind Nginx
├── Dockerfile                  # Production Node.js container image definition
├── LICENSE                     # Open-source MIT License and learning notice
├── package.json                # Project metadata, scripts, and dependencies
├── README.md                   # Project overview and setup tutorial
└── server.js                   # Express application entry point and session configuration
```

## Setup Tutorial

### 1. Prerequisites

- [Node.js](https://nodejs.org/) v18 or newer installed on your machine
- A free [Supabase](https://supabase.com/) account for the PostgreSQL database
- An API client such as Postman, Thunder Client, or `curl` in your terminal

### 2. Clone the Repository and Install Dependencies

```bash
git clone https://github.com/samsonjeff/express-secure-auth.git
cd express-secure-auth
npm install
```

### 3. Prepare the Supabase Database

1. Create a new project in your Supabase Dashboard and save your database password.
2. Open **SQL Editor** in Supabase, create a new query, and run the SQL below to create the `users` and `session` tables:

```sql
CREATE TABLE IF NOT EXISTS public.users (
  id SERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL CHECK (email = LOWER(email)),
  password_hash TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public."session" (
  sid VARCHAR NOT NULL COLLATE "default",
  sess JSON NOT NULL,
  expire TIMESTAMP(6) NOT NULL,
  CONSTRAINT session_pkey PRIMARY KEY (sid)
);

CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON public."session" (expire);

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."session" ENABLE ROW LEVEL SECURITY;
```

3. Click **Connect** at the top of the Supabase Dashboard, select **URI** under Connection String, and choose **Session Pooler** (port `5432`, IPv4 compatible). Copy that connection URI.

### 4. Configure Environment Variables

Create a `.env` file in the project root folder:

```env
PORT=3000
NODE_ENV=development
SESSION_SECRET=replace_this_with_a_long_random_secret_string
DATABASE_URL=postgresql://postgres.your_project_ref:your_database_password@aws-0-region.pooler.supabase.com:5432/postgres
```

Replace `your_database_password` with the database password you set when creating your Supabase project. If your password contains special characters like `@` or `#`, URL-encode them (for example, `@` becomes `%40`).

To generate a random `SESSION_SECRET`, you can run:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 5. Start the Server

For development with automatic restarts (if `nodemon` is installed):

```bash
npm run dev
```

For standard execution:

```bash
npm start
```

The API will start at `http://localhost:3000`.

### 6. Run with Docker & Nginx Load Balancer (Optional)

Once `server.js` and the routes are implemented, you can also run **3 Express instances** (`api-1`, `api-2`, `api-3`) behind an **Nginx load balancer** using Docker Compose. Because sessions are stored in Supabase PostgreSQL (`connect-pg-simple`) rather than in-memory RAM, users stay logged in regardless of which instance handles each request.

```bash
# Build and start 3 Express containers + Nginx load balancer
docker compose up --build
```

The load-balanced API will be available at `http://localhost:8080` (for example, `http://localhost:8080/api/health`). On a Linux VPS (such as a DigitalOcean Droplet), you can set `NGINX_PORT=80` in `.env` to bind directly to port `80`.

To stop the containers:

```bash
docker compose down
```

> **Managed Hosting Note:** You can still deploy this repository directly to managed platforms like **Render** or **Railway** without changing anything—those platforms use their own built-in HTTPS load balancer and ignore `nginx/nginx.conf` and `docker-compose.yml`.

## How to Use the API

### Available Endpoints

| Method | Endpoint | Auth Required | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | No | Checks if Express and the Supabase database are connected |
| `POST` | `/api/auth/register` | No | Creates a new user account and starts a login session |
| `POST` | `/api/auth/login` | No | Authenticates email and password and issues a session cookie |
| `GET` | `/api/auth/me` | Yes | Returns the profile of the currently logged-in user |
| `PUT` | `/api/auth/profile` | Yes | Changes the logged-in user's password |
| `POST` | `/api/auth/logout` | Yes / Session | Destroys the current session and clears the session cookie |
| `DELETE` | `/api/auth/account` | Yes | Confirms password, deletes the user account, and ends the session |

### Example Requests Using `curl`

The examples below save the `connect.sid` session cookie into a local `cookies.txt` file (`-c cookies.txt`) and send it back on authenticated requests (`-b cookies.txt`). On Windows PowerShell, use `curl.exe` instead of `curl`.

#### 1. Check Server and Database Health

```bash
curl http://localhost:3000/api/health
```

#### 2. Register a New Account

```bash
curl -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -c cookies.txt \
  -d '{"full_name":"Juan Dela Cruz","email":"juan@example.com","password":"MyPassword123"}'
```

#### 3. Log In with Existing Credentials

```bash
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -c cookies.txt \
  -d '{"email":"juan@example.com","password":"MyPassword123"}'
```

#### 4. Get the Logged-In User (`requireAuth` Protected Route)

```bash
curl http://localhost:3000/api/auth/me -b cookies.txt
```

#### 5. Change Password

```bash
curl -X PUT http://localhost:3000/api/auth/profile \
  -H "Content-Type: application/json" \
  -b cookies.txt \
  -c cookies.txt \
  -d '{"currentPass":"MyPassword123","newPass":"MyNewPassword456"}'
```

#### 6. Log Out

```bash
curl -X POST http://localhost:3000/api/auth/logout \
  -b cookies.txt \
  -c cookies.txt
```

#### 7. Delete Account

```bash
curl -X DELETE http://localhost:3000/api/auth/account \
  -H "Content-Type: application/json" \
  -b cookies.txt \
  -d '{"password":"MyNewPassword456"}'
```

## License

This project is open-source and released under the [MIT License](LICENSE) for anyone who wants to learn basic login and session authentication using Express.js.
