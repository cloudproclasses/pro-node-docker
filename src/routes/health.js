import { Router } from 'express';

const READY_CHECK_TIMEOUT_MS = 2_000;

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('readiness check timed out')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function healthRouter({ repository, state }) {
  const router = Router();

  // Liveness: the process is up and the event loop is responding.
  router.get('/healthz', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ status: 'ok' });
  });

  // Readiness: the app can serve traffic (dependencies reachable, not draining).
  router.get('/readyz', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (state.shuttingDown) {
      return res.status(503).json({ status: 'shutting_down' });
    }
    try {
      await withTimeout(repository.ping(), READY_CHECK_TIMEOUT_MS);
      res.json({ status: 'ready', storage: repository.kind });
    } catch (err) {
      req.log.warn({ err }, 'readiness check failed');
      res.status(503).json({ status: 'unavailable' });
    }
  });

  return router;
}
