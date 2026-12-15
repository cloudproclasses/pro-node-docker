import { loadConfig } from '../config.js';
import { createLogger } from '../logger.js';
import { createPostgresRepository } from '../repositories/postgres.js';
import { migrate } from './migrate.js';

const config = loadConfig();
const logger = createLogger(config);

if (!config.database.url) {
  logger.fatal('DATABASE_URL is required to run migrations');
  process.exit(1);
}

const repository = createPostgresRepository(config.database, logger);
try {
  await migrate(repository.pool, logger);
  logger.info('migrations complete');
} catch (err) {
  logger.fatal({ err }, 'migrations failed');
  process.exitCode = 1;
} finally {
  await repository.close();
}
