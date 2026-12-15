// Integration tests against a real PostgreSQL. Skipped unless TEST_DATABASE_URL is set
// (CI provides one through a service container).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import pino from 'pino';
import { migrate } from '../src/db/migrate.js';
import { createPostgresRepository } from '../src/repositories/postgres.js';

const url = process.env.TEST_DATABASE_URL;

describe('postgres repository', { skip: !url && 'TEST_DATABASE_URL not set' }, () => {
  const logger = pino({ level: 'silent' });
  let repo;

  before(async () => {
    repo = createPostgresRepository({ url, poolMax: 2, ssl: false }, logger);
    await migrate(repo.pool, logger);
    await migrate(repo.pool, logger); // idempotent
    await repo.pool.query('TRUNCATE tasks');
  });

  after(async () => {
    await repo?.close();
  });

  it('connects with the password supplied separately (secret-file path)', async () => {
    const parsed = new URL(url);
    const password = decodeURIComponent(parsed.password);
    parsed.password = '';
    const separate = createPostgresRepository(
      { url: parsed.toString(), password, poolMax: 1, ssl: false },
      logger,
    );
    try {
      await separate.ping();
    } finally {
      await separate.close();
    }
  });

  it('creates, reads, updates, lists and deletes tasks', async () => {
    const task = await repo.create({ title: 'integration' });
    assert.equal(task.completed, false);
    assert.equal(task.description, null);

    assert.deepEqual(await repo.get(task.id), task);

    const updated = await repo.update(task.id, { completed: true, description: 'done' });
    assert.equal(updated.completed, true);
    assert.equal(updated.description, 'done');

    const { items, total } = await repo.list({ limit: 10, offset: 0, completed: true });
    assert.equal(total, 1);
    assert.equal(items[0].id, task.id);

    assert.equal(await repo.remove(task.id), true);
    assert.equal(await repo.get(task.id), null);
    assert.equal(await repo.update(task.id, { completed: false }), null);
  });
});
