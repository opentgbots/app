/** Tests for the access check and the one-time owner link. */

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { checkAccess, fingerprint, newOwnerCode, ownerLink } from '../shared/access/access.js';
import { ACCESS_TABLE, GROUPS_TABLE, SAVE_CODE, accessStore } from '../shared/access/d1-store.js';
import { fakeD1 } from './helpers/fake-d1.mjs';

const NOW = 1_800_000_000;
let database;
let store;

beforeEach(() => {
  database = fakeD1();
  database.exec(ACCESS_TABLE);
  database.exec(ACCESS_TABLE); // running it twice must be fine
  database.exec(GROUPS_TABLE + GROUPS_TABLE);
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

// --- Groups (contract version 3) --------------------------------------------------------------------------------------------------

const BOT = 1000;
const [OWNER, FRIEND, STRANGER] = [1, 2, 3];
const HOME = { id: -5, type: 'group' };
const ELSEWHERE = { id: -6, type: 'group' };
/** The group number that Telegram invents for an unseen answer to a button below a posted line. It belongs to no real group. */
const NOWHERE = { id: -999, type: 'supergroup' };

/** Ask the access check of a bot that works in groups. Returns { who, group }. */
async function ask(update, now = NOW) {
  const { who: result, group } = await checkAccess(update, store, now, BOT);
  return { who: result, group };
}
const inGroup = (person, more = {}, chat = HOME) => ({ message: { from: { id: person }, chat, date: NOW, text: 'x', ...more } });
const pressIn = (person, message, instance = 'home') => ({ callback_query: { id: 'c', from: { id: person }, message, chat_instance: instance, data: 'x' } });
const typing = (person) => ({ inline_query: { id: 'q', from: { id: person }, query: '20 Pizza', chat_type: 'group' } });
const adding = (person, chat = HOME) => inGroup(person, { new_chat_members: [{ id: 9 }, { id: BOT }] }, chat);
const HOME_GROUP = { who: 'member', group: { id: -5, chat_id: -5 } };
const UNKNOWN_GROUP = { who: 'member', group: null };
const NOTHING = { who: 'ignored', group: null };

/** Make person 1 the owner, and let them add the bot to the group HOME. */
async function openHome() {
  await who(message(OWNER, `/start ${await offer()}`));
  assert.deepEqual(await ask(adding(OWNER)), HOME_GROUP);
}

test('a group is open only if the owner added the bot', async () => {
  // Nobody owns the bot yet, so nobody may add it either.
  assert.deepEqual(await ask(adding(OWNER)), { who: 'unwanted', group: null });
  await openHome();
  for (const person of [OWNER, FRIEND]) assert.deepEqual(await ask(inGroup(person)), HOME_GROUP);
  assert.deepEqual(await ask({ edited_message: inGroup(FRIEND).message }), HOME_GROUP);
  // Another group, even if the owner writes there.
  assert.deepEqual(await ask(inGroup(OWNER, {}, ELSEWHERE)), NOTHING);
  assert.deepEqual(await ask(adding(FRIEND, ELSEWHERE)), { who: 'unwanted', group: null });
  assert.deepEqual(await ask(inGroup(FRIEND, {}, ELSEWHERE)), NOTHING);
  // A new group that is made together with the bot has its own kind of message.
  const made = (person) => inGroup(person, { group_chat_created: true }, ELSEWHERE);
  assert.equal((await ask(made(FRIEND))).who, 'unwanted');
  assert.deepEqual(await ask(made(OWNER)), { who: 'member', group: { id: -6, chat_id: -6 } });
});

test('a bot that doesn\'t work in groups ignores them, also if the owner adds it', async () => {
  await who(message(OWNER, `/start ${await offer()}`));
  for (const update of [adding(OWNER), adding(FRIEND), inGroup(OWNER), typing(OWNER)]) assert.equal(await who(update), 'ignored');
});

test('in a private chat, a bot for groups still belongs only to its owner', async () => {
  await openHome();
  await ask(inGroup(FRIEND));
  assert.deepEqual(await ask(message(FRIEND, 'hello')), { who: 'stranger', group: null });
  assert.deepEqual(await ask(message(OWNER, 'hello')), { who: 'owner', group: null });
});

test('bots, channels and people without a name are refused in an open group', async () => {
  await openHome();
  assert.deepEqual(await ask({ message: { ...inGroup(FRIEND).message, from: { id: 8, is_bot: true } } }), NOTHING);
  assert.deepEqual(await ask(inGroup(FRIEND, { sender_chat: HOME })), NOTHING);
  assert.deepEqual(await ask({ message: { chat: HOME, date: NOW, text: 'x' } }), NOTHING);
  assert.deepEqual(await ask({ callback_query: { ...pressIn(8, { chat: HOME }).callback_query, from: { id: 8, is_bot: true } } }), NOTHING);
  for (const update of [{}, { channel_post: { chat: { id: -7, type: 'channel' } } }, inGroup(OWNER, {}, { id: -7, type: 'channel' })]) {
    assert.deepEqual(await ask(update), NOTHING);
  }
  // An anonymous administrator looks like a bot of Telegram. That might be anybody.
  const anonymous = adding(OWNER, ELSEWHERE);
  anonymous.message.from = { id: 1087968824, is_bot: true };
  assert.equal((await ask(anonymous)).who, 'unwanted');
});

test('a removed bot forgets who used it, and a stranger can\'t open the group again', async () => {
  await openHome();
  await ask(inGroup(FRIEND));
  assert.deepEqual(await ask(inGroup(FRIEND, { left_chat_member: { id: BOT } })), NOTHING);
  assert.deepEqual(await ask(inGroup(OWNER)), NOTHING);
  assert.deepEqual(await ask(typing(FRIEND)), NOTHING);
  assert.deepEqual(await ask(adding(OWNER)), HOME_GROUP);
  // A supergroup doesn't tell the bot that it was removed. So we hear of it only when somebody adds it again.
  assert.equal((await ask(adding(FRIEND))).who, 'unwanted');
  assert.deepEqual(await ask(inGroup(OWNER)), NOTHING);
});

test('a group keeps our number when Telegram gives it a new one', async () => {
  const moved = { who: 'member', group: { id: -5, chat_id: -100 } };
  const big = { id: -100, type: 'supergroup' };
  // Telegram writes the news in the name of the group, and it comes twice, in any order.
  const news = [inGroup(OWNER, { migrate_to_chat_id: -100 }), inGroup(OWNER, { migrate_from_chat_id: -5, sender_chat: big }, big)];
  await openHome();
  await ask(pressIn(FRIEND, { chat: HOME }));
  for (const update of [...news, ...news.toReversed()]) assert.deepEqual(await ask(update), NOTHING);
  assert.deepEqual(await ask(inGroup(FRIEND, {}, big)), moved);
  assert.deepEqual(await ask(inGroup(FRIEND)), NOTHING); // the old number is history
  // Removed and added again: the number stays, so the bot finds its data.
  await ask(inGroup(OWNER, { left_chat_member: { id: BOT } }, big));
  assert.deepEqual(await ask(adding(OWNER, big)), moved);
  // A group that isn't open doesn't become open by moving.
  await ask(inGroup(STRANGER, { migrate_to_chat_id: -101 }, ELSEWHERE));
  assert.deepEqual(await ask(inGroup(STRANGER, {}, { id: -101, type: 'supergroup' })), NOTHING);
});

test('a button is recognised by its group, or by what stands for the group', async () => {
  await openHome();
  const withoutGroup = [undefined, { chat: NOWHERE, ephemeral_message_id: 4 }];
  // Before any button named the group, we only know that the friend belongs to some open group.
  for (const from of withoutGroup) assert.deepEqual(await ask(pressIn(FRIEND, from)), NOTHING);
  await ask(inGroup(FRIEND));
  for (const from of withoutGroup) assert.deepEqual(await ask(pressIn(FRIEND, from)), UNKNOWN_GROUP);
  // The first normal button teaches us the rest.
  assert.deepEqual(await ask(pressIn(OWNER, { chat: HOME })), HOME_GROUP);
  for (const from of withoutGroup) assert.deepEqual(await ask(pressIn(FRIEND, from)), HOME_GROUP);
  for (const from of withoutGroup) assert.deepEqual(await ask(pressIn(9, from)), HOME_GROUP); // somebody new in this group
  // A line that a friend has posted somewhere else: people there are strangers.
  for (const from of withoutGroup) assert.deepEqual(await ask(pressIn(STRANGER, from, 'elsewhere')), NOTHING);
  // A normal button of a group that isn't open, even from the owner.
  assert.deepEqual(await ask(pressIn(OWNER, { chat: ELSEWHERE }, 'elsewhere')), NOTHING);
});

test('typing behind the bot\'s name is only for people from an open group', async () => {
  assert.deepEqual(await ask(typing(null)), NOTHING); // nobody owns the bot yet
  await openHome();
  assert.deepEqual(await ask(typing(OWNER)), UNKNOWN_GROUP);
  assert.deepEqual(await ask(typing(FRIEND)), NOTHING);
  await ask(pressIn(FRIEND, { chat: HOME }));
  assert.deepEqual(await ask(typing(FRIEND)), UNKNOWN_GROUP);
  // Whoever leaves is a stranger again. The bot hears of it as well.
  assert.deepEqual(await ask(inGroup(FRIEND, { left_chat_member: { id: FRIEND } })), HOME_GROUP);
  assert.deepEqual(await ask(typing(FRIEND)), NOTHING);
});

test('an old unseen message is refused, because Telegram sends some of them twice', async () => {
  await openHome();
  const unseen = inGroup(FRIEND, { ephemeral_message_id: 4 });
  assert.deepEqual(await ask(unseen, NOW + 15), HOME_GROUP);
  assert.deepEqual(await ask(unseen, NOW + 16), NOTHING);
  assert.deepEqual(await ask(inGroup(FRIEND), NOW + 3600), HOME_GROUP); // a normal message may have waited
});

test('an owner link does nothing in a group, and the bot never sees its code', async () => {
  await openHome();
  const code = newOwnerCode();
  for (const text of [`/start ${code}`, `/start@some_bot ${code}`]) assert.deepEqual(await ask(inGroup(FRIEND, { text })), NOTHING);
});
