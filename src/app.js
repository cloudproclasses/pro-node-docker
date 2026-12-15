import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { errorHandler, notFoundHandler } from './errors.js';
import { healthRouter } from './routes/health.js';
import { tasksRouter } from './routes/tasks.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const REQUEST_ID_RE = /^[\w.-]{1,128}$/;
const PROBE_PATHS = new Set(['/healthz', '/readyz']);

export function createApp({ config, logger, repository, state = { shuttingDown: false } }) {
  const app = express();

  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');

  app.use(
    pinoHttp({
      logger,
      genReqId(req, res) {
        const incoming = req.headers['x-request-id'];
        const id = typeof incoming === 'string' && REQUEST_ID_RE.test(incoming) ? incoming : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      customLogLevel(_req, res, err) {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
      autoLogging: { ignore: (req) => PROBE_PATHS.has(req.url) },
    }),
  );

  app.use(helmet());

  // Probes are registered before the rate limiter so orchestrators are never throttled.
  app.use(healthRouter({ repository, state }));

  app.use(
    rateLimit({
      windowMs: config.rateLimit.windowMs,
      limit: config.rateLimit.max,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (req, res) =>
        res.status(429).json({
          error: { status: 429, message: 'Too many requests', requestId: req.id },
        }),
    }),
  );

  app.use(express.json({ limit: config.bodyLimit }));

  app.get('/', (_req, res) => {
    res.json({ name: pkg.name, version: pkg.version });
  });

  app.use('/api/v1/tasks', tasksRouter(repository));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
