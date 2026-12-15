import { migrate } from '../db/migrate.js';
import { createMemoryRepository } from './memory.js';
import { createPostgresRepository } from './postgres.js';

export async function createRepository(config, logger) {
  if (!config.database.url) {
    if (config.isProduction) {
      logger.warn('DATABASE_URL is not set: using in-memory storage, data will be lost on restart');
    }
    return createMemoryRepository();
  }

  const repository = createPostgresRepository(config.database, logger);
  try {
    await repository.ping();
    if (config.database.migrateOnStart) {
      await migrate(repository.pool, logger);
    }
  } catch (err) {
    await repository.close().catch(() => {});
    throw err;
  }
  return repository;
}
