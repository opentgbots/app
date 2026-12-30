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
import { readBot } from '../command/files.mjs';
import { CATALOG, TAGS, chatIn } from '../botshelf/page/catalog.js';
import { LANGUAGES, wordsFor } from '../botshelf/page/language.js';
import { BOT, addFile, addLine, answersSince, newest, nextNumber, reset, suggested, visible } from './helpers/played-telegram.mjs';

test('the catalog has only tags from the fixed list, and an example for every bot', () => {
  assert.deepEqual(TAGS, ['Files', 'Tools', 'Lists', 'Finance', 'Groups', 'Fun'], 'the list of the plan');
  assert.equal(new Set(CATALOG.map(({ id }) => id)).size, CATALOG.length, 'no bot is there twice');
  assert.equal(CATALOG.at(-1).id, 'hello-world', 'Hello World is the last one');
  for (const { id, tags, chat, beta, onlyEnglish } of CATALOG) {
    // No tag fits Hello World, see catalog.js.
    assert.ok(id === 'hello-world' ? tags.length === 0 : tags.length >= 1 && tags.length <= 3, `${id} has ${tags.length} tags`);
    assert.ok(tags.every((tag) => TAGS.includes(tag)) && new Set(tags).size === tags.length, id);
    // Below version 1.0.0, a bot is still being tested, and people must know that before they get it.
    if (existsSync(folderOf(id))) assert.equal(beta !== undefined, readBot(folderOf(id)).description.version.startsWith('0.'), `${id}: Beta`);
    // A bot with other languages has a file that picks the right one. People must know before if there is none.
    if (existsSync(folderOf(id))) assert.equal(onlyEnglish ?? false, !existsSync(join(folderOf(id), 'tgcloud', 'lib', 'language.js')), `${id}: onlyEnglish`);
    assert.ok(chat[0].bot === undefined && chat.at(-1).bot, `${id}: the person begins, and the bot has the last word`);
    // A misspelt field would simply not be shown.
    const known = ['you', 'from', 'pictures', 'press', 'bot', 'qr', 'file', 'buttons', 'typed', 'alone'];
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

/** The group in which a bot for groups is played: our own number, which never changes, and Telegram's. */
const GROUP = { id: -100, chat_id: -100 };
const PEOPLE = [ANN, ...['Ben', 'Carla'].map((name, i) => ({ id: ANN.id + 1 + i, is_bot: false, first_name: name }))];
/** Does this bot work in groups? Then its example is played in one. */
const isForGroups = (id) => readBot(folderOf(id)).description.access.includes('group');

/** Press the newest button with this text that is still there. Returns what Telegram tells the bot. */
function pressIn(chat, person, text) {
  for (const [number, content] of visible()) {
    const button = content.reply_markup?.inline_keyboard?.flat().find((one) => one.text === text);
    if (!button) continue;
    const which = content.ephemeral_message_parameters ? { ephemeral_message_id: number } : { message_id: number };
    return { callback_query: { id: '1', from: person, data: button.callback_data, chat_instance: '1', message: { ...which, date: THEN, chat } } };
  }
  throw new Error(`there is no button "${text}"`);
}

/** Everything that happens in a group before the example begins: Ann adds the bot, chooses the currency, and everybody joins. */
async function prepareGroup(deliver) {
  const chat = { id: GROUP.chat_id, type: 'group' };
  await deliver({ message: { message_id: nextNumber(), date: THEN, from: ANN, chat, new_chat_members: [BOT] } });
  await deliver(pressIn(chat, ANN, 'EUR'));
  for (const person of PEOPLE) await deliver(pressIn(chat, person, 'I\'m in'));
}

/** Ann types behind the bot's name and taps the first suggestion. Returns the line that appears, in the way of catalog.js. */
async function typeAndPost({ typed }, deliver) {
  await deliver({ inline_query: { id: '1', from: ANN, query: typed, offset: '', chat_type: 'group' } });
  const [{ input_message_content: { message_text: text }, reply_markup }] = suggested();
  const message_id = addLine({ text, reply_markup });
  await deliver({ message: { message_id, date: THEN, from: ANN, chat: { id: GROUP.chat_id, type: 'group' }, via_bot: BOT, text, reply_markup } });
  return { typed, you: text, buttons: rowsOf(reply_markup) };
}

/** The words on the buttons below a message. Buttons that stand beside each other are a list of their own. */
const rowsOf = (markup) => markup.inline_keyboard.map((row) => (row.length === 1 ? row[0].text : row.map(({ text }) => text)));

/** Let the person do one step. Returns what Telegram tells the bot: messages, or the press of a button. */
async function act(step, chat, person) {
  /** Pack a message as Telegram does: https://core.telegram.org/bots/api#message */
  const message = (content) => ({ message: { message_id: nextNumber(), date: THEN, from: person, chat, ...content } });
  if (step.press) return [pressIn(chat, person, step.press)];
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
 * time (that is what "Dt" means), in the language and the time zone of the reader. In our example, that is UTC.
 */
function asSeen({ text, caption, parse_mode: mode }, language) {
  if (mode === undefined) return text ?? caption;
  assert.equal(mode, 'HTML');
  const [place, at] = { en: ['en-GB', 'at'], it: ['it-IT', 'alle'] }[language];
  const show = (seconds, options) => new Intl.DateTimeFormat(place, { timeZone: 'UTC', ...options }).format(seconds * 1000);
  return (text ?? caption)
    .replace(/<tg-time unix="(\d+)" format="Dt">[^<]*<\/tg-time>/g, (_, seconds) => `${show(seconds, { dateStyle: 'long' })} ${at} ${show(seconds, { timeStyle: 'short' })}`)
    .replace(/<\/?code>/g, '')
    .replace(/&(lt|gt|amp);/g, (_, name) => ({ lt: '<', gt: '>', amp: '&' })[name]);
}

/** Write an answer of the bot in the way of catalog.js, so that the two can be compared. */
async function asStep(sent, language) {
  const step = { bot: asSeen(sent, language) };
  if (sent.photo) {
    // The only bot that sends a photo sends a QR code. Read the fields back out of its picture.
    const { fieldsOf, readPng } = await load('qr-code', 'tests/read-qr.mjs');
    const fields = fieldsOf(readPng(new Uint8Array(await sent.photo.arrayBuffer())));
    step.qr = fields.map((row) => row.map((dark) => (dark ? '#' : '.')).join(''));
  }
  if (sent.document) step.file = sent.document.name;
  // A button that asks for something in the place of the keyboard isn't below the message, so it would need its own form here.
  assert.ok(!sent.reply_markup?.keyboard, 'the page can\'t draw this kind of button yet');
  if (sent.reply_markup?.inline_keyboard) step.buttons = rowsOf(sent.reply_markup);
  if (sent.ephemeral_message_parameters) step.alone = true;
  return step;
}

/** Play an example with a bot, for a person whose Telegram has this language. Returns the chat with the bot's real answers. */
async function play(id, chat, language = 'en') {
  reset();
  const person = { ...ANN, language_code: language };
  const handlers = {};
  for (const type of ['message', 'callback_query', 'inline_query']) {
    if (existsSync(join(folderOf(id), 'tgcloud', 'handlers', `${type}.js`))) handlers[type] = (await load(id, `tgcloud/handlers/${type}.js`)).default;
  }
  const group = isForGroups(id) ? GROUP : null;
  const place = group ? { id: group.chat_id, type: 'group' } : { id: ANN.id, type: 'private' };
  /** Give something to the bot, as Telegram would. Our shared code adds which group it is, but Telegram never tells where somebody types. */
  const deliver = (update) => {
    const type = Object.keys(update)[0];
    return handlers[type](update[type], { update, group: type === 'inline_query' ? null : group });
  };
  if (group) await prepareGroup(deliver);
  const real = [];
  for (const step of chat.filter(({ bot }) => bot === undefined)) {
    if (step.typed) {
      real.push(await typeAndPost(step, deliver));
      continue;
    }
    const updates = await act(step, place, person);
    const before = newest();
    // The pictures of an album arrive all at once.
    await Promise.all(updates.map(deliver));
    const answers = answersSince(before);
    real.push(step, ...await Promise.all(answers.map((answer) => asStep(answer, language))));
  }
  return real;
}

for (const [language, { id, chat }] of LANGUAGES.flatMap((one) => CATALOG.map((bot) => [one, bot]))) {
  // The bots live in repos of their own. GitHub fetches them before the tests, see .github/workflows/tests.yml.
  test(`the example of ${id} shows what the bot really answers (${language})`, { skip: !existsSync(folderOf(id)) && 'not on this computer' }, async () => {
    const example = chatIn(chat, wordsFor(language).t);
    assert.deepEqual(await play(id, example, language), example, 'if the bot is right, change the example in botshelf/page/catalog.js, or its translation');
  });
}

test('an example that no longer matches is noticed', { skip: !existsSync(folderOf('hello-world')) && 'not on this computer' }, async () => {
  // Without this, a mistake in the player above could make every example look right.
  const { chat } = CATALOG.find(({ id }) => id === 'hello-world');
  const old = chat.map((step) => (step.bot ? { bot: step.bot.replace('Hello', 'Hi') } : step));
  assert.notDeepEqual(await play('hello-world', old), old);
});
