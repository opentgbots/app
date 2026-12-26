/** Tests for the key-value storage. The expected behaviour comes from Telegram's documentation. */

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { KV_TABLE, KvError, createKv } from '../shared/adapter/kv.js';
import { fakeD1 } from './helpers/fake-d1.mjs';

let database;
let kv;
let now; // the tests' own clock, so that they can jump forward in time

beforeEach(() => {
  database = fakeD1();
  database.exec(KV_TABLE);
  database.exec(KV_TABLE); // running it twice must be fine
  now = 1_800_000_000;
  kv = createKv(() => database, () => now);
});

/** Check that a call fails with a KvError of this type. */
const refused = (promise, type) => assert.rejects(promise, (error) => {
  assert.ok(error instanceof KvError, String(error));
  assert.equal(error.type, type);
  return true;
});
const rows = async () => (await database.prepare('SELECT * FROM otb_kv ORDER BY key').run()).results;

test('values come back as they were stored', async () => {
  for (const value of ['', 'text', '5', 0, -3, 1.5, 1e21, true, false, [], [1, null], { a: { b: 'ü😀' } }, "'; DROP TABLE otb_kv; --"]) {
    await kv.set('key', value);
    assert.deepEqual(await kv.get('key'), value);
  }
  assert.equal(await kv.get('other'), null);
});

test('whole numbers are stored without a decimal point', async () => {
  await kv.set('a', 2);
  await kv.incr('b');
  await kv.incr('b');
  assert.deepEqual((await rows()).map((row) => row.value), ['2', '2']);
});

test('what JSON can\'t hold is refused', async () => {
  const circle = {};
  circle.self = circle;
  for (const value of [null, undefined, NaN, Infinity, { a: NaN }, new Map(), [new Set()], new Uint8Array(2), () => 1, { a: 1n }, circle, 2n ** 63n]) {
    await refused(kv.set('key', value), 'INVALID_REQUEST');
  }
  assert.deepEqual(await rows(), []);
});

test('keys and sizes have limits', async () => {
  await kv.set('AZaz09_-.:/', 1);
  await kv.set('k'.repeat(128), 1);
  await refused(kv.set('k'.repeat(129), 1), 'LIMIT_EXCEEDED');
  for (const key of ['', 'a b', 'ü', 'a~', 'a\n', 5, null, undefined]) await refused(kv.get(key), 'INVALID_REQUEST');
  await kv.set('big', 'x'.repeat(65_534)); // plus two quotation marks: exactly 64 KB
  await refused(kv.set('big', 'x'.repeat(65_535)), 'LIMIT_EXCEEDED');
  await refused(kv.set('big', 'ü'.repeat(40_000)), 'LIMIT_EXCEEDED'); // 40,000 letters, but 80,000 bytes
});

test('getMany keeps the order and handles 100 keys', async () => {
  await kv.set('a', 1);
  await kv.set('c', 3);
  assert.deepEqual(await kv.getMany(['c', 'b', 'a', 'c']), [3, null, 1, 3]);
  assert.deepEqual(await kv.getMany([]), []);
  const keys = Array.from({ length: 101 }, (_, i) => `n${i}`);
  assert.equal((await kv.getMany(keys.slice(1))).length, 100);
  await refused(kv.getMany(keys), 'LIMIT_EXCEEDED');
  await refused(kv.getMany('a'), 'INVALID_REQUEST');
});

test('a value disappears when its time is up', async () => {
  await kv.set('key', 1, { ttl: 60 });
  now += 59;
  assert.equal(await kv.get('key'), 1);
  now += 1;
  assert.equal(await kv.get('key'), null);
  assert.deepEqual(await kv.getMany(['key']), [null]);
  assert.deepEqual((await kv.list()).keys, []);
  assert.equal(await kv.replace('key', 2), false);
  assert.equal(await kv.decr('key'), null);
  assert.equal(await kv.delete('key'), false);
  for (const ttl of [0, -1, 1.5, '60']) await refused(kv.set('key', 1, { ttl }), 'INVALID_REQUEST');
  await refused(kv.set('key', 1, { ttl: 2_592_001 }), 'LIMIT_EXCEEDED');
});

test('writing without a lifetime makes a value permanent', async () => {
  await kv.set('key', 1, { ttl: 60 });
  await kv.set('key', 2);
  now += 1000;
  assert.equal(await kv.get('key'), 2);
});

test('old values are cleaned up by later writes', async () => {
  await kv.set('old', 1, { ttl: 60 });
  await kv.set('stays', 1);
  now += 61;
  await kv.set('new', 1, { ttl: 60 });
  assert.deepEqual((await rows()).map((row) => row.key), ['new', 'stays']);
});

test('add writes only new keys, replace only existing ones', async () => {
  assert.equal(await kv.replace('key', 1), false);
  assert.equal(await kv.add('key', 1, { ttl: 60 }), true);
  assert.equal(await kv.add('key', 2), false);
  assert.equal(await kv.replace('key', 3, { ttl: 60 }), true);
  assert.equal(await kv.get('key'), 3);
  now += 61;
  assert.equal(await kv.add('key', 4), true); // the old value's time is up, so the key counts as new
  assert.equal(await kv.get('key'), 4);
  assert.equal(await kv.delete('key'), true);
  assert.equal(await kv.delete('key'), false);
});

test('counting', async () => {
  assert.equal(await kv.incr('n'), 1);
  assert.equal(await kv.incr('n', 4), 5);
  assert.equal(await kv.incr('n', -7), -2);
  assert.equal(await kv.decr('n', 3), -5);
  assert.equal(await kv.decr('missing'), null);
  assert.equal(await kv.incr('missing', 1, { create: false }), null);
  assert.equal(await kv.get('missing'), null);
  await kv.set('n', 10);
  assert.equal(await kv.incr('n', 1, { create: false }), 11);
});

test('counting only works on whole numbers and leaves other values alone', async () => {
  for (const value of ['text', '5', 1.5, true, [1], { a: 1 }, 1e21]) {
    await kv.set('key', value);
    await refused(kv.incr('key'), 'NOT_A_NUMBER');
    await refused(kv.decr('key'), 'NOT_A_NUMBER');
    assert.deepEqual(await kv.get('key'), value);
  }
  for (const delta of [1.5, '1', NaN, null]) await refused(kv.incr('n', delta), 'NOT_A_NUMBER');
});

test('the lifetime of a counter is set only when it starts', async () => {
  await kv.incr('n', 1, { ttl: 60 });
  now += 30;
  assert.equal(await kv.incr('n', 1, { ttl: 60 }), 2);
  now += 31; // 61 seconds after the start
  assert.equal(await kv.incr('n', 1), 1); // starts again, this time without a lifetime
  now += 1000;
  assert.equal(await kv.get('n'), 1);
});

test('very large whole numbers stay exact as BigInt', async () => {
  const large = 2n ** 53n + 1n;
  await kv.set('n', large);
  assert.equal(await kv.get('n', { bigint: true }), large);
  assert.equal(await kv.incr('n', 2, { bigint: true }), large + 2n);
  assert.deepEqual(await kv.getMany(['n'], { bigint: true }), [large + 2n]);
  assert.equal(await kv.get('n'), Number(large + 2n));
  await kv.set('small', 5);
  assert.equal(await kv.get('small', { bigint: true }), 5);
  await kv.set('n', 2n ** 63n - 1n); // the largest number with 64 bits
  await refused(kv.incr('n'), 'LIMIT_EXCEEDED');
  assert.equal(await kv.get('n', { bigint: true }), 2n ** 63n - 1n);
});

test('compareAndSwap writes only if nothing changed in between', async () => {
  assert.deepEqual(await kv.compareAndSwap('key', null, { step: 1 }), { ok: true, value: { step: 1 } });
  assert.deepEqual(await kv.compareAndSwap('key', null, { step: 9 }), { ok: false, value: { step: 1 } });
  assert.deepEqual(await kv.compareAndSwap('key', { step: 1 }, { step: 2 }), { ok: true, value: { step: 2 } });
  assert.deepEqual(await kv.compareAndSwap('key', { step: 1 }, { step: 3 }), { ok: false, value: { step: 2 } });
  assert.deepEqual(await kv.compareAndSwap('missing', 1, 2), { ok: false, value: null });
});

test('listing goes page by page and in order', async () => {
  for (const key of ['b:2', 'a', 'b:1', 'b:3', 'b_1', 'c']) await kv.set(key, key.toUpperCase());
  const seen = [];
  let cursor = null;
  do {
    const page = await kv.list({ prefix: 'b:', limit: 2, cursor });
    seen.push(page.keys);
    cursor = page.cursor;
  } while (cursor !== null);
  assert.deepEqual(seen, [['b:1', 'b:2'], ['b:3']]);
  assert.deepEqual(await kv.entries({ prefix: 'b:', limit: 1 }), { entries: [['b:1', 'B:1']], cursor: 'b:1' });
  assert.equal((await kv.list()).keys.length, 6);
  assert.equal((await kv.list({ limit: 6 })).cursor, null); // exactly full, and still the last page
  await refused(kv.list({ limit: 0 }), 'INVALID_REQUEST');
});

test('a broken database gives a KvError', async () => {
  const broken = createKv(() => ({ prepare: () => ({ bind: () => ({}) }), batch: async () => { throw new Error('gone'); } }));
  await refused(broken.get('key'), 'UNAVAILABLE');
});
