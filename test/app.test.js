import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import request from 'supertest';
import { buildApp } from './helpers.js';

describe('health probes', () => {
  it('GET /healthz returns ok', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/healthz').expect(200);
    assert.deepEqual(res.body, { status: 'ok' });
    assert.equal(res.headers['cache-control'], 'no-store');
  });

  it('GET /readyz returns ready when storage is reachable', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/readyz').expect(200);
    assert.equal(res.body.status, 'ready');
  });

  it('GET /readyz returns 503 while shutting down', async () => {
    const { app } = buildApp({ state: { shuttingDown: true } });
    await request(app).get('/readyz').expect(503);
  });

  it('GET /readyz returns 503 when storage is unreachable', async () => {
    const { app } = buildApp({
      repository: { kind: 'broken', ping: async () => { throw new Error('down'); } },
    });
    const res = await request(app).get('/readyz').expect(503);
    assert.equal(res.body.status, 'unavailable');
  });
});

describe('cross-cutting behaviour', () => {
  it('sets security headers and hides X-Powered-By', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/');
    assert.equal(res.headers['x-powered-by'], undefined);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.ok(res.headers['content-security-policy']);
  });

  it('echoes a valid incoming X-Request-Id and generates one otherwise', async () => {
    const { app } = buildApp();
    const echoed = await request(app).get('/').set('X-Request-Id', 'abc-123');
    assert.equal(echoed.headers['x-request-id'], 'abc-123');
    const generated = await request(app).get('/').set('X-Request-Id', 'bad id with spaces');
    assert.match(generated.headers['x-request-id'], /^[0-9a-f-]{36}$/);
  });

  it('returns a JSON 404 for unknown routes', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/nope').expect(404);
    assert.equal(res.body.error.status, 404);
    assert.ok(res.body.error.requestId);
  });

  it('returns 400 for malformed JSON', async () => {
    const { app } = buildApp();
    await request(app)
      .post('/api/v1/tasks')
      .set('Content-Type', 'application/json')
      .send('{"title":')
      .expect(400);
  });

  it('rejects bodies over the size limit', async () => {
    const { app } = buildApp({ env: { BODY_LIMIT: '1kb' } });
    await request(app)
      .post('/api/v1/tasks')
      .send({ title: 'x', description: 'y'.repeat(2048) })
      .expect(413);
  });

  it('hides internal error details', async () => {
    const { app } = buildApp({
      repository: { kind: 'broken', list: async () => { throw new Error('secret db detail'); } },
    });
    const res = await request(app).get('/api/v1/tasks').expect(500);
    assert.equal(res.body.error.message, 'Internal Server Error');
    assert.doesNotMatch(JSON.stringify(res.body), /secret/);
  });

  it('rate limits API requests but never the probes', async () => {
    const { app } = buildApp({ env: { RATE_LIMIT_MAX: '2' } });
    await request(app).get('/api/v1/tasks').expect(200);
    await request(app).get('/api/v1/tasks').expect(200);
    const limited = await request(app).get('/api/v1/tasks').expect(429);
    assert.equal(limited.body.error.status, 429);
    await request(app).get('/healthz').expect(200);
  });
});

describe('tasks API', () => {
  it('supports the full CRUD lifecycle', async () => {
    const { app } = buildApp();

    const created = await request(app)
      .post('/api/v1/tasks')
      .send({ title: '  Write Dockerfile  ', description: 'multi-stage' })
      .expect(201);
    const task = created.body.data;
    assert.equal(task.title, 'Write Dockerfile');
    assert.equal(task.completed, false);
    assert.equal(created.headers.location, `/api/v1/tasks/${task.id}`);

    const fetched = await request(app).get(`/api/v1/tasks/${task.id}`).expect(200);
    assert.deepEqual(fetched.body.data, task);

    const updated = await request(app)
      .patch(`/api/v1/tasks/${task.id}`)
      .send({ completed: true })
      .expect(200);
    assert.equal(updated.body.data.completed, true);
    assert.equal(updated.body.data.title, 'Write Dockerfile');

    await request(app).delete(`/api/v1/tasks/${task.id}`).expect(204);
    await request(app).get(`/api/v1/tasks/${task.id}`).expect(404);
    await request(app).delete(`/api/v1/tasks/${task.id}`).expect(404);
  });

  it('lists tasks newest first with pagination and filtering', async () => {
    const { app } = buildApp();
    for (const title of ['one', 'two', 'three']) {
      await request(app).post('/api/v1/tasks').send({ title, completed: title === 'two' });
    }

    const page = await request(app).get('/api/v1/tasks?limit=2&offset=0').expect(200);
    assert.deepEqual(page.body.data.map((t) => t.title), ['three', 'two']);
    assert.deepEqual(page.body.meta, { total: 3, limit: 2, offset: 0 });

    const done = await request(app).get('/api/v1/tasks?completed=true').expect(200);
    assert.deepEqual(done.body.data.map((t) => t.title), ['two']);
  });

  it('validates input', async () => {
    const { app } = buildApp();

    const missing = await request(app).post('/api/v1/tasks').send({}).expect(400);
    assert.equal(missing.body.error.message, 'Validation failed');
    assert.equal(missing.body.error.details[0].path, 'title');

    await request(app).post('/api/v1/tasks').send({ title: 'x', extra: true }).expect(400);
    await request(app).post('/api/v1/tasks').send({ title: 'x'.repeat(201) }).expect(400);
    await request(app).get('/api/v1/tasks?limit=1000').expect(400);

    const { body } = await request(app).post('/api/v1/tasks').send({ title: 'ok' }).expect(201);
    await request(app).patch(`/api/v1/tasks/${body.data.id}`).send({}).expect(400);
  });

  it('returns 404 for malformed ids', async () => {
    const { app } = buildApp();
    await request(app).get('/api/v1/tasks/not-a-uuid').expect(404);
  });
});
