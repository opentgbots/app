/** Tests for the access check and the one-time owner link. */

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { checkAccess, fingerprint, newOwnerCode, ownerLink } from '../shared/access/access.js';
import { ACCESS_TABLE, SAVE_CODE, accessStore } from '../shared/access/d1-store.js';
import { fakeD1 } from './helpers/fake-d1.mjs';

const NOW = 1_800_000_000;
let database;
let store;

beforeEach(() => {
  database = fakeD1();
  database.exec(ACCESS_TABLE);
  database.exec(ACCESS_TABLE); // running it twice must be fine
  store = accessStore(database);
});

/** Do what the installer does: make a code, save its fingerprint, and return the code. */
async function offer(seconds = 600) {
  const code = newOwnerCode();
  await database.prepare(SAVE_CODE).bind(await fingerprint(code), NOW + seconds).run();
  return code;
}
const message = (person, text, type = 'private') => ({ update_id: 1, message: { text, from: { id: person }, chat: { id: person, type } } });
const who = async (update, now = NOW) => (await checkAccess(update, store, now)).who;

test('owner codes are random and fit into a Telegram link', () => {
  const codes = new Set(Array.from({ length: 1000 }, newOwnerCode));
  assert.equal(codes.size, 1000);
  // Telegram allows A-Z a-z 0-9 _ and -, up to 64 characters.
  for (const code of codes) assert.match(code, /^otb-[A-Za-z0-9_-]{43}$/);
  assert.equal(ownerLink('some_bot', 'otb-x'), 'https://t.me/some_bot?start=otb-x');
});

test('the fingerprint is SHA-256', async () => {
  assert.equal(await fingerprint('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('nobody is the owner before someone opens the link', async () => {
  assert.equal(await who(message(1, 'hello')), 'stranger');
  assert.equal(await who(message(null, 'hello')), 'stranger'); // an empty owner isn't "the owner without a number"
  await offer();
  assert.equal(await who(message(1, '/start')), 'stranger');
  assert.equal(await who(message(1, `/start ${newOwnerCode()}`)), 'stranger');
});

test('the link makes one person the owner, once', async () => {
  const code = await offer();
  assert.equal(await who(message(1, `/start ${code}`)), 'claimed');
  assert.equal(await who(message(1, 'hello')), 'owner');
  assert.equal(await who(message(2, `/start ${code}`)), 'stranger');
  assert.equal(await who(message(2, 'hello')), 'stranger');
  assert.equal(await who(message(1, `/start ${code}`)), 'owner'); // opening the used link again does no harm
});

test('people with very large numbers can own a bot', async () => {
  const person = 2 ** 52 - 1; // Telegram's numbers have up to 52 bits
  assert.equal(await who(message(person, `/start ${await offer()}`)), 'claimed');
  assert.equal(await who(message(person, 'hello')), 'owner');
  assert.equal(await who(message(person - 1, 'hello')), 'stranger');
});

test('an expired link doesn\'t work, and says so', async () => {
  const code = await offer(600);
  assert.equal(await who(message(1, `/start ${code}`), NOW + 600), 'expired');
  assert.equal(await who(message(1, 'hello')), 'stranger');
  assert.equal(await who(message(1, `/start ${code}`), NOW + 599), 'claimed');
});

test('a new link replaces the old one, but never the owner', async () => {
  const old = await offer();
  const code = await offer();
  assert.equal(await who(message(1, `/start ${old}`)), 'stranger');
  assert.equal(await who(message(1, `/start ${code}`)), 'claimed');
  assert.equal(await who(message(2, `/start ${await offer()}`)), 'stranger');
  assert.equal(await who(message(1, 'hello')), 'owner');
});

test('even a valid code can\'t take a bot away from its owner', async () => {
  await who(message(1, `/start ${await offer()}`));
  // SAVE_CODE refuses to do this. Here we go around it, to see that the claim itself refuses as well.
  const code = newOwnerCode();
  await database.prepare('UPDATE otb_access SET code_fingerprint = ?1, code_expires = ?2').bind(await fingerprint(code), NOW + 600).run();
  assert.notEqual(await who(message(2, `/start ${code}`)), 'claimed');
  assert.equal(await who(message(2, 'hello')), 'stranger');
  assert.equal(await who(message(1, 'hello')), 'owner');
});

test('the bot never sees the owner code', async () => {
  const code = await offer();
  for (let i = 0; i < 2; i += 1) { // the first time as "claimed", the second time as "owner"
    const update = message(1, `/start ${code}`);
    const result = await checkAccess(update, store, NOW);
    assert.equal(result.update.message.text, '/start');
    assert.ok(!JSON.stringify(result).includes(code));
    assert.ok(update.message.text.includes(code), 'the original must not be changed');
  }
  // Other /start texts belong to the bot.
  assert.equal((await checkAccess(message(1, '/start abc'), store, NOW)).update.message.text, '/start abc');
});

test('groups are ignored, even with the right link or the owner', async () => {
  const code = await offer();
  assert.equal(await who(message(1, `/start ${code}`, 'group')), 'ignored');
  assert.equal(await who(message(1, `/start ${code}`)), 'claimed');
  for (const type of ['group', 'supergroup', 'channel']) assert.equal(await who(message(1, 'hello', type)), 'ignored');
});

test('button presses and edited messages count only from the owner', async () => {
  await who(message(1, `/start ${await offer()}`));
  const press = (person, chat) => ({ callback_query: { from: { id: person }, message: chat && { chat } } });
  assert.equal(await who(press(1, { id: 1, type: 'private' })), 'owner');
  assert.equal(await who(press(2, { id: 2, type: 'private' })), 'ignored');
  assert.equal(await who(press(1, { id: 5, type: 'group' })), 'ignored');
  assert.equal(await who(press(1, undefined)), 'ignored');
  assert.equal(await who({ edited_message: message(1, 'x').message }), 'owner');
  assert.equal(await who({ edited_message: message(2, 'x').message }), 'ignored');
});

test('unknown kinds of updates are ignored', async () => {
  await who(message(1, `/start ${await offer()}`));
  for (const update of [{}, { inline_query: { from: { id: 1 } } }, { channel_post: { chat: { id: 1, type: 'channel' } } },
    { business_message: message(1, 'x').message }]) assert.equal(await who(update), 'ignored');
});

test('an editing trick can\'t claim the bot', async () => {
  // Only a new message counts as opening the link, not an old one that was edited.
  const code = await offer();
  assert.equal(await who({ edited_message: message(1, `/start ${code}`).message }), 'ignored');
});
