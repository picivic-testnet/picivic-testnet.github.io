'use strict';
/* Sample projects exist on Testnet only. Mainnet's built-in catalog is empty. */
const test = require('node:test');
const assert = require('node:assert');
const { loadServer } = require('../testlib/pi-fake');
const t = loadServer({ network: 'testnet' });
test('Testnet keeps the built-in sample catalog', () => { assert.ok(t.server.projectCatalog.size >= 1); });
