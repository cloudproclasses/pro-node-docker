import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig } from '../src/config.js';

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
