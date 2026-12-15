import { readFileSync } from 'node:fs';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),

  // "false" | "true" | hop count (e.g. "1") | comma-separated list of trusted proxies.
  TRUST_PROXY: z.string().default('false'),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  BODY_LIMIT: z.string().default('100kb'),

  // Should exceed the idle timeout of any load balancer in front of the app.
  KEEP_ALIVE_TIMEOUT_MS: z.coerce.number().int().positive().default(65_000),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),

  // Connection URL without the password, e.g. postgres://app@db:5432/app.
  DATABASE_URL: z.string().min(1).optional(),
  // Path to a file holding the password (e.g. a Docker/Kubernetes secret at /run/secrets/...).
  // Takes precedence over any password embedded in DATABASE_URL.
  DATABASE_PASSWORD_FILE: z.string().min(1).optional(),
  DB_POOL_MAX: z.coerce.number().int().positive().default(10),
  DB_SSL: z.stringbool().default(false),
  MIGRATE_ON_START: z.stringbool().default(true),
});

function parseTrustProxy(value) {
  const v = value.trim().toLowerCase();
  if (v === 'true') return true;
  if (v === 'false' || v === '') return false;
  if (/^\d+$/.test(v)) return Number(v);
  return value;
}

function readSecretFile(name, path) {
  let content;
  try {
    content = readFileSync(path, 'utf8');
  } catch (err) {
    throw new Error(`Cannot read ${name} at ${path}: ${err.code ?? err.message}`, { cause: err });
  }
  // Strip trailing newlines only, matching how the official postgres image reads *_FILE secrets.
  const secret = content.replace(/[\r\n]+$/, '');
  if (!secret) throw new Error(`${name} at ${path} is empty`);
  return secret;
}

export function loadConfig(env = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  const e = result.data;

  const dbPassword = e.DATABASE_PASSWORD_FILE
    ? readSecretFile('DATABASE_PASSWORD_FILE', e.DATABASE_PASSWORD_FILE)
    : undefined;

  return Object.freeze({
    env: e.NODE_ENV,
    isProduction: e.NODE_ENV === 'production',
    host: e.HOST,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    trustProxy: parseTrustProxy(e.TRUST_PROXY),
    rateLimit: Object.freeze({ windowMs: e.RATE_LIMIT_WINDOW_MS, max: e.RATE_LIMIT_MAX }),
    bodyLimit: e.BODY_LIMIT,
    keepAliveTimeoutMs: e.KEEP_ALIVE_TIMEOUT_MS,
    requestTimeoutMs: e.REQUEST_TIMEOUT_MS,
    shutdownTimeoutMs: e.SHUTDOWN_TIMEOUT_MS,
    database: Object.freeze({
      url: e.DATABASE_URL,
      password: dbPassword,
      poolMax: e.DB_POOL_MAX,
      ssl: e.DB_SSL,
      migrateOnStart: e.MIGRATE_ON_START,
    }),
  });
}
