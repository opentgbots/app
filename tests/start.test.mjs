/** Tests for `api`, `sdk` and the start file, which connects Telegram, the access check and the bot. */

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { beforeEach, mock, test } from 'node:test';
import { fingerprint, newOwnerCode } from '../shared/access/access.js';
import { ACCESS_TABLE, SAVE_CODE } from '../shared/access/d1-store.js';
import { BotApiError, createApi } from '../shared/adapter/api.js';
import { InputFile } from '../shared/adapter/files.js';
import { UPDATES_TABLE, isFirstTime } from '../shared/adapter/once.js';
import { REPLIES, createStart } from '../shared/adapter/start.js';
import { CONTRACT, SDK_NAMES } from '../shared/contract/bot-json.js';
import { fakeD1 } from './helpers/fake-d1.mjs';

const TOKEN = '1:invented';
const SECRET = 'webhook-secret';
let env; // what Cloudflare gives a program
let sent; // every call to Telegram that the code under test made
let telegramAnswers; // what our stand-in for Telegram says
let lastUpdate; // the number of the last update, so that each one gets its own, as from Telegram

/** Plays Telegram: remembers the call and gives the prepared answer. */
const send = async (url, options) => {
  sent.push({ url, method: url.split('/').at(-1), parameters: JSON.parse(options.body) });
  return telegramAnswers();
};
const texts = () => sent.map((call) => call.parameters.text);

beforeEach(() => {
  env = { DB: fakeD1(), BOT_TOKEN: TOKEN, WEBHOOK_SECRET: SECRET };
  env.DB.exec(ACCESS_TABLE + UPDATES_TABLE);
  lastUpdate = 0;
  sent = [];
  telegramAnswers = () => Response.json({ ok: true, result: { message_id: 1 } });
  mock.method(console, 'error', () => {}); // the tests cause errors on purpose; keep the output readable
});

const api = () => createApi(() => TOKEN, send);

test('api passes the parameters on and returns only the result', async () => {
  assert.deepEqual(await api().sendMessage({ chat_id: 5, text: 'hi' }), { message_id: 1 });
  assert.deepEqual(sent, [{ url: `https://api.telegram.org/bot${TOKEN}/sendMessage`, method: 'sendMessage', parameters: { chat_id: 5, text: 'hi' } }]);
  await api().getMe();
  assert.deepEqual(sent[1].parameters, {});
});

/**
 * Call `api` with a stand-in for Telegram that reads the request as a real server would: from the bytes that go over the line.
 * Returns the parts of the form. A file becomes { name, type, bytes }.
 */
async function partsOf(work) {
  let form;
  await work(createApi(() => TOKEN, async (url, options) => {
    const request = new Request(url, options);
    assert.match(request.headers.get('Content-Type'), /^multipart\/form-data; boundary=/);
    form = await request.formData();
    return Response.json({ ok: true, result: {} });
  }));
  const parts = {};
  for (const [name, value] of form) {
    parts[name] = typeof value === 'string' ? value : { name: value.name, type: value.type, bytes: [...new Uint8Array(await value.arrayBuffer())] };
  }
  return parts;
}

test('a file travels as a form, and everything beside it keeps its meaning', async () => {
  const everyByte = Uint8Array.from({ length: 256 }, (_, i) => i);
  assert.deepEqual(await partsOf((telegram) => telegram.sendPhoto({
    chat_id: 5,
    photo: new InputFile(everyByte, 'übung "1".png', { type: 'image/png' }),
    caption: 'ü😀 "quoted"\n{not json}',
    has_spoiler: false,
    reply_markup: { inline_keyboard: [[{ text: 'ü', callback_data: 'x' }]] },
    message_thread_id: undefined,
    parse_mode: null,
  })), {
    chat_id: '5',
    photo: { name: 'übung "1".png', type: 'image/png', bytes: [...everyByte] },
    caption: 'ü😀 "quoted"\n{not json}',
    has_spoiler: 'false',
    reply_markup: '{"inline_keyboard":[[{"text":"ü","callback_data":"x"}]]}',
  });
});

test('files inside a list travel as parts of their own', async () => {
  const [a, b] = [1, 2].map((byte) => new InputFile(Uint8Array.of(byte), `${byte}.pdf`));
  const parts = await partsOf((telegram) => telegram.sendMediaGroup({
    chat_id: 5, media: [{ type: 'document', media: a }, { type: 'document', media: b, thumbnail: a }],
  }));
  assert.deepEqual(JSON.parse(parts.media), [
    { type: 'document', media: 'attach://file1' }, { type: 'document', media: 'attach://file2', thumbnail: 'attach://file3' },
  ]);
  assert.deepEqual([parts.file1.bytes, parts.file2.bytes, parts.file3.bytes], [[1], [2], [1]]);
  assert.deepEqual([parts.file2.name, parts.file2.type], ['2.pdf', 'application/octet-stream']);
});

test('a part of a larger piece of memory is sent as only that part', async () => {
  const part = Uint8Array.of(1, 2, 3, 4).subarray(1, 3);
  const { document } = await partsOf((telegram) => telegram.sendDocument({ chat_id: 5, document: new InputFile(part, 'a.bin') }));
  assert.deepEqual(document.bytes, [2, 3]);
});

test('InputFile refuses what isn\'t a file', () => {
  for (const bytes of ['text', [1, 2], new ArrayBuffer(2), null, undefined]) assert.throws(() => new InputFile(bytes, 'a.bin'), /Uint8Array/);
  for (const name of ['', undefined, 5]) assert.throws(() => new InputFile(new Uint8Array(1), name), /file name/);
});

test('a refusal by Telegram becomes a BotApiError with all details', async () => {
  telegramAnswers = () => Response.json({ ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 5 } });
  await assert.rejects(api().sendMessage({}), (error) => {
    assert.ok(error instanceof BotApiError);
    assert.deepEqual([error.code, error.description, error.method, error.parameters.retry_after], [429, 'Too Many Requests', 'sendMessage', 5]);
    return true;
  });
});

test('no error ever contains the bot token', async () => {
  const failures = [
    () => { throw new Error(`can't connect to https://api.telegram.org/bot${TOKEN}/x`); },
    () => new Response('<html>'), // a web page instead of an answer
    () => Response.json({ ok: false, error_code: 401, description: 'Unauthorized' }),
  ];
  for (const failure of failures) {
    telegramAnswers = failure;
    await assert.rejects(api().getMe(), (error) => {
      assert.ok(!`${error.stack} ${JSON.stringify(error)} ${error.cause}`.includes(TOKEN));
      return true;
    });
  }
});

test('a bot can\'t disconnect itself', async () => {
  for (const method of ['setWebhook', 'deleteWebhook', 'DELETEWEBHOOK', 'getUpdates', 'logOut', 'close', 'getFileContent']) {
    await assert.rejects(api()[method]());
  }
  assert.deepEqual(sent, []);
  assert.equal((await Promise.resolve(api())).then, undefined); // `await api` must not hang or call Telegram
});

/** Send the program an update, as Telegram would. */
const deliver = (program, update, secret = SECRET) => program.fetch(new Request('https://bot.example', {
  method: 'POST', headers: secret === null ? {} : { 'X-Telegram-Bot-Api-Secret-Token': secret }, body: JSON.stringify(update),
}), env);
const message = (person, text) => ({ update_id: ++lastUpdate, message: { text, from: { id: person }, chat: { id: person, type: 'private' } } });
/** Make person 1 the owner. */
async function claim(program) {
  const code = newOwnerCode();
  await env.DB.prepare(SAVE_CODE).bind(await fingerprint(code), Date.now() / 1000 + 600).run();
  return deliver(program, message(1, `/start ${code}`));
}

test('only the owner reaches the bot', async () => {
  const seen = [];
  const program = createStart({ message: (m, ctx) => { seen.push([m.text, ctx.update.update_id]); } }, 'test 1.0.0', send);
  assert.equal(await (await deliver(program, message(2, 'hello'))).text(), 'stranger');
  assert.deepEqual(texts(), [REPLIES.stranger]);
  assert.equal(await (await claim(program)).text(), 'claimed');
  await deliver(program, message(1, 'hello'));
  await deliver(program, message(2, 'hello'));
  // The new owner's link arrives as a plain /start, so that the bot can greet them.
  assert.deepEqual(seen, [['/start', 2], ['hello', 3]]);
});

test('requests that aren\'t from Telegram are refused', async () => {
  const program = createStart({ message: assert.fail }, 'test 1.0.0', send);
  for (const secret of ['wrong', '', null]) assert.equal((await deliver(program, message(1, 'x'), secret)).status, 403);
  // Even a broken install, without any secret, must not let anyone in.
  for (const missing of [undefined, '']) {
    env.WEBHOOK_SECRET = missing;
    for (const secret of ['', 'undefined', null]) assert.equal((await deliver(program, message(1, 'x'), secret)).status, 403);
  }
  assert.deepEqual(sent, []);
});

test('a visitor sees which version is running', async () => {
  const program = createStart({}, 'test 1.0.0', send);
  assert.equal(await (await program.fetch(new Request('https://bot.example'), env)).text(), 'OpenTgBots: test 1.0.0');
});

test('if the bot fails, the owner is told and Telegram doesn\'t send the message again', async () => {
  const program = createStart({
    message: async (m) => { if (m.text !== '/start') throw new Error('a mistake in the bot'); },
    callback_query: () => { throw new Error('another one'); },
  }, 'test 1.0.0', send);
  await claim(program);
  assert.equal((await deliver(program, message(1, 'x'))).status, 200);
  await deliver(program, { update_id: 90, callback_query: { from: { id: 1 }, message: { chat: { id: 1, type: 'private' } } } });
  assert.deepEqual(texts(), [REPLIES.failed, REPLIES.failed]);
  assert.equal(sent[1].parameters.chat_id, 1);
  // The same when not even that message can be sent.
  telegramAnswers = () => { throw new Error('offline'); };
  assert.equal((await deliver(program, message(1, 'x'))).status, 200);
  assert.equal((await deliver(program, message(2, 'x'))).status, 200);
});

test('if the database fails before the bot runs, Telegram should try again', async () => {
  env.DB = fakeD1(); // without tables
  await assert.rejects(deliver(createStart({ message: assert.fail }, 'test 1.0.0', send), message(1, 'x')));
});

test('a message that Telegram sends again is not handled again', async () => {
  let handled = 0;
  const program = createStart({ message: () => { handled += 1; } }, 'test 1.0.0', send);
  await claim(program);
  const update = message(1, 'lunch 12');
  assert.equal(await (await deliver(program, update)).text(), 'owner');
  const again = await deliver(program, update);
  assert.deepEqual([again.status, await again.text()], [200, 'repeated']); // 200 makes Telegram stop
  assert.equal(handled, 2); // /start and the message, each once
  assert.deepEqual(texts(), [REPLIES.repeated]);
  // The same text in a new message is a new message.
  await deliver(program, message(1, 'lunch 12'));
  assert.equal(handled, 3);
  // The note about a button press goes to the chat of its message.
  const press = { update_id: 92, callback_query: { from: { id: 1 }, message: { chat: { id: 1, type: 'private' } } } };
  await deliver(program, press);
  await deliver(program, press);
  assert.deepEqual(texts(), [REPLIES.repeated, REPLIES.repeated]);
});

test('message numbers are remembered for two days, and strangers leave none', async () => {
  const day = 24 * 60 * 60;
  assert.equal(await isFirstTime(env.DB, 5, 1000), true);
  assert.equal(await isFirstTime(env.DB, 5, 1000 + 2 * day), false);
  assert.equal(await isFirstTime(env.DB, 6, 1001 + 2 * day), true);
  const count = async () => (await env.DB.prepare('SELECT count(*) AS n FROM otb_updates').first()).n;
  assert.equal(await count(), 1); // number 5 is forgotten
  await deliver(createStart({ message: assert.fail }, 'test 1.0.0', send), message(2, 'hello'));
  assert.equal(await count(), 1);
});

test('updates the bot has no function for are dropped quietly', async () => {
  const program = createStart({ message: () => {} }, 'test 1.0.0', send);
  await claim(program);
  assert.equal((await deliver(program, { update_id: 91, edited_message: message(1, 'x').message })).status, 200);
  assert.deepEqual(sent, []);
});

test('a bot can\'t reach the internet directly', async () => {
  // Importing start.js above was enough to switch it off.
  await assert.rejects(fetch('https://example.com'), /tried to contact a website/);
});

test('sdk has exactly the names that the contract promises', async () => {
  // 'cloudflare:workers' exists only on Cloudflare. This hook gives Node a small replacement for it.
  registerHooks({
    resolve: (name, context, next) => (name === 'cloudflare:workers'
      ? { url: 'data:text/javascript,export const env = {}', shortCircuit: true } : next(name, context)),
  });
  const sdk = await import('../shared/adapter/sdk.js');
  assert.deepEqual(Object.keys(sdk).sort(), [...SDK_NAMES[CONTRACT]].sort());
});
