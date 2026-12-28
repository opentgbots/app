/**
 * Tries our published bots on the real Cloudflare, in the test account:
 *
 *   update   Hello World is installed with an older edition of the shared code and then updated. It must go on counting
 *   qr       the QR code bot gets links of different lengths. Cloudflare reports how long it computes
 *   form     the real Telegram reads the form in which files are sent
 *
 * It plays Telegram itself, with an invented bot token, so no real person or bot is involved. Only "form" asks the real Telegram
 * something as the test bot: it sends a picture to a chat that doesn't exist. It takes about a minute and removes everything.
 *
 * Usage: node tests/live/bots.mjs [edition]      `edition` is the commit with the older shared code. Normally it is the last one
 *                                                before contract version 2
 */

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readBot, readShared } from '../../command/files.mjs';
import { CLOUDFLARE, TELEGRAM } from '../../command/tokens.mjs';
import { cloudflare } from '../../experiments/lib/cloudflare.mjs';
import { hide, say, token } from '../../experiments/lib/tokens.mjs';
import { sleep, workers } from '../../experiments/lib/workers.mjs';
import { createInstaller } from '../../installer/installer.js';
import { createApi } from '../../shared/adapter/api.js';
import { InputFile } from '../../shared/adapter/files.js';

const APP = fileURLToPath(new URL('../..', import.meta.url));
const edition = process.argv[2] ?? 'c3a3990';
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
  /** Deliver a message from person 1, as Telegram would. Returns the bot's verdict, such as "owner". */
  async function write(text, entities, repeat = 10) {
    updates += 1;
    const answer = await fetch(webhook.url, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': webhook.secret_token, 'User-Agent': 'otb-test/1.0' },
      body: JSON.stringify({ update_id: updates, message: { text, entities, from: { id: 1, first_name: 'Ann' }, chat: { id: 1, type: 'private' } } }),
    });
    // Right after an install, some of Cloudflare's computers don't know the bot or its secret yet. Telegram tries again then.
    if (!answer.ok && repeat > 0) {
      await sleep(1000);
      return write(text, entities, repeat - 1);
    }
    return answer.text();
  }
  const clear = () => installer(readShared()).remove(place).catch((error) => { if (error.code !== 'not-installed') throw error; });
  await clear(); // something may be left of an earlier test that was stopped
  try {
    return await work({ installer, write, open: (link) => write(`/start ${new URL(link).searchParams.get('start')}`) });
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
  await write('hello');
  const old = await now.check(bot, { place });
  check('"Check code" sees that the shared code is older', [old.same, old.otherShared], [false, true]);
  check('and that the bot\'s own code is the published one', old.differences.filter(({ file }) => !file.startsWith('otb/')), []);
  check('update', await now.update(bot, { place }), { from: '1.0.0', to: '1.0.0' });
  check('after the update, the code is the published one', (await now.check(bot, { place })).same, true);
  check('the owner is still known', await write('hello'), 'owner');
  const { uuid } = await w.findDatabase('otb-live-hello');
  const { results } = await w.sql(uuid, 'SELECT value FROM otb_kv WHERE key = ?', ['messages']);
  check('it goes on counting where it was', results.map(({ value }) => value), ['2']);
});

/** Links for the QR code bot, by length. The first is typical, the last is the longest that the bot accepts. */
const LENGTHS = [40, 300, 500];
const linkOf = (length) => 'https://example.com/'.padEnd(length, 'abc123/');

/** Listen to Cloudflare's reports about a program: https://developers.cloudflare.com/api/workers/tail/methods/start/ */
async function listen(name) {
  const tail = await cf.call('POST', `/accounts/${account}/workers/scripts/${name}/tails`);
  hide(tail.url, 'address of the reports');
  const reports = [];
  const socket = new WebSocket(tail.url, { protocols: 'trace-v1', headers: { 'User-Agent': 'otb-test/1.0' } });
  socket.binaryType = 'arraybuffer';
  socket.addEventListener('message', ({ data }) => reports.push(JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))));
  await new Promise((done, failed) => {
    socket.addEventListener('open', done);
    socket.addEventListener('error', () => failed(new Error('Cloudflare doesn\'t let us listen')));
  });
  await sleep(2000); // reports of the first seconds can get lost
  return { reports, stop: () => socket.close() };
}

/**
 * The QR code bot. One copy for each length, so that every length has a first run in a fresh program. The real Telegram refuses
 * the invented token, but only at the very end, when the picture is finished and sent.
 */
const qr = () => Promise.all(LENGTHS.map((length) => {
  const place = `live-qr-${length}`;
  return withBot(place, async ({ installer, write, open }) => {
    const bot = readBot(botFolder('qr-code'));
    const { link } = await installer(readShared()).install(bot, { botToken: '1:invented', place });
    check(`QR code ${length}: it gets its owner`, await open(link), 'claimed');
    const { reports, stop } = await listen(`otb-${place}`);
    const text = linkOf(length);
    for (let i = 0; i < 6; i += 1) { await write(text, [{ type: 'url', offset: 0, length }]); await sleep(400); }
    for (let i = 0; i < 10 && reports.length < 6; i += 1) await sleep(1000);
    stop();
    const times = reports.map(({ cpuTime }) => cpuTime);
    const said = JSON.stringify(reports.map(({ logs, exceptions }) => [logs, exceptions]));
    check(`QR code ${length}: the picture was sent to Telegram, which refused only the token`,
      [said.includes('Telegram refused sendPhoto: 401'), reports.every(({ outcome }) => outcome === 'ok')], [true, true]);
    say(`      ${length} letters: ${times.join(', ')} ms of computing, in this order. Reports: ${times.length} of 6`);
  });
}));

/** Does the real Telegram find the file in our form? The chat doesn't exist, so nothing is ever delivered. */
async function form() {
  const api = createApi(() => token(TELEGRAM), fetch);
  const refusal = (work) => work.then(() => 'accepted', (error) => error.description ?? error.message);
  const picture = () => new InputFile(new Uint8Array(100), 'a.png', { type: 'image/png' });
  const without = await refusal(api.sendPhoto({ chat_id: 1 }));
  const single = await refusal(api.sendPhoto({ chat_id: 1, photo: picture(), caption: 'two\nlines' }));
  const album = await refusal(api.sendMediaGroup({ chat_id: 1, media: [1, 2].map(() => ({ type: 'document', media: picture() })) }));
  say(`      without a file: "${without}"; with one: "${single}"; with two in a list: "${album}"`);
  check('Telegram misses the file only if there is none', [/no photo/i.test(without), /chat not found/i.test(single), /chat not found/i.test(album)], [true, true, true]);
}

// The scenes don't depend on each other, so they run at the same time.
await Promise.all([update, qr, form].map((scene) => scene().catch((error) => check(`${scene.name} ran to its end: ${error.stack}`, false, true))));
const left = await w.listOurs();
check('nothing of this test is left', [...left.programs, ...left.databases].filter((name) => /^otb-live-(hello|qr)/.test(name)), []);
say(failures ? `\n${failures} FAILED` : '\nAll passed');
// End here and now. The connections to Cloudflare's reports stay half open, because Cloudflare doesn't answer our goodbye once the
// program is deleted. Node would wait for them forever.
process.exit(failures ? 1 : 0);
