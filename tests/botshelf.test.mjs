/** Tests for BotShelf: the server, and the page's way to reach the world through it. */

import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { BOTS, packBotShelf } from '../botshelf/package.mjs';
import { createAccess } from '../botshelf/page/access.js';
import { CATALOG } from '../botshelf/page/catalog.js';
import { createChoice } from '../botshelf/page/choice.js';
import { createLetters } from '../botshelf/page/letters.js';
import { pathOf } from '../botshelf/page/portrait.js';
import { designOf } from '../botshelf/page/robot.js';
import { POLICY } from '../botshelf/page/privacy.js';
import { createSend } from '../botshelf/page/send.js';
import { RECORD } from '../botshelf/page/stored.js';
import { createVault } from '../botshelf/page/vault.js';
import { readInitData, readNote, writeNote } from '../botshelf/proof.js';
import { UPDATES, createServer } from '../botshelf/server.js';
import { readShared } from '../command/files.mjs';
import { createCloudflare, tokenLink } from '../installer/cloudflare.js';
import { createInstaller } from '../installer/installer.js';
import { checkDescription } from '../shared/contract/bot-json.js';
import { fakeMailboxes } from './helpers/fake-mailbox.mjs';
import { ACCOUNT, BOT_TOKEN, CLOUDFLARE_TOKEN, fakeWorld } from './helpers/fake-world.mjs';

const ORIGIN = 'https://otb-botshelf.example.workers.dev';
const OUR_TOKEN = '99:botshelf-token-for-tests';
const env = { BOT_TOKEN: OUR_TOKEN, WEBHOOK_SECRET: 'webhook-secret', BOT_USERNAME: 'shelf_bot', OAUTH_CLIENT_ID: 'client' };
const now = () => Math.floor(Date.now() / 1000);

/** Write Telegram's proof, as described in its documentation, but with Node's own cryptography. */
function initDataFor(id, { date = now(), token = OUR_TOKEN } = {}) {
  const fields = { auth_date: String(date), query_id: 'AAA', user: JSON.stringify({ id, first_name: 'Ann & Bob' }) };
  const text = Object.keys(fields).sort().map((name) => `${name}=${fields[name]}`).join('\n');
  const key = createHmac('sha256', 'WebAppData').update(token).digest();
  return new URLSearchParams({ ...fields, hash: createHmac('sha256', key).update(text).digest('hex') }).toString();
}

/** A server whose web requests are written down. `answer` decides what the outside world says. */
function serverWith(answer = () => Response.json({ ok: true, result: {} })) {
  const calls = [];
  const boxes = { ...env, MAILBOX: fakeMailboxes() };
  const server = createServer({ '/page/index.html': { type: 'text/html', text: 'the page' } }, async (url, options = {}) => {
    calls.push({ url, ...options, sent: options.body && JSON.parse(options.body) });
    return answer(url, options);
  });
  const visit = (path, options) => server.fetch(new Request(ORIGIN + path, options), boxes);
  /** Ask as the page does. */
  const ask = (path, question, initData = initDataFor(1)) => visit(path, {
    method: 'POST', headers: { 'X-Telegram-Init-Data': initData }, body: JSON.stringify(question),
  });
  /** Play Telegram. */
  const tell = (update, secret = env.WEBHOOK_SECRET) => visit('/telegram', {
    method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': secret }, body: JSON.stringify(update),
  });
  return { calls, visit, ask, tell };
}
/** The address behind the button of a message that the server sent. */
const buttonOf = (call) => new URL(call.sent.reply_markup.inline_keyboard[0][0].web_app.url);

// --- Who is it? ------------------------------------------------------------------------------------------------

test('Telegram\'s proof is accepted only if it is genuine and fresh', async () => {
  assert.equal((await readInitData(initDataFor(7), OUR_TOKEN)).id, 7);
  assert.equal(await readInitData(initDataFor(7).replace('%22id%22%3A7', '%22id%22%3A8'), OUR_TOKEN), null, 'another person');
  assert.equal(await readInitData(initDataFor(7, { token: '98:other' }), OUR_TOKEN), null, 'another bot');
  assert.equal(await readInitData(initDataFor(7, { date: now() - 90_000 }), OUR_TOKEN), null, 'yesterday');
  for (const nothing of [null, '', 'hash=', 'user=%7B%22id%22%3A7%7D']) assert.equal(await readInitData(nothing, OUR_TOKEN), null);
});

test('a note is accepted only unchanged, in time, and for its own purpose', async () => {
  const note = await writeNote('bot', [5, 7], 60, OUR_TOKEN);
  assert.match(note, /^[\w.-]+$/);
  assert.deepEqual(await readNote('bot', note, OUR_TOKEN), [5, 7]);
  assert.equal(await readNote('bot', note.replace('.7.', '.8.'), OUR_TOKEN), null, 'changed');
  assert.equal(await readNote('sign-in', note, OUR_TOKEN), null, 'another kind');
  assert.equal(await readNote('bot', await writeNote('bot', [5, 7], -1, OUR_TOKEN), OUR_TOKEN), null, 'expired');
  for (const nothing of [null, undefined, '', '.', 'bot']) assert.equal(await readNote('bot', nothing, OUR_TOKEN), null);
});

test('nothing under /api/ works without Telegram\'s proof', async () => {
  const { calls, ask } = serverWith();
  for (const path of ['/api/new-bot', '/api/bot-token', '/api/sign-in', '/api/letter', '/api/letter-done', '/api/maker', '/api/cloudflare/accounts', '/api/bot?at=https://otb-a.b.workers.dev']) {
    assert.equal((await ask(path, {}, 'user=%7B%22id%22%3A1%7D&hash=00')).status, 400, path);
  }
  assert.deepEqual(calls, []);
});

// --- Creating a bot ----------------------------------------------------------------------------------------------

test('whoever creates a bot gets its token, and nobody else does', async () => {
  const { calls, ask, tell } = serverWith((url) => Response.json({ ok: true, result: url.endsWith('getManagedBotToken') ? '5:new' : { id: 'x' } }));

  await ask('/api/new-bot', { name: 'Hello', username: 'hello_bot' });
  assert.equal(calls[0].sent.user_id, 1);
  assert.equal(calls[0].sent.button.request_managed_bot.suggested_username, 'hello_bot');

  const created = { message: { from: { id: 1 }, chat: { id: 1, type: 'private' }, managed_bot_created: { bot: { id: 5, username: 'hello_bot' } } } };
  await tell(created);
  assert.equal(calls[1].sent.chat_id, 1);
  const note = buttonOf(calls[1]).searchParams.get('note');

  assert.deepEqual(await (await ask('/api/bot-token', { note })).json(), { token: '5:new' });
  assert.equal(calls[2].sent.user_id, 5);
  assert.equal((await ask('/api/bot-token', { note }, initDataFor(2))).status, 400, 'somebody else with the same note');
  assert.equal((await ask('/api/bot-token', { note: 'bot.5.1.9999999999.00' })).status, 400, 'an invented note');
  assert.equal(calls.length, 3, 'Telegram was asked for the token only once');
});

test('the open page hears of the yes and of the new bot by itself', async () => {
  const { calls, ask, tell, visit } = serverWith((url) => Response.json({ ok: true, result: url.endsWith('sendMessage') ? { message_id: 77 } : {} }));
  /** Look into the letter box, as the page does. */
  const look = async (kind, person = 1) => (await (await ask('/api/letter', { kind }, initDataFor(person))).json()).letter;
  assert.equal(await look('sign-in'), null);

  const state = await writeNote('sign-in', [1], 60, OUR_TOKEN);
  await visit(`/back?code=abc&state=${state}`);
  assert.deepEqual(await look('sign-in'), { code: 'abc', state, message: 77 });
  assert.equal((await look('sign-in')).code, 'abc', 'looking doesn\'t take the letter out: an answer can get lost on the way');
  assert.equal(await look('sign-in', 2), null, 'another person has another box');
  assert.equal(await look('bot'), null);
  assert.equal(await look('anything'), null);

  await ask('/api/letter-done', { kind: 'sign-in' });
  assert.equal(await look('sign-in'), null);
  const last = calls.at(-1);
  assert.ok(last.url.endsWith('/deleteMessage'), 'the button leaves the chat');
  assert.deepEqual(last.sent, { chat_id: 1, message_id: 77 });

  await tell({ message: { from: { id: 1 }, chat: { id: 1, type: 'private' }, managed_bot_created: { bot: { id: 5, username: 'a_bot' } } } });
  assert.deepEqual(await readNote('bot', (await look('bot')).note, OUR_TOKEN), [5, 1]);
  await ask('/api/new-bot', { name: 'a', username: 'b' });
  assert.equal(await look('bot'), null, 'a second bot doesn\'t get the letter of the first');

  await visit(`/back?error=access_denied&state=${state}`);
  assert.equal((await look('sign-in')).refused, true);
});

test('without internet, the page says so in words that people understand', async () => {
  const broken = [
    async () => { throw new TypeError('Load failed'); }, // what an iPhone says without internet
    async () => new Response('<html>Bad gateway</html>', { status: 502 }), // a web page instead of an answer
  ];
  for (const send of broken) await assert.rejects(createSend('', send).ask('letter'), { message: /Check your internet connection/ });
  // A refusal by our own server keeps its own text.
  const refusal = async () => Response.json({ errors: [{ message: 'expired' }] }, { status: 400 });
  await assert.rejects(createSend('', refusal).ask('letter'), { message: 'expired' });
});

test('every part and button that the page\'s code asks for is in the page', () => {
  const read = (name) => readFileSync(new URL(`../botshelf/page/${name}`, import.meta.url), 'utf8');
  const [html, code] = [read('index.html'), read('page.js')];
  const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id));
  for (const [, id] of code.matchAll(/(?:part|onPress|show)\('([^']+)'/g)) assert.ok(ids.has(id), id);
  // Every section must be on the list, or it would never be hidden again.
  const parts = code.match(/const PARTS = \[(.*)\]/)[1];
  for (const [, id] of html.matchAll(/<section id="([^"]+)"/g)) assert.ok(parts.includes(`'${id}'`), id);
});

test('the page waits for the right letter, through bad connections, until it is told to stop', async () => {
  const answers = [new Error('offline'), null, { state: 'old' }, { state: 'new' }];
  let looks = 0;
  const ask = async () => { const letter = answers[looks]; looks += 1; if (letter instanceof Error) throw letter; return { letter }; };
  // The short pauses between two looks pass at once, and the long one, for a look that never ends, never comes.
  const letters = createLetters(ask, (ms) => (ms < 5000 ? Promise.resolve() : new Promise(() => {})));
  assert.deepEqual(await letters.wait('sign-in', { isRight: ({ state }) => state === 'new', goOn: () => true }), { state: 'new' });
  assert.equal(looks, 4);
  assert.equal(await letters.wait('sign-in', { goOn: () => looks < 6 }), null);

  const silent = createLetters(() => new Promise(() => {}), async () => {});
  assert.equal(await silent.look('bot'), null, 'a request that never ends');
});

test('nothing that could store something for good is connected to the server', () => {
  // The page promises this in stored.js. Whoever connects a database here must change that text first.
  const connected = [...readFileSync(new URL('../botshelf/deploy.mjs', import.meta.url), 'utf8').matchAll(/\{ type: '([a-z_]+)', name:/g)].map(([, type]) => type);
  assert.deepEqual([...new Set(connected)].sort(), ['durable_object_namespace', 'plain_text', 'secret_text']);
  // Cloudflare hands the permanent storage to the constructor. Our box has none, so it never even sees it.
  assert.ok(!/constructor|storage\./.test(readFileSync(new URL('../botshelf/mailbox.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')));
});

test('everybody can read the privacy policy, and it contains the whole record of what we store', async () => {
  const { calls, visit, tell } = serverWith();
  const response = await visit('/privacy');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Content-Security-Policy'), /^default-src 'none'/);
  const html = await response.text();
  // Undo the safe way of writing special characters, and take the links away.
  const text = html.replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (_, number) => String.fromCharCode(number));
  for (const { title, lines } of [...RECORD, ...POLICY]) for (const line of [title, ...lines]) assert.ok(text.includes(line), line);
  for (const [, address] of html.matchAll(/href="(https[^"]+)"/g)) assert.doesNotMatch(address, /[.,]$/, 'a full stop is not part of a link');
  assert.ok(!html.includes('<script') && !text.includes('BotShelf'));

  await tell({ message: { chat: { id: 1, type: 'private' }, text: '/privacy' } });
  assert.ok(calls[0].sent.text.includes(`${ORIGIN}/privacy`));
});

test('people with an Italian Telegram or browser get everything in Italian', async () => {
  const { calls, visit, tell, ask } = serverWith();
  const from = { id: 1, language_code: 'it' };
  const chat = { id: 1, type: 'private' };
  await tell({ message: { from, chat, text: '/start' } });
  assert.match(calls[0].sent.text, /^Scegli un bot/);
  assert.equal(calls[0].sent.reply_markup.inline_keyboard[0][0].text, 'Apri il Bot Shelf');
  await tell({ message: { from, chat, text: '/privacy' } });
  assert.ok(calls[1].sent.text.endsWith(`${ORIGIN}/privacy?lang=it`), 'the browser may have another language than Telegram');
  await tell({ message: { from, chat, managed_bot_created: { bot: { id: 5, username: 'a_bot' } } } });
  assert.match(calls[2].sent.text, /^@a_bot è tuo/);
  assert.equal(calls[2].sent.reply_markup.inline_keyboard[0][0].text, 'Continua');

  const italian = { headers: { 'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8' } };
  for (const [path, options] of [['/privacy?lang=it', {}], ['/privacy', italian]]) {
    const html = await (await visit(path, options)).text();
    assert.ok(html.includes('<html lang="it">') && html.includes('Informativa sulla privacy') && html.includes('Da noi, per sempre: niente'), path);
  }
  assert.match(await (await visit('/privacy?lang=en', italian)).text(), /<html lang="en">.*Privacy policy/s, 'what the link says counts more');
  assert.match(await (await visit('/privacy?lang="><script>')).text(), /<html lang="en">/, 'an invented language never gets into the page');

  const state = await writeNote('sign-in', [1], 60, OUR_TOKEN);
  assert.match(await (await visit(`/back?code=abc&state=${state}`, italian)).text(), /va avanti da sola/);
  assert.equal(calls.at(-1).sent.text, 'Cloudflare ha detto di sì.');
  assert.deepEqual(await (await ask('/api/maker', {})).json(), { username: 'shelf_bot' });
});

test('the picture of a new bot shows the same robot as the shelf', () => {
  // Without a browser, there is nothing to paint on. So we check that every shape of every robot can become a line.
  const kinds = new Set();
  for (let i = 0; i < 200; i += 1) {
    const { shapes, hue } = designOf(`qr-code-${i}`);
    assert.ok(hue >= 0 && hue < 360);
    for (const [shape, attributes] of shapes) {
      kinds.add(`${shape} ${attributes.class ?? ''}`.trim());
      assert.match(pathOf(shape, attributes), /^M[\d.]+ [\d.]+[-\d.MLHVQahvz ]+$/);
    }
  }
  assert.deepEqual([...kinds].sort(), ['circle', 'circle eye', 'circle solid', 'path', 'rect', 'rect eye']);
  assert.deepEqual(designOf('qr-code-1'), designOf('qr-code-1'), 'the same bot always has the same robot');
  assert.throws(() => pathOf('star', {}), /star/);
});

test('the bot says nothing about new or changed bots any more, and doesn\'t ask Telegram for that news', async () => {
  const { calls, tell } = serverWith();
  assert.deepEqual(UPDATES, ['message']);
  // Telegram could still deliver some that were already on their way.
  assert.equal((await tell({ managed_bot: { user: { id: 1 }, bot: { id: 5, username: 'a_bot' } } })).status, 200);
  assert.deepEqual(calls, []);
});

test('only Telegram can tell our bot something', async () => {
  const { calls, tell } = serverWith();
  assert.equal((await tell({ message: { chat: { id: 1, type: 'private' } } }, 'wrong')).status, 403);
  assert.equal(calls.length, 0);
  await tell({ message: { chat: { id: 1, type: 'private' }, text: '/start' } });
  assert.equal(buttonOf(calls[0]).origin, ORIGIN);
});

test('an error never shows our token', async () => {
  const { ask } = serverWith((url) => { throw new Error(`no internet for ${url}`); });
  const text = await (await ask('/api/new-bot', { name: 'a', username: 'b' })).text();
  assert.ok(!text.includes(OUR_TOKEN) && text.includes('try again'), text);
});

// --- The relay -------------------------------------------------------------------------------------------------------

test('the relay goes only where the installer needs to go', async () => {
  const { calls, ask } = serverWith(() => Response.json({}));
  const refused = [
    '/api/cloudflare/user/tokens', `/api/cloudflare/accounts/${ACCOUNT}/members`, `/api/cloudflare/accounts/${ACCOUNT}/workers/workers/shop`,
    `/api/cloudflare/accounts/${ACCOUNT}/workers/workers/otb-a/../../../members`, `/api/cloudflare/accounts/${ACCOUNT}%2Fmembers`,
    '/api/bot?at=https://example.com', '/api/bot?at=http://otb-a.b.workers.dev', '/api/bot?at=https://otb-a.b.workers.dev.example.com',
    '/api/bot?at=https://example.com/otb-a.b.workers.dev', '/api/bot?at=https://otb-a.b.workers.dev/path', '/api/bot',
    '/api/bot?at=https://otb-a.b.workers.dev/token/more', '/api/bot?at=https://otb-a.b.workers.dev/token?a=b', '/api/bot?at=https://otb-a.b.workers.devtoken',
  ];
  for (const path of refused) assert.equal((await ask(path, {})).status, 400, path);
  assert.equal(calls.length, 0);
  assert.equal((await ask(`/api/cloudflare/accounts/${ACCOUNT}/workers/workers/otb-a`, {})).status, 200);
  for (const at of ['https://otb-a.b.workers.dev', 'https://otb-a.b.workers.dev/', 'https://otb-a.b.workers.dev/token']) {
    assert.equal((await ask(`/api/bot?at=${at}`, {})).status, 200, at);
  }
});

test('the relay passes on only the headers that are needed, in both directions', async () => {
  const { calls, visit } = serverWith(() => new Response('{}', { headers: { 'Set-Cookie': 'a=b', 'Content-Type': 'application/json' } }));
  const response = await visit('/api/cloudflare/accounts?page=2', {
    headers: { 'X-Telegram-Init-Data': initDataFor(1), Authorization: 'Bearer secret', Cookie: 'c=d' },
  });
  assert.equal(calls[0].url, 'https://api.cloudflare.com/client/v4/accounts?page=2');
  assert.deepEqual(calls[0].headers, { Authorization: 'Bearer secret' });
  assert.equal(response.headers.get('Set-Cookie'), null);
});

/** A connection like the one of the page: through BotShelf's server, into the fake world. */
function pageIn(world) {
  // Telegram gets forms from the page. The fake world reads JSON, so translate; and check that the browser wouldn't have
  // to ask Telegram for permission first.
  const outside = (url, options) => {
    if (options?.body instanceof FormData) assert.deepEqual(Object.keys(options).sort(), ['body', 'method'], 'nor may a form with a picture');
    if (!(options?.body instanceof URLSearchParams)) return world.send(url, options);
    assert.equal(options.headers, undefined, 'a form for Telegram must not have extra headers');
    const read = (value) => { try { return JSON.parse(value); } catch { return value; } };
    return world.send(url, { ...options, body: JSON.stringify(Object.fromEntries([...options.body].map(([name, value]) => [name, read(value)]))) });
  };
  const server = createServer({}, world.send);
  return createSend(initDataFor(1), (url, options) => (url.startsWith('/')
    ? server.fetch(new Request(ORIGIN + url, options), env) : outside(url, options)));
}

test('the installer works from the page: install, open, check, update, remove', async () => {
  const world = fakeWorld();
  const { forInstaller } = pageIn(world);
  const installer = createInstaller({ cloudflareToken: CLOUDFLARE_TOKEN, shared: readShared(), send: forInstaller, pause: async () => {} });
  const bot = {
    description: { contract: 1, id: 'test-bot', name: 'Test', description: 'Says hello.', version: '1.0.0', access: ['owner'],
      setup: [], websites: [], stores: [], schedules: {}, reads_all_messages: false },
    files: { 'tgcloud/handlers/message.js': 'export default () => {};' },
  };
  const look = { picture: new Blob(['robot']), texts: [{ language: '', description: 'By @shelf_bot', short: 'By @shelf_bot' }], mark: '@shelf_bot' };
  const { link } = await installer.install(bot, { botToken: BOT_TOKEN, look });
  assert.equal(await world.look.pictures[0].file.text(), 'robot', 'the picture arrives');
  assert.equal(world.look.setMyDescription[''], 'By @shelf_bot');
  assert.ok(world.webhook.allowed_updates.includes('message') && world.webhook.drop_pending_updates === true, 'lists and yes/no arrive intact');
  assert.equal(await world.open(1, link), 'claimed');
  assert.equal((await installer.check(bot)).same, true);
  assert.deepEqual(await installer.update(bot), { from: '1.0.0', to: '1.0.0' });
  assert.equal(await installer.stateOf('test-bot'), 'running');
  assert.deepEqual(await installer.remove('test-bot'), { telegram: 'disconnected' });
  assert.deepEqual(await installer.list(), []);
});

// --- Cloudflare's "Authorize" page --------------------------------------------------------------------------------------

/** A sign-in at Cloudflare that behaves as in experiment 8: codes and refresh tokens work once. */
function fakeSignIn() {
  let latest = null; // the only refresh token that works
  let count = 0;
  return async (url, { body }) => {
    const fields = Object.fromEntries(body);
    if (url.endsWith('/revoke')) { latest = null; return new Response(''); }
    const valid = fields.grant_type === 'refresh_token' ? fields.refresh_token === latest : fields.code === 'code' && fields.code_verifier;
    if (!valid || (fields.code && count)) return Response.json({ error: 'invalid_grant' }, { status: 400 });
    count += 1;
    latest = `refresh-${count}`;
    return Response.json({ access_token: `access-${count}`, refresh_token: latest });
  };
}
/** Storage in memory, like a browser window's. */
const memory = (data = new Map()) => ({ data, getItem: (name) => data.get(name) ?? null, setItem: (name, value) => data.set(name, value), removeItem: (name) => data.delete(name) });
/** Telegram's helper, with or without a safe place. */
const telegramWith = (safe) => ({
  isVersionAtLeast: () => Boolean(safe),
  SecureStorage: safe && Object.fromEntries(['getItem', 'setItem', 'removeItem']
    .map((name) => [name, (...values) => { const done = values.pop(); done(null, safe[name](...values)); }])),
});

test('from "Authorize" back into the chat, then renew and forget', async () => {
  const { calls, visit } = serverWith();
  const server = createServer({}, async () => { throw new Error('not needed'); });
  const { ask } = createSend(initDataFor(1), (url, options) => server.fetch(new Request(ORIGIN + url, options), env));
  const safe = memory();
  const vault = createVault(telegramWith(safe), memory());
  const access = createAccess({ vault, ask, origin: ORIGIN, send: fakeSignIn() });

  const link = new URL((await access.link()).link);
  assert.equal((await access.link()).link, link.href, 'an unfinished sign-in is used again');
  const { secret } = JSON.parse(safe.data.get('sign-in'));
  assert.ok(!link.href.includes(secret), 'the link contains only a fingerprint of the random text');
  assert.equal(link.searchParams.get('redirect_uri'), `${ORIGIN}/back`);

  // Cloudflare sends the browser to our server, which sends the code into the chat of the right person.
  const page = await (await visit(`/back?code=code&state=${link.searchParams.get('state')}`)).text();
  assert.match(page, /goes on by itself/);
  assert.ok(!page.includes('BotShelf'), 'people see only the name Open-Source Bots');
  assert.equal(calls[0].sent.chat_id, 1);
  const back = buttonOf(calls[0]).searchParams;

  assert.equal(await access.finish(back.get('code'), 'another-state'), null);
  assert.equal(await access.finish(back.get('code'), back.get('state')), 'access-1');
  assert.equal(await access.finish(back.get('code'), back.get('state')), null, 'the button works once');
  assert.equal(await access.renew(), 'access-2');
  assert.equal(await access.renew(), 'access-3', 'the new refresh token was saved');
  assert.ok(![...safe.data.values()].some((value) => value.includes('access-')), 'the access token itself is never saved');
  assert.equal(await access.forget(), true);
  assert.equal(await access.renew(), null);
  assert.equal(safe.data.size, 0);
});

test('a pasted key replaces "Authorize", stays on the phone, and is forgotten', async () => {
  const safe = memory();
  const signIn = fakeSignIn();
  const revoked = [];
  const access = createAccess({
    vault: createVault(telegramWith(safe), memory()), ask: async () => ({ clientId: 'client', state: 'sign-in.1.9999999999.00' }), origin: ORIGIN,
    send: (url, options) => { if (url.endsWith('/revoke')) revoked.push(options.body.get('token')); return signIn(url, options); },
  });
  await access.link();
  assert.equal(await access.finish('code', 'sign-in.1.9999999999.00'), 'access-1');
  assert.equal(await access.isPasted(), false);

  await access.paste('cfat_key');
  assert.deepEqual(revoked, ['refresh-1'], 'the earlier access is given back');
  assert.deepEqual([...safe.data], [['pasted', 'cfat_key']], 'nothing else is left');
  assert.equal(await access.isPasted(), true);
  assert.equal(await access.renew(), 'cfat_key');

  await access.forget();
  assert.equal(safe.data.size, 0);
  assert.equal(await access.renew(), null);
  assert.equal(revoked.length, 1, 'Cloudflare can\'t end a pasted key for us, so we don\'t pretend');
});

test('a key is tried out before it is kept', async () => {
  const world = fakeWorld();
  const { forInstaller } = pageIn(world);
  await createCloudflare(CLOUDFLARE_TOKEN, forInstaller).tryToken();
  for (const wrong of ['cfat_wrong', 'cfat with spaces']) {
    await assert.rejects(async () => createCloudflare(wrong, forInstaller).tryToken(), { code: 'cloudflare-token' });
  }
  // A key that may work with databases but not with programs would fail only in the middle of an install.
  const half = (url, options) => (url.includes('/workers/') ? Response.json({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }, { status: 403 })
    : world.send(url, options));
  await assert.rejects(createCloudflare(CLOUDFLARE_TOKEN, half).tryToken(), { code: 'cloudflare-token' });

  // The form is filled in with exactly the two permissions that the page tells people about.
  const link = new URL(tokenLink('OpenSourceBots'));
  assert.deepEqual(JSON.parse(link.searchParams.get('permissionGroupKeys')), [{ key: 'workers_scripts', type: 'edit' }, { key: 'd1', type: 'edit' }]);
  assert.equal(link.searchParams.get('name'), 'OpenSourceBots');
});

test('a strange or refused way back from Cloudflare changes nothing', async () => {
  const { calls, visit } = serverWith();
  assert.match(await (await visit('/back?code=code&state=sign-in.1.9999999999.00')).text(), /expired/);
  const state = await writeNote('sign-in', [1], 60, OUR_TOKEN);
  assert.match(await (await visit(`/back?error=access_denied&state=${state}`)).text(), /didn&#39;t allow/);
  assert.equal(calls.length, 0);
});

test('a phone that answers with an empty text, or with nonsense, can still get in', async () => {
  // Telegram documents null for "nothing is saved". A friend's Android phone stopped with "Unexpected end of JSON input",
  // which is what an empty text causes.
  for (const answer of ['', undefined, null, '{"clientId":']) {
    const telegram = telegramWith(memory());
    telegram.SecureStorage.getItem = (name, done) => done(null, name === 'pasted' && answer?.startsWith('{') ? null : answer);
    const access = createAccess({
      vault: createVault(telegram, memory()), ask: async () => ({ clientId: 'client', state: 'sign-in.1.9999999999.00' }), origin: ORIGIN,
    });
    assert.equal(await access.renew(), null, String(answer));
    assert.match((await access.link()).link, /^https:/, String(answer));
    assert.equal(await access.finish('code', 'state'), null, String(answer));
    assert.equal(await access.forget(), true, String(answer));
  }
});

test('trouble at Cloudflare\'s sign-in doesn\'t look like an ended access', async () => {
  const saved = memory(new Map([['refresh', '{"clientId":"client","token":"t"}']]));
  const renewWith = (send) => createAccess({ vault: createVault(telegramWith(saved), memory()), ask: null, origin: ORIGIN, send }).renew();
  await assert.rejects(renewWith(async () => { throw new TypeError('Load failed'); }), { message: /Check your internet connection/ });
  await assert.rejects(renewWith(async () => new Response('<html>', { status: 503 })), { message: /problem at the moment/ });
  assert.equal(saved.data.size, 1, 'the access is still there for the next try');
  assert.equal(await renewWith(async () => Response.json({ error: 'invalid_grant' }, { status: 400 })), null, 'this one has really ended');
});

test('without a safe place, the access stays in this one window', async () => {
  const spare = memory();
  const vault = createVault(telegramWith(null), spare);
  assert.equal(await vault.isSafe(), false);
  await vault.set('refresh', 'x');
  assert.equal(await vault.get('refresh'), 'x');
  assert.equal(spare.data.size, 1);

  // This Telegram promises a safe place, but never answers.
  const silent = { isVersionAtLeast: () => true, SecureStorage: { getItem() {} } };
  assert.equal(await createVault(silent, memory(), 5).isSafe(), false);
});

// --- The bot that a new person has picked ------------------------------------------------------------------------------

test('the page still knows the picked bot after the person has connected their account', async () => {
  const phone = memory();
  /** Open the page anew: everything that it had in memory is gone, and only the phone's storage is left. */
  const openPage = () => createChoice(createVault(telegramWith(null), phone));
  const start = 1_000_000;
  assert.equal(await openPage().recall(start), null, 'nobody has picked anything yet');

  await openPage().remember('qr-code', start);
  assert.equal(await openPage().recall(start + 59 * 60_000), 'qr-code', 'signing up at Cloudflare may take a while');
  await openPage().remember('message-info', start);
  assert.equal(await openPage().recall(start), 'message-info', 'the last choice counts');

  await openPage().forget();
  assert.equal(await openPage().recall(start), null);
});

test('an old choice and an unreadable one count as none, and leave the phone', async () => {
  const phone = memory();
  const choice = createChoice(createVault(telegramWith(null), phone));
  await choice.remember('qr-code', 0);
  assert.equal(await choice.recall(60 * 60_000), null, 'after an hour, the person sees all bots first');
  assert.equal(phone.data.size, 0);
  phone.setItem('picked', 'no JSON');
  assert.equal(await choice.recall(), null);
  assert.equal(phone.data.size, 0);
});

test('nothing asks for Cloudflare before the person has picked a bot', () => {
  const html = readFileSync(new URL('../botshelf/page/index.html', import.meta.url), 'utf8').replace(/<!--.*?-->/gs, '');
  /** The text of one part of the page. */
  const partOf = (id) => html.match(new RegExp(`<section id="${id}".*?</section>`, 's'))[0];
  for (const id of ['loading', 'first', 'add']) assert.doesNotMatch(partOf(id), /cloudflare/i, id);
  assert.match(partOf('host'), /Connect my Cloudflare account/);
  // The page offers only places that work today.
  assert.equal(partOf('host').match(/<h2>/g).length, 1);
  assert.doesNotMatch(html, /maybe later/i);
});

// --- The package ----------------------------------------------------------------------------------------------------------

/** Pack BotShelf with small bots from a temporary folder, because the real ones live in other repos. */
function packWith(t, ...ids) {
  const folder = mkdtempSync(join(tmpdir(), 'otb-'));
  t.after(() => rmSync(folder, { recursive: true }));
  return packBotShelf(ids.map((id) => {
    mkdirSync(join(folder, id, 'tgcloud', 'handlers'), { recursive: true });
    writeFileSync(join(folder, id, 'bot.json'), JSON.stringify({ id, name: `The ${id}` }));
    writeFileSync(join(folder, id, 'tgcloud', 'handlers', 'message.js'), `export default '${id}';`);
    return join(folder, id);
  }));
}

test('the page gets a list of all bots, and the code of each one separately', (t) => {
  const { files } = packWith(t, 'one-bot', 'other-bot');
  assert.deepEqual(JSON.parse(files['/files/bots.json'].text), [{ id: 'one-bot', name: 'The one-bot' }, { id: 'other-bot', name: 'The other-bot' }]);
  for (const id of ['one-bot', 'other-bot']) {
    const { description, files: code } = JSON.parse(files[`/files/bots/${id}.json`].text);
    assert.equal(description.id, id);
    assert.deepEqual(code, { 'tgcloud/handlers/message.js': `export default '${id}';` });
  }
  assert.ok(!files['/files/bots.json'].text.includes('export'), 'the list has no code in it');
});

// The bots live in repos of their own. GitHub fetches them before the tests. Where one is missing, this test is skipped and says so.
const missing = BOTS.filter((folder) => !existsSync(folder)).map((folder) => basename(folder));
test('the page offers our real bots, and each of them can be installed', { skip: missing.length > 0 && `not on this computer: ${missing.join(', ')}` }, () => {
  const { files } = packBotShelf();
  const list = JSON.parse(files['/files/bots.json'].text);
  assert.deepEqual(list.map(({ id, name }) => [id, name]), [
    ['split-expenses', 'Split Expenses'], ['qr-code', 'QR Code'], ['message-info', 'Message Info'], ['pictures-to-pdf', 'Pictures to PDF'], ['hello-world', 'Hello World'],
  ]);
  assert.deepEqual(list.map(({ id }) => id), CATALOG.map(({ id }) => id), 'the page finds the tags and the example of each one');
  for (const description of list) {
    assert.deepEqual(checkDescription(description), []);
    assert.ok(JSON.parse(files[`/files/bots/${description.id}.json`].text).files['tgcloud/handlers/message.js']);
  }
});

test('everything that the page imports is in the package', (t) => {
  const { files } = packWith(t, 'one-bot');
  const seen = new Set();
  /** Follow the import lines from file to file, as a browser does. */
  (function follow(address) {
    if (seen.has(address)) return;
    seen.add(address);
    assert.ok(files[address], `${address} is missing`);
    for (const [, target] of files[address].text.matchAll(/^(?:import .*|\}) from '([^']+)';/gm)) {
      follow(new URL(target, ORIGIN + address).pathname);
    }
  }('/page/page.js'));
  assert.ok(seen.has('/installer/installer.js') && seen.has('/shared/access/access.js'));
});
