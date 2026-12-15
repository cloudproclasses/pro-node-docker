# pro-node-docker

A production-ready, containerized Node.js REST API: a small **Tasks** service built with Express 5 and PostgreSQL, packaged with Docker following container and Node.js production best practices.

## Quick start

### With Docker Compose (app + PostgreSQL)

First create the database password as a secret file. It is git-ignored and never baked into the image.

```bash
# Linux / macOS
mkdir -p secrets && openssl rand -base64 24 > secrets/db_password.txt && chmod 644 secrets/db_password.txt
```

```powershell
# Windows PowerShell
New-Item -ItemType Directory -Force secrets | Out-Null; $b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) | Set-Content -NoNewline secrets/db_password.txt
```

Then start the stack:

```bash
docker compose up --build -d
curl http://localhost:3000/readyz
```

`.env` is optional and holds only non-secret settings (see `.env.example`).

### How the password is handled

Compose mounts `secrets/db_password.txt` into both containers at `/run/secrets/db_password`:

- **Postgres** reads it through `POSTGRES_PASSWORD_FILE`, a convention supported by the official image.
- **The app** reads it through `DATABASE_PASSWORD_FILE` and adds it to the connection settings in memory. `DATABASE_URL` itself contains no password.

The password therefore never appears in environment variables, `docker inspect`, `docker compose config` or the image. Compare:

```bash
docker inspect pro-node-docker-app-1 --format '{{json .Config.Env}}'   # no password
docker compose exec app cat /run/secrets/db_password                    # only inside the container
```

Compose without Swarm bind-mounts the file with its host permissions. On Linux it must be readable by the container users (uid 1000 for the app, uid 70 for Postgres), hence `chmod 644`. Docker Desktop on Windows and macOS needs no change. In production, use your platform's secret store (Kubernetes Secrets, AWS Secrets Manager, Azure Key Vault, …) mounted as a file in the same way.

### Locally with Node 26

```bash
npm ci
npm run dev                   # in-memory storage unless DATABASE_URL is set
```

## API

Base path: `/api/v1/tasks`

| Method | Path   | Description                                                      |
| ------ | ------ | ---------------------------------------------------------------- |
| GET    | `/`    | List tasks. Query: `limit` (1–100, default 20), `offset`, `completed=true\|false` |
| POST   | `/`    | Create `{ "title": string, "description"?: string, "completed"?: boolean }` |
| GET    | `/:id` | Get one task                                                     |
| PATCH  | `/:id` | Update any of `title`, `description`, `completed`                |
| DELETE | `/:id` | Delete a task (204)                                              |

```bash
curl -X POST http://localhost:3000/api/v1/tasks \
  -H 'Content-Type: application/json' -d '{"title":"Ship it"}'
```

Errors share one shape: `{ "error": { "status", "message", "requestId", "details"? } }`.

### Operational endpoints

| Path       | Purpose                                                                 |
| ---------- | ----------------------------------------------------------------------- |
| `/healthz` | Liveness: the process is up. Used by the Docker `HEALTHCHECK`.          |
| `/readyz`  | Readiness: database reachable and not shutting down (503 otherwise).    |
| `/`        | Service name and version.                                               |

## Configuration

All configuration comes from environment variables and is validated at startup; the process refuses to start on invalid values.

| Variable                | Default       | Notes                                                    |
| ----------------------- | ------------- | -------------------------------------------------------- |
| `NODE_ENV`              | `development` | `development`, `test` or `production`                    |
| `HOST` / `PORT`         | `0.0.0.0` / `3000` |                                                     |
| `LOG_LEVEL`             | `info`        | pino level                                               |
| `DATABASE_URL`          | _unset_       | PostgreSQL URL, ideally without a password; unset means in-memory storage |
| `DATABASE_PASSWORD_FILE`| _unset_       | File containing the DB password (e.g. `/run/secrets/db_password`); overrides any password in the URL |
| `DB_POOL_MAX`           | `10`          |                                                          |
| `DB_SSL`                | `false`       | `true` verifies the server certificate                   |
| `MIGRATE_ON_START`      | `true`        | Runs SQL migrations under an advisory lock               |
| `TRUST_PROXY`           | `false`       | Set to the number of proxy hops (e.g. `1`) behind a load balancer |
| `RATE_LIMIT_WINDOW_MS`  | `60000`       |                                                          |
| `RATE_LIMIT_MAX`        | `100`         | Requests per window per client IP                        |
| `BODY_LIMIT`            | `100kb`       | Maximum JSON body size                                   |
| `KEEP_ALIVE_TIMEOUT_MS` | `65000`       | Keep above your load balancer's idle timeout             |
| `REQUEST_TIMEOUT_MS`    | `30000`       |                                                          |
| `SHUTDOWN_TIMEOUT_MS`   | `10000`       | Graceful-shutdown deadline before forcing exit           |

Run migrations on their own with `npm run migrate`, for example as a release step with `MIGRATE_ON_START=false`.

## Production practices included

**Container image**
- Multi-stage build; the runtime image contains only production dependencies installed with `npm ci` from the lockfile.
- Small `node:26-alpine` base; npm, npx, corepack and yarn removed from the runtime image.
- Runs as the unprivileged `node` user; application files are root-owned and read-only to it.
- `tini` as PID 1 for correct signal forwarding and zombie reaping.
- `HEALTHCHECK` that uses Node itself (no curl or wget in the image).
- Strict `.dockerignore`, OCI labels, BuildKit npm cache.

**Runtime hardening (compose)**
- Read-only root filesystem with a tmpfs `/tmp`, all Linux capabilities dropped, `no-new-privileges`.
- CPU and memory limits, log rotation, restart policy.
- Database not published to the host; app waits for a healthy database.
- The database password is a file-based Docker secret mounted at `/run/secrets`, never an environment variable. It is git-ignored and excluded from the build context.

**Application**
- Graceful shutdown on SIGTERM/SIGINT: readiness flips to 503, in-flight requests drain, the DB pool closes, with a hard deadline.
- Separate liveness and readiness probes.
- Structured JSON logs (pino) with request IDs (honours an incoming `X-Request-Id`) and redaction of auth headers and cookies.
- Security headers (helmet), rate limiting, request body size limits, strict input validation (zod).
- Internal error details never leak to clients; unhandled rejections and exceptions crash fast so the orchestrator restarts the container.
- Tuned HTTP keep-alive, header and request timeouts.
- Parameterized SQL, connection-pool limits and timeouts, idempotent migrations.

**Delivery**
- GitHub Actions: lint, unit tests, PostgreSQL integration tests, `npm audit`, image build, container smoke test (non-root and clean-shutdown checks), Trivy vulnerability scan, and a push to GHCR on `main`.
- Dependabot for npm, Docker and GitHub Actions.

## Project layout

```
src/
  app.js              Express app (middleware, routes, error handling)
  server.js           HTTP server, timeouts, graceful shutdown
  config.js           Validated environment configuration
  logger.js           pino logger
  errors.js           HttpError, 404 and error handlers
  healthcheck.js      Docker HEALTHCHECK probe
  routes/             health and tasks routes
  repositories/       PostgreSQL and in-memory storage
  db/                 migration runner and CLI
migrations/           SQL migrations
test/                 node:test suites (Postgres tests need TEST_DATABASE_URL)
```

## Scripts

| Script                  | Description                     |
| ----------------------- | ------------------------------- |
| `npm start`             | Start the server                |
| `npm run dev`           | Start with watch mode and `.env` |
| `npm run migrate`       | Apply database migrations       |
| `npm run lint`          | ESLint                          |
| `npm test`              | Run the tests                   |
| `npm run test:coverage` | Run the tests with coverage     |
