'use strict';
/* Other languages: off without a key; bounded when on. Run: node --test tests/translate.test.js */
const test = require('node:test');
const assert = require('node:assert');
process.env.GOOGLE_TRANSLATE_API_KEY = 'test-only-not-real';
process.env.TRANSLATE_DAILY_CHAR_CAP = '20';
const { loadServer } = require('../testlib/pi-fake');
const t = loadServer({ network: 'mainnet' });
const send = body => t.call('POST', '/api/i18n/translate', { body });

test('translates, keeps order, and does not return the key', async () => {
  const r = await send({ target: 'es', texts: ['Hello', 'World', 'Hello'] });
  assert.deepStrictEqual(r.body.translations, ['es:Hello', 'es:World', 'es:Hello']);
  assert.ok(!JSON.stringify(r.body).includes('test-only-not-real'));
});
test('bad input is refused', async () => {
  assert.strictEqual((await send({ target: 'es;x', texts: ['a'] })).statusCode, 400);
  assert.strictEqual((await send({ target: 'es', texts: ['x'.repeat(501)] })).statusCode, 400);
});
test('the daily character cap holds; cached text stays free', async () => {
  assert.strictEqual((await send({ target: 'es', texts: ['a much longer sentence'] })).statusCode, 429);
  assert.strictEqual((await send({ target: 'es', texts: ['Hello'] })).statusCode, 200);
});
