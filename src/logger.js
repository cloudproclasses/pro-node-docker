import pino from 'pino';

export function createLogger({ logLevel }) {
  return pino({
    level: logLevel,
    base: { service: 'pro-node-docker' },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => ({ level: label }),
    },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
      ],
      censor: '[REDACTED]',
    },
  });
}
