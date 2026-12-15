import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { loadConfig } from '../src/config.js';
import { buildConnectionString } from '../src/repositories/postgres.js';

describe('database password secret file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'secrets-'));
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('reads the password and strips trailing newlines only', () => {
    const file = join(dir, 'db_password');
    writeFileSync(file, '  s3cret \r\n');
    const config = loadConfig({ DATABASE_URL: 'postgres://app@db/app', DATABASE_PASSWORD_FILE: file });
    assert.equal(config.database.password, '  s3cret ');
  });

  it('fails clearly when the file is missing or empty', () => {
    assert.throws(
      () => loadConfig({ DATABASE_PASSWORD_FILE: join(dir, 'missing') }),
      /Cannot read DATABASE_PASSWORD_FILE .*ENOENT/,
    );
    const empty = join(dir, 'empty');
    writeFileSync(empty, '\n');
    assert.throws(() => loadConfig({ DATABASE_PASSWORD_FILE: empty }), /is empty/);
  });

  it('embeds any password safely in the connection string', () => {
    const password = 'p@ss:w/rd%41+=?#&';
    const url = buildConnectionString('postgres://app@db:5432/app', password);
    const parsed = new URL(url);
    assert.equal(decodeURIComponent(parsed.password), password);
    assert.equal(parsed.username, 'app');
    assert.equal(parsed.host, 'db:5432');
    assert.equal(parsed.pathname, '/app');
  });

  it('leaves the URL untouched when no password file is given', () => {
    assert.equal(buildConnectionString('postgres://a:b@db/app', undefined), 'postgres://a:b@db/app');
  });
});

describe('loadConfig', () => {
  it('applies defaults', () => {
    const config = loadConfig({});
    assert.equal(config.env, 'development');
    assert.equal(config.port, 3000);
    assert.equal(config.trustProxy, false);
    assert.equal(config.database.url, undefined);
    assert.equal(config.database.ssl, false);
    assert.equal(config.database.migrateOnStart, true);
  });

  it('parses and coerces values', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      PORT: '8080',
      TRUST_PROXY: '1',
      DB_SSL: 'true',
      MIGRATE_ON_START: 'false',
    });
    assert.equal(config.isProduction, true);
    assert.equal(config.port, 8080);
    assert.equal(config.trustProxy, 1);
    assert.equal(config.database.ssl, true);
    assert.equal(config.database.migrateOnStart, false);
  });

  it('rejects invalid values', () => {
    assert.throws(() => loadConfig({ PORT: 'abc' }), /Invalid environment configuration/);
    assert.throws(() => loadConfig({ NODE_ENV: 'staging' }), /NODE_ENV/);
  });

  it('returns a frozen object', () => {
    assert.ok(Object.isFrozen(loadConfig({})));
  });
});
