import { STATUS_CODES } from 'node:http';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message ?? STATUS_CODES[status]);
    this.name = 'HttpError';
    this.status = status;
    this.details = details;
    this.expose = status < 500;
  }
}

export function notFoundHandler(req, _res, next) {
  next(new HttpError(404, `Route ${req.method} ${req.path} not found`));
}

// Express identifies error handlers by their four-argument signature.
export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  let status = Number(err.status ?? err.statusCode ?? 500);
  if (!Number.isInteger(status) || status < 400 || status > 599) status = 500;

  if (status >= 500) {
    req.log?.error({ err }, 'request failed');
  }

  const expose = status < 500 && err.expose !== false;
  const body = {
    error: {
      status,
      message: expose ? err.message : STATUS_CODES[status],
      requestId: req.id,
    },
  };
  if (expose && err.details) body.error.details = err.details;

  res.status(status).json(body);
}
