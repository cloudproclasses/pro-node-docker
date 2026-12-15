import pino from 'pino';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createMemoryRepository } from '../src/repositories/memory.js';

export function buildApp({ env = {}, repository = createMemoryRepository(), state } = {}) {
  const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', ...env });
  const logger = pino({ level: 'silent' });
  const appState = state ?? { shuttingDown: false };
  return { app: createApp({ config, logger, repository, state: appState }), repository, state: appState };
}
