/**
 * Tries our published bots on the real Cloudflare, in the test account:
 *
 *   update   Hello World is installed with an older edition of the shared code and then updated. It must go on counting
 *   qr       the QR code bot gets links of different lengths. Cloudflare reports how long it computes
 *   info     Message Info gets a message of its owner, forwarded ones of all kinds, and a person picked with the button
 *   pdf      Pictures to PDF gets photos, an album, files and presses of its buttons, from a second program that plays Telegram
 *   split    Split Expenses is installed in its first version, gets hundreds of invented expenses of twelve people, and is then updated.
 *            All of them must still be there. Cloudflare reports how long it computes
 *   groups   the test bot gets the settings for groups at the real Telegram, and afterwards the one for typing that it had before
 *   form     the real Telegram reads the form in which files are sent, and the answers of two bots. We also fetch a file from it
 *
 * It plays Telegram itself, with an invented bot token, so no real person or bot is involved. Only "form" and "groups" ask the real
 * Telegram something as the test bot: it sends pictures and texts to a chat that doesn't exist, and fetches one of the small
 * pictures that Telegram gives to every bot. It takes about two minutes and removes everything.
 *
 * Usage: node tests/live/bots.mjs [names]        for example "pdf form" to run only these two. Without names, all of them run
 *
 * "pdf" works with invented pictures. To use real ones, name a folder with JPEG files in the variable PHOTOS.
 *
 * To update from another older edition of the shared code, name its commit in the variable EDITION. Normally it is the last one
 * before contract version 2. To test the step to version 3, use 00503b7.
 */

import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBot, readShared } from '../../command/files.mjs';
import { CLOUDFLARE, USUAL_FILE, readTokenFile, testBotLine } from '../../command/tokens.mjs';
import { cloudflare } from '../../experiments/lib/cloudflare.mjs';
import { hide, say, token } from '../../experiments/lib/tokens.mjs';
import { RUNTIME_DATE, sleep, waitFor, workers } from '../../experiments/lib/workers.mjs';
import { createInstaller } from '../../installer/installer.js';
import { START, labelOf, packageBot } from '../../installer/package.js';
import { createTelegram } from '../../installer/telegram.js';
import { ACCESS_TABLE } from '../../shared/access/d1-store.js';
import { createApi } from '../../shared/adapter/api.js';
import { InputFile } from '../../shared/adapter/files.js';
import { KV_TABLE } from '../../shared/adapter/kv.js';
import { UPDATES_TABLE } from '../../shared/adapter/once.js';

const APP = fileURLToPath(new URL('../..', import.meta.url));
/** The line of the test bot in the token file. */
const TEST_BOT = testBotLine(readTokenFile(USUAL_FILE).names());
const edition = process.env.EDITION ?? 'c3a3990';
const cf = cloudflare();
const account = await cf.accountId();
const w = workers(cf, account);
const botFolder = (name) => fileURLToPath(new URL(`../../../${name}`, import.meta.url));

let failures = 0;
/** Compare two values, print the result, and remember whether anything was different. */
function check(what, actual, expected) {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  if (!same) failures += 1;
  say(`${same ? 'ok  ' : 'FAIL'}  ${what}${same ? '' : `\n      got ${JSON.stringify(actual)}\n      not ${JSON.stringify(expected)}`}`);
}

/** The shared code as it was at an earlier commit, in the same form as `readShared` gives it. */
function sharedAt(commit) {
  const git = (...words) => execFileSync('git', words, { cwd: APP, encoding: 'utf8' });
  const modules = {};
  for (const folder of ['access', 'adapter']) {
    for (const path of git('ls-tree', '--name-only', commit, `shared/${folder}/`).split('\n').filter((name) => name.endsWith('.js'))) {
      modules[path.replace('shared/', 'otb/')] = git('show', `${commit}:${path}`);
    }
  }
  return { modules, cleanup: git('show', `${commit}:installer/cleanup-program.js`) };
}

/** A bot that is installed at `place`, with a Telegram that we play. `work` gets everything it needs; afterwards the bot is removed. */
async function withBot(place, work) {
  let webhook = {};
  const send = async (url, options = {}) => {
    if (!url.startsWith('https://api.telegram.org/')) return fetch(url, options);
    const method = url.split('/').at(-1);
    if (method === 'setWebhook') webhook = JSON.parse(options.body);
    return Response.json({ ok: true, result: { getMe: { id: 1, username: 'invented_bot' }, getWebhookInfo: { url: webhook.url ?? '' }, setWebhook: true }[method] });
  };
  const installer = (shared) => createInstaller({ cloudflareToken: token(CLOUDFLARE), shared, send });
  let updates = 0;
  /**
   * Deliver a message from person 1, as Telegram would. `content` is what the message has besides its writer and its chat, for
   * example { text: 'hi' }. For anything else than a message, it is { update: … } with the whole content of the update. Returns the
   * verdict of the access check, such as "owner".
   */
  async function write(content) {
    updates += 1;
    return deliver(updates, content);
  }
  /** Telegram gives every update a number and keeps it when it tries again, so that the bot can recognise a repetition. */
  async function deliver(number, content, repeat = 10) {
    const answer = await fetch(webhook.url, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': webhook.secret_token, 'User-Agent': 'otb-test/1.0' },
      body: JSON.stringify({ update_id: number, ...(content.update ?? { message: { date: 1, from: { id: 1, first_name: 'Ann' }, chat: { id: 1, type: 'private' }, ...content } }) }),
    }).catch(() => null);
    // Right after an install, some of Cloudflare's computers don't know the bot or its secret yet. Telegram tries again then. It
    // also does so if the connection breaks, which leaves us without any answer.
    if (!answer?.ok && repeat > 0) {
      await sleep(1000);
      return deliver(number, content, repeat - 1);
    }
    if (!answer) throw new Error('The bot can\'t be reached');
    return answer.text();
  }
  const clear = () => installer(readShared()).remove(place).catch((error) => { if (error.code !== 'not-installed') throw error; });
  await clear(); // something may be left of an earlier test that was stopped
  try {
    return await work({ installer, write, open: (link) => write({ text: `/start ${new URL(link).searchParams.get('start')}` }) });
  } finally {
    await clear();
  }
}

/** Hello World, installed yesterday and updated today. */
const update = () => withBot('live-hello', async ({ installer, write, open }) => {
  const bot = readBot(botFolder('hello-world'));
  const place = 'live-hello';
  const [before, now] = [installer(sharedAt(edition)), installer(readShared())];
  const { link } = await before.install(bot, { botToken: '1:invented', place });
  check('Hello World with the older shared code gets its owner', await open(link), 'claimed');
  await write({ text: 'hello' });
  const old = await now.check(bot, { place });
  check('"Check code" sees that the shared code is older', [old.same, old.otherShared], [false, true]);
  check('and that the bot\'s own code is the published one', old.differences.filter(({ file }) => !file.startsWith('otb/')), []);
  check('update', await now.update(bot, { place }), { from: bot.description.version, to: bot.description.version });
  check('after the update, the code is the published one', (await now.check(bot, { place })).same, true);
  check('the owner is still known', await write({ text: 'hello' }), 'owner');
  const { uuid } = await w.findDatabase('otb-live-hello');
  const { results } = await w.sql(uuid, 'SELECT value FROM otb_kv WHERE key = ?', ['messages']);
  check('it goes on counting where it was', results.map(({ value }) => value), ['2']);
});

/** Wait for all, even if one fails. Otherwise the test could end while the others haven't removed their programs yet. */
async function allOf(work) {
  const failed = (await Promise.allSettled(work)).find(({ status }) => status === 'rejected');
  if (failed) throw failed.reason;
}

/** Links for the QR code bot, by length. The first is typical, the last is the longest that the bot accepts. */
const LENGTHS = [40, 300, 500];
const linkOf = (length) => 'https://example.com/'.padEnd(length, 'abc123/');

/** Listen to Cloudflare's reports about a program: https://developers.cloudflare.com/api/workers/tail/methods/start/ */
async function listen(name) {
  const tail = await cf.call('POST', `/accounts/${account}/workers/scripts/${name}/tails`);
  hide(tail.url, 'address of the reports');
  const reports = [];
  /** Connect to the address of the reports. Cloudflare sometimes refuses that at first, so we try a few times. */
  async function connect(tries = 6) {
    const socket = new WebSocket(tail.url, { protocols: 'trace-v1', headers: { 'User-Agent': 'otb-test/1.0' } });
    socket.binaryType = 'arraybuffer';
    socket.addEventListener('message', ({ data }) => reports.push(JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))));
    const problem = await new Promise((done) => {
      socket.addEventListener('open', () => done(null));
      socket.addEventListener('error', ({ message, error }) => done(error?.cause?.message ?? error?.message ?? message ?? 'no reason given'));
    });
    if (problem === null) return socket;
    if (tries === 1) throw new Error(`Cloudflare doesn't let us listen: ${problem}`);
    say(`      ${name}: no reports yet (${problem}), so we try again`);
    await sleep(1500);
    return connect(tries - 1);
  }
  const socket = await connect();
  await sleep(2000); // reports of the first seconds can get lost
  return { reports, stop: () => socket.close() };
}

/**
 * The QR code bot. One copy for each length, so that every length has a first run in a fresh program. The real Telegram refuses
 * the invented token, but only at the very end, when the picture is finished and sent.
 */
const qr = () => allOf(LENGTHS.map((length) => {
  const place = `live-qr-${length}`;
  return withBot(place, async ({ installer, write, open }) => {
    const bot = readBot(botFolder('qr-code'));
    const { link } = await installer(readShared()).install(bot, { botToken: '1:invented', place });
    check(`QR code ${length}: it gets its owner`, await open(link), 'claimed');
    const { reports, stop } = await listen(`otb-${place}`);
    const text = linkOf(length);
    for (let i = 0; i < 6; i += 1) { await write({ text, entities: [{ type: 'url', offset: 0, length }] }); await sleep(400); }
    for (let i = 0; i < 10 && reports.length < 6; i += 1) await sleep(1000);
    stop();
    const times = reports.map(({ cpuTime }) => cpuTime);
    const said = JSON.stringify(reports.map(({ logs, exceptions }) => [logs, exceptions]));
    check(`QR code ${length}: the picture was sent to Telegram, which refused only the token`,
      [said.includes('Telegram refused sendPhoto: 401'), reports.every(({ outcome }) => outcome === 'ok')], [true, true]);
    say(`      ${length} letters: ${times.join(', ')} ms of computing, in this order. Reports: ${times.length} of 6`);
  });
}));

/** One message of every kind that Message Info tells apart. The people, the group and the channel are invented. */
const KINDS = {
  'the owner\'s own': { text: 'hi' },
  'forwarded from a person': { text: 'hi', forward_origin: { type: 'user', date: 1798480800, sender_user: { id: 2, is_bot: false, first_name: '<Bob> & "Co"', username: 'invented' } } },
  'forwarded from somebody who hides their account': { text: 'hi', forward_origin: { type: 'hidden_user', date: 1798480800, sender_user_name: 'Cleo' } },
  'in the name of a group': { text: 'hi', forward_origin: { type: 'chat', date: 1798480800, sender_chat: { id: -1001, type: 'supergroup', title: 'Garden' } } },
  'forwarded from a channel': { text: 'hi', forward_origin: { type: 'channel', date: 1798480800, message_id: 42, chat: { id: -1002, type: 'channel', title: 'News' } } },
  'a person picked with the button': { users_shared: { request_id: 1, users: [{ user_id: 3, first_name: 'Cleo', username: 'invented' }] } },
};

/** Message Info. As with the QR code bot, the real Telegram refuses only the invented token, after the answer is finished. */
const info = () => withBot('live-info', async ({ installer, write, open }) => {
  const kinds = Object.values(KINDS);
  const { link } = await installer(readShared()).install(readBot(botFolder('message-info')), { botToken: '1:invented', place: 'live-info' });
  check('Message Info gets its owner', await open(link), 'claimed');
  const { reports, stop } = await listen('otb-live-info');
  const verdicts = [];
  for (const message of kinds) { verdicts.push(await write(message)); await sleep(400); }
  for (let i = 0; i < 10 && reports.length < kinds.length; i += 1) await sleep(1000);
  stop();
  check('Message Info: every kind of message reaches the bot, also the picked person', verdicts, kinds.map(() => 'owner'));
  const answered = reports.filter((report) => JSON.stringify([report.logs, report.exceptions]).includes('Telegram refused sendMessage: 401'));
  check('Message Info: every answer was sent to Telegram, which refused only the token',
    [reports.length > 0, answered.length === reports.length, reports.every(({ outcome }) => outcome === 'ok')], [true, true, true]);
  say(`      ${reports.map(({ cpuTime }) => cpuTime).join(', ')} ms of computing, in this order. Reports: ${reports.length} of ${kinds.length}`);
});

/** The first version of Split Expenses in its own repo, 0.1.0. Installed copies of it must keep their expenses. */
const FIRST_SPLIT = 'e9a78cb';

/** A bot as it was at an earlier commit of its repo, in the same form as `readBot` gives it. */
function botAt(name, commit) {
  const git = (...words) => execFileSync('git', words, { cwd: botFolder(name), encoding: 'utf8' });
  const paths = git('ls-tree', '-r', '--name-only', commit, 'tgcloud/').split('\n').filter((path) => path.endsWith('.js'));
  return {
    description: JSON.parse(git('show', `${commit}:bot.json`)),
    files: Object.fromEntries(paths.map((path) => [path, git('show', `${commit}:${path}`)])),
  };
}

/** How many expenses Split Expenses has to add up. The first is a holiday, the last are years of a shared flat. */
const EXPENSES = [300, 1000, 3000];

/**
 * Split Expenses with many expenses. There is one copy of the bot for each number of expenses, so that all can run at the same time. The
 * expenses are written into the database directly, exactly as the first version of the bot would have stored them. As with the QR code bot,
 * the real Telegram refuses only the invented token, after everything is computed.
 */
const split = () => allOf(EXPENSES.map((count) => {
  const place = `live-split-${count}`;
  return withBot(place, async ({ installer, write, open }) => {
    const [first, now] = [botAt('split-expenses', FIRST_SPLIT), readBot(botFolder('split-expenses'))];
    const { link } = await installer(readShared()).install(first, { botToken: '1:invented', place });
    check(`Split Expenses with ${count} expenses gets its owner`, await open(link), 'claimed');
    const { uuid } = await w.findDatabase(`otb-${place}`);
    const people = Array.from({ length: 12 }, (_, i) => i + 1); // for so many people, the bot still tries all combinations
    const [group, from] = [-100, { id: 1, is_bot: false, first_name: 'Ann' }];
    const chat = { id: group, type: 'supergroup' };
    const rows = [
      [`g/${group}/info`, { owner: { id: 1, name: 'Ann' }, currency: 'EUR', start: 1, chat_id: group }],
      ...people.map((id) => [`g/${group}/people/${id}`, { name: `Person ${id}`, since: id, left: false }]),
      ...Array.from({ length: count }, (_, i) => {
        const amount = 1200 + 12 * i; // can be divided by twelve
        const at = 1790000000 + i;
        return [`g/${group}/entries/${at}-invented${i}`, { amount, reason: 'Pizza at La bella Italia', payer: (i * i) % 11 + 1, shares: people.map((id) => [id, amount / 12]), by: 1, at }];
      }),
      [`draft/${from.id}`, { group, chat_id: group, currency: 'EUR', payer: 1, choosingPayer: false, weights: people.map((id) => [id, 1]), menu: 7 }],
    ].map(([key, value]) => [key, JSON.stringify(value)]);
    await w.sql(uuid, `INSERT INTO otb_groups (id, chat_id, open) VALUES (${group}, ${group}, 1); INSERT INTO otb_people (person_id, group_id) VALUES (${from.id}, ${group});`);
    // The rows travel as one text, and the database takes them apart again. json_each gives one row for each part of a list.
    for (let i = 0; i < rows.length; i += 200) {
      await w.sql(uuid, 'INSERT INTO otb_kv (key, value) SELECT value ->> 0, value ->> 1 FROM json_each(?)', [JSON.stringify(rows.slice(i, i + 200))]);
    }

    // Update it, and compare everything that it remembers with what was there before.
    const stored = async () => {
      const { results } = await w.sql(uuid, 'SELECT key, value, expires_at FROM otb_kv ORDER BY key', []);
      return [results.length, createHash('sha256').update(JSON.stringify(results)).digest('hex')];
    };
    const before = await stored();
    check(`update Split Expenses with ${count} expenses`, await installer(readShared()).update(now, { place }), { from: first.description.version, to: now.description.version });
    check(`after the update, all ${before[0]} stored values are the same`, await stored(), before);

    const { reports, stop } = await listen(`otb-${place}`);
    // Right after an update, Cloudflare loses more reports than usual. So we knock until the first one arrives, for half a minute at most. A
    // press without a meaning costs the bot almost nothing.
    for (let i = 0; i < 30 && reports.length === 0; i += 1) {
      await write({ update: { callback_query: { id: 'x', from, data: 'nothing', chat_instance: 'y', message: { message_id: 1, chat } } } });
      await sleep(1000);
    }
    await sleep(1500); // the last knocks may still be on their way
    /** Do one thing six times, and say how long Cloudflare computed for it. */
    const scene = async (what, update, refused) => {
      reports.length = 0;
      const verdicts = [];
      for (let i = 0; i < 6; i += 1) { verdicts.push(await write({ update })); await sleep(300); }
      for (let i = 0; i < 6 && reports.length < 6; i += 1) await sleep(1000);
      check(`Split Expenses, ${what}: the bot computed everything and wanted to call ${refused}`,
        [verdicts.every((verdict) => verdict === 'member'), reports.length > 0,
          reports.every(({ logs, exceptions, outcome }) => outcome === 'ok' && JSON.stringify([logs, exceptions]).includes(`Telegram refused ${refused}: 401`))], [true, true, true]);
      say(`      ${what}: ${reports.map(({ cpuTime }) => cpuTime).join(', ')} ms of computing, in this order. Reports: ${reports.length} of 6`);
    };
    await scene(`${count} expenses, who owes whom`, { callback_query: { id: 'x', from, data: 'owes', chat_instance: 'y', message: { message_id: 1, chat } } }, 'sendMessage');
    await scene(`${count} expenses, typing an amount`, { inline_query: { id: 'x', from, query: '33.50 Pizza', offset: '', chat_type: 'supergroup' } }, 'answerInlineQuery');
    stop();
  });
}));

/** Does the real Telegram accept the settings that the installer makes for a bot in groups, and does it remember them? */
async function groups() {
  const telegram = createTelegram(token(TEST_BOT), fetch);
  // A bot that is installed with the test bot may need this one. So it gets back what it had.
  const { supports_inline_queries: before } = await telegram.getMe();
  /** The three settings, as Telegram tells them. */
  const settings = async () => {
    const { can_join_groups: join, can_read_all_group_messages: readAll, supports_inline_queries: typing } = await telegram.getMe();
    return { join, readAll, typing };
  };
  await telegram.setMySettings({ can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: true });
  check('Telegram has the settings for a bot in groups', await settings(), { join: true, readAll: false, typing: true });
  await telegram.setMySettings({ supports_inline_queries: false });
  check('a setting that isn\'t named stays as it is', await settings(), { join: true, readAll: false, typing: false });
  await telegram.setMySettings({ supports_inline_queries: before });
}

/**
 * Does the real Telegram find the file in our form, and does it understand the marks and the button in the answers of Message Info?
 * The chat doesn't exist, so nothing is ever delivered. Telegram reads the message before it looks for the chat, so a mistake in it
 * gives another error than "chat not found".
 */
async function form() {
  const api = createApi(() => token(TEST_BOT), fetch);
  const refusal = (work) => work.then(() => 'accepted', (error) => error.description ?? error.message);
  const picture = () => new InputFile(new Uint8Array(100), 'a.png', { type: 'image/png' });
  const without = await refusal(api.sendPhoto({ chat_id: 1 }));
  const single = await refusal(api.sendPhoto({ chat_id: 1, photo: picture(), caption: 'two\nlines' }));
  const album = await refusal(api.sendMediaGroup({ chat_id: 1, media: [1, 2].map(() => ({ type: 'document', media: picture() })) }));
  say(`      without a file: "${without}"; with one: "${single}"; with two in a list: "${album}"`);
  check('Telegram misses the file only if there is none', [/no photo/i.test(without), /chat not found/i.test(single), /chat not found/i.test(album)], [true, true, true]);

  // The bot's own function writes the answers, so Telegram reads exactly what a person would get.
  const { answer } = await import(new URL('../../../message-info/tgcloud/lib/answer.js', import.meta.url));
  const verdicts = await Promise.all(Object.entries(KINDS).map(async ([kind, message]) => (
    [kind, await refusal(api.sendMessage({ chat_id: 1, ...answer({ date: 1798480800, from: { id: 1, is_bot: false, first_name: 'Ann', language_code: 'de' }, ...message }) }))])));
  check('Telegram understands every kind of answer of Message Info', verdicts.filter(([, verdict]) => !/chat not found/i.test(verdict)), []);
  // Without these two, the line above would prove nothing: Telegram must complain about a broken mark and about a broken button.
  const mark = await refusal(api.sendMessage({ chat_id: 1, parse_mode: 'HTML', text: '<tg-time unix="1798480800" format="hello">x</tg-time>' }));
  const button = await refusal(api.sendMessage({ chat_id: 1, text: 'x', reply_markup: { keyboard: [[{ text: 'x', request_users: 'x' }]] } }));
  say(`      a broken mark: "${mark}"; a broken button: "${button}"`);
  check('and it would have noticed a mistake', [mark, button].map((verdict) => /chat not found|accepted/i.test(verdict)), [false, false]);

  // The answer of Pictures to PDF, written and corrected, with its two buttons.
  const [{ keyboard }, { status }] = await Promise.all(['keyboard', 'texts'].map((name) => import(new URL(`../../../pictures-to-pdf/tgcloud/lib/${name}.js`, import.meta.url))));
  const answers = [1, 20].map((pictures) => ({ chat_id: 1, text: status(pictures, 20), reply_markup: keyboard }));
  const both = await Promise.all(answers.flatMap((one) => [api.sendMessage(one), api.editMessageText({ ...one, message_id: 1 })].map(refusal)));
  say(`      an answer of Pictures to PDF: "${both[0]}"; a correction: "${both[1]}"`);
  check('Telegram understands the answers of Pictures to PDF', both.filter((verdict) => !/not found/i.test(verdict)), []);

  // Receiving: a bot can fetch only files that it was given. Telegram gives every bot its own small pictures for the topics of groups.
  // They say how large they are, so we can see whether every byte arrives.
  const [icon] = await api.getForumTopicIconStickers();
  const received = await api.getFileContent(icon.file_id);
  check('a file from the real Telegram arrives complete, as bytes', [received instanceof Uint8Array, received.length], [true, icon.file_size]);
  const invented = await refusal(api.getFileContent('invented'));
  // The path is wrong on purpose, to see what Telegram's server for files answers.
  const lost = await refusal(createApi(() => token(TEST_BOT), (url, options) => fetch(url.includes('/file/') ? `${url}x` : url, options)).getFileContent(icon.file_id));
  say(`      an invented file: "${invented}"; a wrong path: "${lost}"`);
  check('a file that doesn\'t exist gives an error', [invented, lost].includes('accepted'), false);
}

// --- Pictures to PDF ------------------------------------------------------------------------------------------------------------

/** A JPEG file of a given size. Only its beginning is real, because the bot never looks at the rest. */
function inventedPhoto(size) {
  const begin = Buffer.from('ffd8ffe000104a46494600010100000100010000ffc00011080bd00fc003012200021101031101', 'hex');
  return Buffer.concat([begin, randomBytes(size - begin.length - 2), Buffer.from('ffd9', 'hex')]);
}

/** The pictures of this test: 20 photos as Telegram sends them, and one large file. */
function pictures() {
  const folder = process.env.PHOTOS;
  const found = folder ? readdirSync(folder).filter((name) => /\.jpe?g$/i.test(name)).sort().map((name) => readFileSync(join(folder, name))) : [];
  const photos = found.filter(({ length }) => length < 1024 * 1024).slice(0, 20);
  const large = found.find(({ length }) => length > 4 * 1024 * 1024 && length <= 5 * 1024 * 1024);
  const real = photos.length;
  while (photos.length < 20) photos.push(inventedPhoto(240 * 1024));
  say(`      Pictures to PDF works with ${real} real photos, ${20 - real} invented ones, and ${large ? 'a real' : 'an invented'} large file`);
  return [...photos, large ?? inventedPhoto(4.9 * 1024 * 1024)];
}

/**
 * A program that plays Telegram for the bot. It hands out the pictures, and writes every other call into the bot's database, so that
 * we can read it. Of a PDF, it writes down the fingerprint. Its files are called "file0", "file1" and so on.
 */
const TELEGRAM_PROGRAM = (count) => `${Array.from({ length: count }, (_, i) => `import file${i} from './file${i}.bin';`).join('\n')}
const files = [${Array.from({ length: count }, (_, i) => `file${i}`).join(', ')}];
export default { async fetch(request, env) {
  if (request.method === 'GET') {
    const [, number] = new URL(request.url).pathname.match(/^\\/file\\/bot1:invented\\/photos\\/(\\d+)\\.jpg$/) ?? [];
    return number === undefined ? new Response('ready') : new Response(files[number]);
  }
  const method = new URL(request.url).pathname.split('/').at(-1);
  let result = { message_id: 1 };
  if (method === 'getFile') result = { file_path: 'photos/' + (await request.json()).file_id.slice(4) + '.jpg' };
  else {
    let what;
    if (request.headers.get('Content-Type').startsWith('multipart/')) {
      const form = await request.formData();
      const digest = await crypto.subtle.digest('SHA-256', await form.get('document').arrayBuffer());
      what = [form.get('caption'), [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')];
    } else {
      const { text } = await request.json();
      what = [text ?? null, null];
    }
    await env.DB.prepare('INSERT INTO test_calls (method, text, pdf) VALUES (?1, ?2, ?3)').bind(method, ...what).run();
  }
  return Response.json({ ok: true, result });
} };`;

/**
 * Pictures to PDF. Here the bot must really receive files, so a second program plays Telegram, and the two are connected directly
 * ("service binding"). For that, one line of the shared code is exchanged: the one that keeps the way to the internet.
 * https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/
 *
 * @param {string} place the name of the program. Each part of the test has programs and a database of its own, so that the parts can
 *   run at the same time
 * @param {Buffer[]} all the pictures
 * @param {(tools: object) => Promise<void>} work the part
 */
async function pdfPart(place, all, work) {
  const telegram = `${place}-telegram`;
  const clear = async () => { await w.removeProgram(place); await w.removeProgram(telegram); await w.removeDatabase(place); };
  await clear();
  try {
    const { uuid } = await w.ensureDatabase(place);
    await w.sql(uuid, `${ACCESS_TABLE}${KV_TABLE}${UPDATES_TABLE} UPDATE otb_access SET owner_id = 1 WHERE id = 1;
      CREATE TABLE test_calls (id INTEGER PRIMARY KEY, method TEXT, text TEXT, pdf TEXT);`);
    const base64 = (content) => Buffer.from(content).toString('base64');
    await w.ensureProgram(telegram);
    await cf.call('POST', `/accounts/${account}/workers/workers/${telegram}/versions?deploy=true`, {
      main_module: START,
      compatibility_date: RUNTIME_DATE,
      bindings: [{ type: 'd1', name: 'DB', id: uuid }],
      modules: [
        { name: START, content_type: 'application/javascript+module', content_base64: base64(TELEGRAM_PROGRAM(all.length)) },
        ...all.map((file, i) => ({ name: `file${i}.bin`, content_type: 'application/octet-stream', content_base64: base64(file) })),
      ],
    });

    const bot = readBot(botFolder('pictures-to-pdf'));
    const { modules } = readShared();
    const ours = 'globalThis.fetch.bind(globalThis);';
    if (!modules['otb/adapter/network.js'].includes(ours)) throw new Error('The line that we exchange has changed');
    modules['otb/adapter/network.js'] = `import { env } from 'cloudflare:workers';\n${
      modules['otb/adapter/network.js'].replace(ours, '(url, options) => env.TELEGRAM.fetch(url, options);')}`;
    const { subdomain: { url } } = await w.ensureProgram(place);
    await w.uploadVersion(place, START, packageBot(bot, modules), [
      { type: 'd1', name: 'DB', id: uuid },
      { type: 'service', name: 'TELEGRAM', service: telegram },
      { type: 'secret_text', name: 'BOT_TOKEN', text: '1:invented' },
      { type: 'secret_text', name: 'WEBHOOK_SECRET', text: 'invented' },
    ]);
    for (let good = 0; good < 8;) { // a new address answers unreliably at first
      const { ready } = await waitFor(url, (status, body) => body === `OpenTgBots: ${labelOf(bot.description)}`);
      if (!ready) throw new Error('The bot didn\'t wake up');
      good += 1;
      await sleep(500);
    }

    let updates = 0;
    const problems = []; // messages that the bot didn't handle normally
    let again = 0; // how often we had to send a message again
    /** Deliver an update, as Telegram would. The numbers of the messages follow the order of these calls. */
    const deliver = async (content, number = updates += 1) => {
      const person = { from: { id: 1, first_name: 'Ann' } };
      const chat = { id: 1, type: 'private' };
      const update = content.data
        ? { callback_query: { id: 'x', ...person, message: { message_id: 1, chat }, ...content } }
        : { message: { message_id: number, date: number, ...person, chat, ...content } };
      const request = {
        method: 'POST',
        headers: { 'X-Telegram-Bot-Api-Secret-Token': 'invented', 'User-Agent': 'otb-test/1.0' },
        body: JSON.stringify({ update_id: number, ...update }),
      };
      let answer = await fetch(url, request);
      // Some of Cloudflare's computers don't know a new program for a while and answer "not found". Telegram then sends the message
      // again, with the same number. If the bot itself had been cut off, it would now say "repeated", which is a problem below.
      for (let i = 0; i < 25 && !answer.ok; i += 1) {
        again += 1;
        await sleep(1000);
        answer = await fetch(url, request);
      }
      const verdict = (await answer.text()).replace(/<[^>]*>|\s+/g, ' ').trim().slice(0, 100);
      if (verdict !== 'owner') problems.push(`message ${number}: ${answer.status} ${verdict}`);
      return verdict;
    };
    const photo = (i) => ({ photo: [{ file_id: `file${i}`, width: 1280, height: 960, file_size: all[i].length }] });
    const document = (i) => ({ document: { file_id: `file${i}`, file_size: all[i].length } });
    let seen = 0;
    /** What the bot has sent since the last question. */
    const calls = async () => {
      const { results } = await w.sql(uuid, 'SELECT id, method, text, pdf FROM test_calls WHERE id > ? ORDER BY id', [seen]);
      seen = results.at(-1)?.id ?? seen;
      return results;
    };
    // The bot's own functions make the PDF here once more, on this computer. The fingerprints must be the same.
    const [{ makePdf }, { readPicture }] = await Promise.all(['pdf', 'pictures'].map((name) => import(new URL(`../../../pictures-to-pdf/tgcloud/lib/${name}.js`, import.meta.url))));
    const expected = (numbers) => createHash('sha256').update(makePdf(numbers.map((i) => readPicture(new Uint8Array(all[i]))))).digest('hex');
    const upTo = (count) => Array.from({ length: count }, (_, i) => i);

    const { reports, stop } = await listen(place);
    /** Do one thing, check the PDF, and say how long Cloudflare computed for it. */
    const scene = async (what, messages, numbers, atOnce = false) => {
      reports.length = 0;
      if (atOnce) await Promise.all(messages.map((message) => deliver(message)));
      else for (const message of messages) await deliver(message);
      const collected = await calls();
      for (let i = 0; i < 6 && reports.length < messages.length; i += 1) await sleep(1000);
      const collecting = reports.map(({ cpuTime }) => cpuTime);
      reports.length = 0;
      await deliver({ data: 'pdf' });
      const made = (await calls()).filter(({ method }) => method === 'sendDocument');
      check(`Pictures to PDF, ${what}: the bot handled every message once`, problems.splice(0), []);
      check(`Pictures to PDF, ${what}: the PDF has the right pictures in the right order`, made.map(({ pdf: print }) => print), [expected(numbers)]);
      for (let i = 0; i < 6 && reports.length < 1; i += 1) await sleep(1000);
      const bytes = numbers.reduce((sum, i) => sum + all[i].length, 0);
      say(`      ${what}, ${(bytes / 1024 / 1024).toFixed(1)} MB: collecting ${collecting.join(', ')} ms each, making the PDF ${reports.map(({ cpuTime, outcome }) => `${cpuTime} ms (${outcome})`).join(', ') || 'no report'}`);
      return collected;
    };
    await work({ scene, photo, document, upTo });
    stop();
    say(`      ${place}: ${again} deliveries had to be repeated, because the address was still new`);
    const { results } = await w.sql(uuid, 'SELECT key FROM otb_kv');
    check('Pictures to PDF remembers no picture afterwards', results.filter(({ key }) => !key.startsWith('answered:')), []);
  } finally {
    await clear();
  }
}

/** Both parts of the test of Pictures to PDF. */
async function pdf() {
  const all = pictures();
  await allOf([
    pdfPart('otb-live-pdf-1', all, async ({ scene, photo, upTo }) => {
      await scene('one photo in a fresh program', [photo(0)], [0]);
      await scene('one photo again', [photo(1)], [1]);
      for (const [what, group] of [['an album of ten that arrives all at once', '7'], ['an album of ten again', '8']]) {
        const answers = await scene(what, upTo(10).map((i) => ({ media_group_id: group, ...photo(i) })), upTo(10), true);
        check(`Pictures to PDF, ${what}: one answer, which ends with the right number`,
          [answers.filter(({ method }) => method === 'sendMessage').length, answers.at(-1).text.slice(0, 26)], [1, 'I have 10 of 20 pictures. ']);
        say(`      the answer was written once and corrected ${answers.length - 1} times`);
      }
    }),
    pdfPart('otb-live-pdf-2', all, async ({ scene, photo, document, upTo }) => {
      // More than the bot takes. The pictures are used twice, so that there are enough of them. They arrive at once, as from a phone.
      const many = upTo(24).map((i) => ({ media_group_id: `9${Math.floor(i / 10)}`, ...photo(i % 20) }));
      const answers = await scene('24 photos at once, of which 20 fit', many, upTo(20), true);
      check('Pictures to PDF: the last answer says that no more fit', answers.at(-1).text.startsWith('I have 20 of 20 pictures, and I can\'t take more'), true);
      await scene('a large file', [document(20)], [20]);
      await scene('a large file again', [document(20)], [20]);
    }),
  ]);
}

/** The scenes, and how the names of their programs on Cloudflare begin. "form" and "groups" need none. */
const SCENES = { update: [update, 'otb-live-hello'], qr: [qr, 'otb-live-qr'], info: [info, 'otb-live-info'], split: [split, 'otb-live-split'], pdf: [pdf, 'otb-live-pdf'], groups: [groups, null], form: [form, null] };
const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(SCENES);
const unknown = names.filter((name) => !Object.hasOwn(SCENES, name));
if (unknown.length) throw new Error(`There is no "${unknown.join('", "')}". There are: ${Object.keys(SCENES).join(', ')}`);

/** Run some scenes at the same time. They don't depend on each other. */
const together = (some) => Promise.all(some.map((name) => SCENES[name][0]().catch((error) => check(`${name} ran to its end: ${error.stack}`, false, true))));
// A free Cloudflare account holds ten databases. The other scenes need seven together, so "split" waits until those are gone.
await together(names.filter((name) => name !== 'split'));
await together(names.filter((name) => name === 'split'));
// Look only for what these scenes made, because the others may be running in another window.
const prefixes = names.map((name) => SCENES[name][1]).filter(Boolean);
const left = await w.listOurs();
check('nothing of this test is left', [...left.programs, ...left.databases].filter((name) => prefixes.some((prefix) => name.startsWith(prefix))), []);
say(failures ? `\n${failures} FAILED` : '\nAll passed');
// End here and now. The connections to Cloudflare's reports stay half open, because Cloudflare doesn't answer our goodbye once the
// program is deleted. Node would wait for them forever.
process.exit(failures ? 1 : 0);
