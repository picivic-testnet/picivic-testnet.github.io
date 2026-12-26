'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');

function serverStartup(network) {
  const script =
    'delete process.env.NETWORK;' +
    (network ? `process.env.NETWORK=${JSON.stringify(network)};` : '') +
    'require("./server.js");';
  return spawnSync(process.execPath, ['-e', script], {
    cwd: __dirname + '/..',
    env: Object.assign({}, process.env, { DATABASE_URL: '' }),
    encoding: 'utf8'
  });
}

test('missing NETWORK fails closed', () => {
  const result = serverStartup();
  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, /NETWORK must be explicitly set/);
});

test('invalid NETWORK fails closed', () => {
  const result = serverStartup('production');
  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, /NETWORK must be explicitly set/);
});

test('MAINNET and TESTNET both start with explicit configuration', () => {
  assert.strictEqual(serverStartup('MAINNET').status, 0);
  assert.strictEqual(serverStartup('TESTNET').status, 0);
});
