/**
 * Tests for our own catalog. The most important one plays every example chat of the page with the real bot, so that the page never
 * shows an answer that the bot doesn't give.
 */

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { BOTS } from '../botshelf/package.mjs';
import { CATALOG, TAGS } from '../botshelf/page/catalog.js';
import { addFile, answersSince, newest, nextNumber, reset } from './helpers/played-telegram.mjs';

test('the catalog has only tags from the fixed list, and an example for every bot', () => {
  assert.deepEqual(TAGS, ['Files', 'Tools', 'Lists', 'Finance', 'Groups', 'Fun'], 'the list of the plan');
  assert.equal(new Set(CATALOG.map(({ id }) => id)).size, CATALOG.length, 'no bot is there twice');
  assert.equal(CATALOG.at(-1).id, 'hello-world', 'Hello World is the last one');
  for (const { id, tags, chat } of CATALOG) {
    // No tag fits Hello World, see catalog.js.
    assert.ok(id === 'hello-world' ? tags.length === 0 : tags.length >= 1 && tags.length <= 3, `${id} has ${tags.length} tags`);
    assert.ok(tags.every((tag) => TAGS.includes(tag)) && new Set(tags).size === tags.length, id);
    assert.ok(chat[0].bot === undefined && chat.at(-1).bot, `${id}: the person begins, and the bot has the last word`);
    // A misspelt field would simply not be shown.
    const known = ['you', 'from', 'pictures', 'press', 'bot', 'qr', 'file', 'buttons'];
    for (const step of chat) for (const field of Object.keys(step)) assert.ok(known.includes(field), `${id}: ${field}`);
    for (const { qr } of chat) assert.ok(!qr || qr.every((line) => line.length === qr.length), `${id}: a QR code is a square`);
  }
});

// --- Playing the examples ------------------------------------------------------------------------------------------------------

/** The person in the examples, and the friend whose message is forwarded. Both are invented, as in the tests of the bots. */
const ANN = { id: 9000000000001, is_bot: false, first_name: 'Ann' };
const FRIENDS = { 'Bob Example': { id: 9000000000002, is_bot: false, first_name: 'Bob', last_name: 'Example', username: 'bob_example' } };
/** 28 December 2026, 18:05, in seconds since 1970. */
const THEN = Date.UTC(2026, 11, 28, 18, 5) / 1000;

/** The folder of a bot, next to this repo. */
const folderOf = (id) => BOTS.find((folder) => basename(folder) === id);
/** Load a file of a bot. */
const load = (id, path) => import(pathToFileURL(join(folderOf(id), path)).href);

/** Let the person do one step. Returns what Telegram tells the bot: messages, or the press of a button. */
async function act(step, buttons) {
  /** Pack a message as Telegram does: https://core.telegram.org/bots/api#message */
  const message = (content) => ({ message: { message_id: nextNumber(), date: THEN, from: ANN, chat: { id: ANN.id, type: 'private' }, ...content } });
  if (step.press) {
    const button = buttons.find(({ text }) => text === step.press);
    assert.ok(button, `there is a button "${step.press}"`);
    return [{ callback_query: { id: '1', from: ANN, data: button.callback_data, ...message({}) } }];
  }
  if (step.pictures) {
    const { jpeg } = await load('pictures-to-pdf', 'tests/make-pictures.mjs');
    return Array.from({ length: step.pictures }, (_, i) => {
      const bytes = jpeg({ width: 40 + i });
      addFile(`photo${i}`, bytes);
      return message({ media_group_id: 'album', photo: [{ file_id: `photo${i}`, width: 40 + i, height: 30, file_size: bytes.length }] });
    });
  }
  return [message({
    text: step.you,
    // Telegram recognises web addresses and marks them. In our examples, one is always the whole message.
    ...(/^\S+\.[a-z]+$/.test(step.you) && { entities: [{ type: 'url', offset: 0, length: step.you.length }] }),
    ...(step.from && { forward_origin: { type: 'user', sender_user: FRIENDS[step.from], date: THEN } }),
  })];
}

/**
 * The text of an answer as people see it. Bots may write it with a few marks from HTML. Of a date, Telegram shows the long form and the
 * time (that is what "Dt" means), in the language and the time zone of the reader. In our example, that is English and UTC.
 */
function asSeen({ text, caption, parse_mode: mode }) {
  if (mode === undefined) return text ?? caption;
  assert.equal(mode, 'HTML');
  const show = (seconds, options) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options }).format(seconds * 1000);
  return (text ?? caption)
    .replace(/<tg-time unix="(\d+)" format="Dt">[^<]*<\/tg-time>/g, (_, seconds) => `${show(seconds, { dateStyle: 'long' })} at ${show(seconds, { timeStyle: 'short' })}`)
    .replace(/<\/?code>/g, '')
    .replace(/&(lt|gt|amp);/g, (_, name) => ({ lt: '<', gt: '>', amp: '&' })[name]);
}

/** Write an answer of the bot in the way of catalog.js, so that the two can be compared. */
async function asStep(sent) {
  const step = { bot: asSeen(sent) };
  if (sent.photo) {
    // The only bot that sends a photo sends a QR code. Read the fields back out of its picture.
    const { fieldsOf, readPng } = await load('qr-code', 'tests/read-qr.mjs');
    const fields = fieldsOf(readPng(new Uint8Array(await sent.photo.arrayBuffer())));
    step.qr = fields.map((row) => row.map((dark) => (dark ? '#' : '.')).join(''));
  }
  if (sent.document) step.file = sent.document.name;
  // A button that asks for something in the place of the keyboard isn't below the message, so it would need its own form here.
  assert.ok(!sent.reply_markup?.keyboard, 'the page can\'t draw this kind of button yet');
  const buttons = sent.reply_markup?.inline_keyboard?.flat().map(({ text }) => text);
  if (buttons) step.buttons = buttons;
  return step;
}

/** Play an example with a bot. Returns the chat with the bot's real answers. */
async function play(id, chat) {
  reset();
  const handlers = {};
  for (const type of ['message', 'callback_query']) {
    if (existsSync(join(folderOf(id), 'tgcloud', 'handlers', `${type}.js`))) handlers[type] = (await load(id, `tgcloud/handlers/${type}.js`)).default;
  }
  const real = [];
  let buttons = []; // the ones below the bot's last answer
  for (const step of chat.filter(({ bot }) => bot === undefined)) {
    const updates = await act(step, buttons);
    const before = newest();
    // The pictures of an album arrive all at once.
    await Promise.all(updates.map((update) => { const type = update.callback_query ? 'callback_query' : 'message'; return handlers[type](update[type]); }));
    const answers = answersSince(before);
    buttons = answers.at(-1)?.reply_markup?.inline_keyboard?.flat() ?? [];
    real.push(step, ...await Promise.all(answers.map(asStep)));
  }
  return real;
}

for (const { id, chat } of CATALOG) {
  // The bots live in repos of their own. GitHub fetches them before the tests, see .github/workflows/tests.yml.
  test(`the example of ${id} shows what the bot really answers`, { skip: !existsSync(folderOf(id)) && 'not on this computer' }, async () => {
    assert.deepEqual(await play(id, chat), chat, 'if the bot is right, change the example in botshelf/page/catalog.js');
  });
}

test('an example that no longer matches is noticed', { skip: !existsSync(folderOf('hello-world')) && 'not on this computer' }, async () => {
  // Without this, a mistake in the player above could make every example look right.
  const { chat } = CATALOG.find(({ id }) => id === 'hello-world');
  const old = chat.map((step) => (step.bot ? { bot: step.bot.replace('Hello', 'Hi') } : step));
  assert.notDeepEqual(await play('hello-world', old), old);
});
