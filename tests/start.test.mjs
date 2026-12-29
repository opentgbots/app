/** Tests for `api`, `sdk` and the start file, which connects Telegram, the access check and the bot. */

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { beforeEach, mock, test } from 'node:test';
import { fingerprint, newOwnerCode } from '../shared/access/access.js';
import { ACCESS_TABLE, GROUPS_TABLE, SAVE_CODE } from '../shared/access/d1-store.js';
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
  env.DB.exec(ACCESS_TABLE + GROUPS_TABLE + UPDATES_TABLE);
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

/** A Telegram that has one file. `file` answers the request for its content, and `getFile` the question where it is. */
function withFile({ file, getFile = () => Response.json({ ok: true, result: { file_id: 'A', file_path: 'photos/file_1.jpg' } }) }) {
  const asked = [];
  const telegram = createApi(() => TOKEN, async (url, options) => {
    asked.push([url, options?.body]);
    return url.includes('/file/') ? file() : getFile();
  });
  return { telegram, asked };
}

test('a bot receives a file as bytes, and never sees its address', async () => {
  const everyByte = Uint8Array.from({ length: 256 }, (_, i) => i);
  const { telegram, asked } = withFile({ file: () => new Response(everyByte) });
  const bytes = await telegram.getFileContent('A');
  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual(bytes, everyByte);
  assert.deepEqual(asked, [
    [`https://api.telegram.org/bot${TOKEN}/getFile`, '{"file_id":"A"}'],
    [`https://api.telegram.org/file/bot${TOKEN}/photos/file_1.jpg`, undefined],
  ]);
});

test('strange signs in the path of a file don\'t change the address', async () => {
  const { telegram, asked } = withFile({
    file: () => new Response('x'), getFile: () => Response.json({ ok: true, result: { file_path: 'documents/a b?c#d%.jpg' } }),
  });
  await telegram.getFileContent('A');
  assert.equal(asked[1][0], `https://api.telegram.org/file/bot${TOKEN}/documents/a%20b%3Fc%23d%25.jpg`);
});

test('if a file can\'t be received, the error says why and never contains the token', async () => {
  const address = `https://api.telegram.org/file/bot${TOKEN}/photos/file_1.jpg`;
  /** A connection that breaks after the first bytes, with an error that contains the address. */
  const broken = () => new Response(new ReadableStream({
    pull(stream) { stream.enqueue(new Uint8Array(3)); stream.error(new Error(`lost ${address}`)); },
  }));
  const cases = [
    [{ getFile: () => Response.json({ ok: false, error_code: 400, description: 'Bad Request: file is too big' }) }, /getFile: 400 .*too big/, 400],
    [{ getFile: () => Response.json({ ok: true, result: { file_id: 'A' } }) }, /did not say where/, undefined],
    [{ file: () => new Response(`no ${address}`, { status: 404 }) }, /getFileContent: 404/, 404],
    [{ file: () => { throw new Error(`can't connect to ${address}`); } }, /could not be reached/, undefined],
    [{ file: broken }, /could not be reached/, undefined],
  ];
  for (const [world, message, code] of cases) {
    await assert.rejects(withFile({ file: assert.fail, ...world }).telegram.getFileContent('A'), (error) => {
      assert.match(error.message, message);
      assert.deepEqual([error instanceof BotApiError, error.code], [code !== undefined, code]);
      assert.ok(!`${error.stack} ${JSON.stringify(error)} ${error.cause}`.includes(TOKEN));
      return true;
    });
  }
});

test('receiving a file needs its file_id, and getFileStream is refused', async () => {
  for (const wrong of [undefined, '', 5, { file_id: 'A' }]) await assert.rejects(api().getFileContent(wrong), /file_id/);
  await assert.rejects(api().getFileStream('A'), /Use getFileContent/);
  assert.deepEqual(sent, []); // Telegram wasn't even asked
});

test('a bot can\'t disconnect itself', async () => {
  for (const method of ['setWebhook', 'deleteWebhook', 'DELETEWEBHOOK', 'getUpdates', 'logOut', 'close']) {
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
  const program = createStart({ message: (m, ctx) => { seen.push([m.text, ctx.update.update_id]); } }, 'test 1.0.0', { send });
  assert.equal(await (await deliver(program, message(2, 'hello'))).text(), 'stranger');
  assert.deepEqual(texts(), [REPLIES.stranger]);
  assert.equal(await (await claim(program)).text(), 'claimed');
  await deliver(program, message(1, 'hello'));
  await deliver(program, message(2, 'hello'));
  // The new owner's link arrives as a plain /start, so that the bot can greet them.
  assert.deepEqual(seen, [['/start', 2], ['hello', 3]]);
});

test('requests that aren\'t from Telegram are refused', async () => {
  const program = createStart({ message: assert.fail }, 'test 1.0.0', { send });
  for (const secret of ['wrong', '', null]) assert.equal((await deliver(program, message(1, 'x'), secret)).status, 403);
  // Even a broken install, without any secret, must not let anyone in.
  for (const missing of [undefined, '']) {
    env.WEBHOOK_SECRET = missing;
    for (const secret of ['', 'undefined', null]) assert.equal((await deliver(program, message(1, 'x'), secret)).status, 403);
  }
  assert.deepEqual(sent, []);
});

test('a visitor sees which version is running', async () => {
  const program = createStart({}, 'test 1.0.0', { send });
  assert.equal(await (await program.fetch(new Request('https://bot.example'), env)).text(), 'OpenTgBots: test 1.0.0');
  assert.deepEqual(sent, [], 'an ordinary visit doesn\'t bother Telegram');
});

test('a bot says whether Telegram still accepts its token, and never which one it is', async () => {
  const program = createStart({}, 'test 1.0.0', { send });
  const ask = async () => (await program.fetch(new Request('https://bot.example/token'), env)).text();
  assert.equal(await ask(), 'OpenTgBots: test 1.0.0, token accepted');
  assert.deepEqual(sent.map(({ method }) => method), ['getMe']);
  const refuse = (code) => () => Response.json({ ok: false, error_code: code, description: 'Unauthorized' });
  for (const [answer, word] of [
    [refuse(401), 'refused'], [refuse(404), 'refused'],
    // Trouble at Telegram says nothing about the token.
    [refuse(429), 'unknown'], [refuse(500), 'unknown'], [() => { throw new Error(`no way to ${TOKEN}`); }, 'unknown'],
  ]) {
    telegramAnswers = answer;
    assert.equal(await ask(), `OpenTgBots: test 1.0.0, token ${word}`);
  }
});

test('if the bot fails, the owner is told and Telegram doesn\'t send the message again', async () => {
  const program = createStart({
    message: async (m) => { if (m.text !== '/start') throw new Error('a mistake in the bot'); },
    callback_query: () => { throw new Error('another one'); },
  }, 'test 1.0.0', { send });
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
  await assert.rejects(deliver(createStart({ message: assert.fail }, 'test 1.0.0', { send }), message(1, 'x')));
});

test('a message that Telegram sends again is not handled again', async () => {
  let handled = 0;
  const program = createStart({ message: () => { handled += 1; } }, 'test 1.0.0', { send });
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
  await deliver(createStart({ message: assert.fail }, 'test 1.0.0', { send }), message(2, 'hello'));
  assert.equal(await count(), 1);
});

test('updates the bot has no function for are dropped quietly', async () => {
  const program = createStart({ message: () => {} }, 'test 1.0.0', { send });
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

// --- Groups (contract version 3) --------------------------------------------------------------------------------------------------

const HOME = { id: -5, type: 'group' };
const now = () => Math.floor(Date.now() / 1000);
/** An update from the group HOME, with a number of its own. */
const news = (person, more) => ({ update_id: ++lastUpdate, message: { from: { id: person }, chat: HOME, date: now(), ...more } });
const addedBy = (person) => news(person, { new_chat_members: [{ id: 1 }] }); // the bot's number is the beginning of its token
const calls = () => sent.map(({ method, parameters }) => [method, parameters]);

/** Make a bot for groups with these handlers. Person 7 owns it and has added it to HOME. */
async function inHome(handlers) {
  await env.DB.prepare('UPDATE otb_access SET owner_id = 7').run();
  const added = createStart({}, 'test 1.0.0', { groups: true, send });
  assert.equal(await (await deliver(added, addedBy(7))).text(), 'member');
  return createStart(handlers, 'test 1.0.0', { groups: true, send });
}

test('a bot for groups learns in which group something happened', async () => {
  const seen = [];
  const note = (name) => (event, { group }) => { seen.push([name, group]); };
  const program = await inHome({ message: note('message'), callback_query: note('press'), inline_query: note('typing') });
  await deliver(program, news(8, { text: 'hi' }));
  await deliver(program, { update_id: 900, callback_query: { id: 'c', from: { id: 8 }, message: { chat: HOME }, chat_instance: 'i' } });
  await deliver(program, { update_id: 901, callback_query: { id: 'd', from: { id: 9 }, inline_message_id: 'x', chat_instance: 'i' } });
  await deliver(program, { update_id: 902, inline_query: { id: 'q', from: { id: 8 }, query: '20' } });
  await deliver(program, message(7, 'private'));
  const group = { id: -5, chat_id: -5 };
  assert.deepEqual(seen, [['message', group], ['press', group], ['press', group], ['typing', null], ['message', null]]);
  assert.deepEqual(sent, []);
});

test('a bot leaves the group if a stranger adds it, and its own code never hears of it', async () => {
  const program = createStart({ message: assert.fail }, 'test 1.0.0', { groups: true, send });
  assert.equal(await (await deliver(program, addedBy(8))).text(), 'unwanted');
  assert.deepEqual(calls(), [['sendMessage', { chat_id: -5, text: REPLIES.unwanted }], ['leaveChat', { chat_id: -5 }]]);
  // Somebody has already removed it, so Telegram refuses both calls. That is no reason to fail.
  telegramAnswers = () => Response.json({ ok: false, error_code: 403, description: 'Forbidden: bot was kicked' });
  assert.equal((await deliver(program, addedBy(8))).status, 200);
});

test('if something fails in a group, only the person who did it hears of it', async () => {
  const fail = () => { throw new Error('broken'); };
  const program = await inHome({ message: fail, edited_message: fail, callback_query: fail, inline_query: fail });
  // Everybody can see this message, so an answer that only one person sees isn't possible. We say nothing.
  await deliver(program, news(8, { text: 'hi' }));
  await deliver(program, { update_id: 910, inline_query: { id: 'q', from: { id: 8 }, query: '20' } });
  assert.deepEqual(sent, []);

  await deliver(program, news(8, { text: '/split', ephemeral_message_id: 4 }));
  assert.deepEqual(calls(), [['sendMessage', { chat_id: -5, text: REPLIES.failed, ephemeral_message_parameters: { receiver_user_id: 8 }, reply_parameters: { ephemeral_message_id: 4 } }]]);

  // The same holds if the first attempt was cut off, and for a button for which Telegram names no group.
  const press = { update_id: 911, callback_query: { id: 'c', from: { id: 8 }, inline_message_id: 'x', chat_instance: 'unknown' } };
  for (const text of [REPLIES.failed, REPLIES.repeated]) {
    sent = [];
    await deliver(program, press);
    assert.deepEqual(calls(), [['answerCallbackQuery', { callback_query_id: 'c' }], ['sendMessage', { text, ephemeral_message_parameters: { callback_query_id: 'c' } }]]);
  }
});
