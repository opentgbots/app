/**
 * Runs the shared parts on the real Cloudflare, in the test account.
 *
 * The other tests use a stand-in for Cloudflare's database. This one shows that the real one behaves the same.
 * It installs a small bot with an invented bot token, plays Telegram itself, looks into the database to see
 * what happened, and removes everything again. No real person or bot is involved.
 *
 * Usage: npm run test:cloudflare   (needs the secrets file, see docs/FINDINGS.md)
 */

import { readFileSync, readdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { cloudflare } from '../../experiments/lib/cloudflare.mjs';
import { hide, say } from '../../experiments/lib/tokens.mjs';
import { workers } from '../../experiments/lib/workers.mjs';
import { waitUntilSteady } from '../../command/steady.mjs';
import { fingerprint, newOwnerCode } from '../../shared/access/access.js';
import { ACCESS_TABLE, SAVE_CODE } from '../../shared/access/d1-store.js';
import { KV_TABLE } from '../../shared/adapter/kv.js';
import { UPDATES_TABLE } from '../../shared/adapter/once.js';

const NAME = 'otb-live-test';
const LABEL = 'live-test 1.0.0';

/**
 * The bot. For each message it does some work with kv and stores the results under "result:…", where this
 * script can read them. `attempt` also stores errors, as text.
 */
const BOT = `
import { api, kv, BotApiError, InputFile, KvError } from 'sdk';
const attempt = async (work) => { try { return await work(); } catch (error) { return error.name + ' ' + (error.type ?? error.code ?? error.message); } };
export default async function (message, ctx) {
  if (message.text === '/start') {
    await kv.set('result:greeted', JSON.stringify(ctx.update).includes('otb-') ? 'the bot saw the code' : 'yes');
  }
  if (message.text === 'count') await kv.incr('result:count');
  if (message.text === 'burn') {
    await kv.incr('result:burn');
    for (let i = 0; ; i += 1) Math.sqrt(i); // computes forever, until Cloudflare stops it
  }
  if (message.text === 'fail') throw new Error('on purpose');
  if (message.text === 'work') {
    await kv.set('n', 2n ** 53n + 1n);
    await kv.set('list', [1, 'ü😀', { a: null }], { ttl: 600 });
    await kv.set('text', '5');
    const keys = Array.from({ length: 100 }, (_, i) => 'k' + i);
    await kv.set('k7', 7);
    await kv.set('result:work', {
      large: String(await kv.incr('n', 2, { bigint: true })),
      list: await kv.get('list'),
      many: (await kv.getMany(keys))[7],
      added: [await kv.add('once', 1), await kv.add('once', 2)],
      swapped: [(await kv.compareAndSwap('once', 1, 3)).ok, (await kv.compareAndSwap('once', 1, 4)).ok],
      removed: [await kv.delete('once'), await kv.delete('once')],
      page: await kv.list({ prefix: 'k', limit: 1 }),
      notANumber: await attempt(() => kv.incr('text')),
      isKvError: await kv.incr('text').catch((error) => error instanceof KvError),
      telegram: await attempt(() => api.getMe()),
      file: await attempt(() => api.sendDocument({ chat_id: 1, document: new InputFile(new Uint8Array(9), 'a.bin') })),
      isBotApiError: await api.getMe().catch((error) => error instanceof BotApiError),
      website: await attempt(() => fetch('https://example.com')),
    });
  }
}`;

const cf = cloudflare();
const w = workers(cf, await cf.accountId());
let failures = 0;
/** Compare two values, print the result, and remember whether anything was different. */
function check(what, actual, expected) {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  if (!same) failures += 1;
  say(`${same ? 'ok  ' : 'FAIL'}  ${what}${same ? '' : `\n      got ${JSON.stringify(actual)}\n      not ${JSON.stringify(expected)}`}`);
}

try {
  // --- Install -----------------------------------------------------------------------
  const database = await w.ensureDatabase(NAME);
  await w.sql(database.uuid, ACCESS_TABLE + KV_TABLE + UPDATES_TABLE);
  await w.sql(database.uuid, ACCESS_TABLE + KV_TABLE + UPDATES_TABLE); // repeating it must be fine
  const program = await w.ensureProgram(NAME);
  const url = program.subdomain.url;

  const modules = {
    'start.js': `import { createStart } from './otb/adapter/start.js';
      import message from './tgcloud/handlers/message.js';
      export default createStart({ message }, '${LABEL}');`,
    'tgcloud/handlers/message.js': BOT,
    // Cloudflare looks for 'sdk' next to the file that imports it. This one line passes everything on.
    'tgcloud/handlers/sdk': `export * from '../../otb/adapter/sdk.js';`,
  };
  for (const folder of ['access', 'adapter']) {
    const from = new URL(`../../shared/${folder}/`, import.meta.url);
    for (const file of readdirSync(from).filter((name) => name.endsWith('.js'))) {
      modules[`otb/${folder}/${file}`] = readFileSync(new URL(file, from), 'utf8');
    }
  }
  const secret = randomBytes(32).toString('base64url');
  hide(secret, 'webhook secret');
  await w.uploadVersion(NAME, 'start.js', modules, [
    { type: 'd1', name: 'DB', id: database.uuid },
    { type: 'secret_text', name: 'BOT_TOKEN', text: '1:invented' },
    { type: 'secret_text', name: 'WEBHOOK_SECRET', text: secret },
  ]);
  // Without this, some messages below would reach a data centre that doesn't know the bot yet.
  check('the bot is live', await waitUntilSteady(async () => (await (await fetch(url)).text()) === `OpenTgBots: ${LABEL}`), true);

  let updates = 0; // every message gets its own number, as from Telegram
  /** Send the bot a message as Telegram would. Returns the whole answer. */
  async function deliver(person, text, given = secret, number = (updates += 1)) {
    return fetch(url, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': given, 'User-Agent': 'otb-test/1.0' },
      body: JSON.stringify({ update_id: number, message: { text, from: { id: person }, chat: { id: person, type: 'private' } } }),
    });
  }
  /** The same, but returns only the bot's verdict, such as "owner". */
  const write = async (...message) => (await deliver(...message)).text();
  /** Look into the bot's database. */
  const stored = async (key) => {
    const { results } = await w.sql(database.uuid, 'SELECT value FROM otb_kv WHERE key = ?', [key]);
    return results.length ? JSON.parse(results[0].value) : null;
  };

  // --- Access --------------------------------------------------------------------------
  check('a wrong secret is refused', await write(1, 'x', 'wrong'), 'refused');
  check('before the claim everybody is a stranger', await write(1, 'x'), 'stranger');
  /** Save a new owner code, exactly as the installer will. */
  const offer = async (seconds) => {
    const code = newOwnerCode();
    hide(code, 'owner code');
    await w.sql(database.uuid, SAVE_CODE, [await fingerprint(code), Math.floor(Date.now() / 1000) + seconds]);
    return code;
  };
  check('an expired link is refused', await write(1, `/start ${await offer(-10)}`), 'expired');
  const code = await offer(600);
  // Ten people open the link at the same moment. Their numbers are as large as Telegram's can get.
  const people = Array.from({ length: 10 }, (_, i) => 2 ** 52 - 20 + i);
  const verdicts = await Promise.all(people.map((person) => write(person, `/start ${code}`)));
  check('of ten people at once, exactly one gets the bot', verdicts.filter((v) => v === 'claimed').length, 1);
  const owner = people[verdicts.indexOf('claimed')];
  check('the bot greeted the owner without seeing the code', await stored('result:greeted'), 'yes');
  check('the owner is known', await write(owner, 'x'), 'owner');
  check('the used link is worth nothing', await write(1, `/start ${code}`), 'stranger');

  // --- Storage --------------------------------------------------------------------------
  await Promise.all(Array.from({ length: 20 }, () => write(owner, 'count')));
  check('of twenty messages at once, none is lost', await stored('result:count'), 20);
  await write(owner, 'work');
  check('kv, api and the closed internet behave as in the contract', await stored('result:work'), {
    large: '9007199254740995', list: [1, 'ü😀', { a: null }], many: 7, added: [true, false], swapped: [true, false],
    removed: [true, false], page: { keys: ['k7'], cursor: null }, notANumber: 'KvError NOT_A_NUMBER', isKvError: true,
    telegram: 'BotApiError 401', file: 'BotApiError 401', isBotApiError: true,
    website: 'Error This bot tried to contact a website. Only calls to Telegram are allowed, through `api`.',
  });
  check('a mistake in the bot doesn\'t reach Telegram', await write(owner, 'fail'), 'owner');

  // --- Repeated messages ------------------------------------------------------------------
  const twins = await Promise.all([1, 2, 3].map(() => write(owner, 'count', secret, 5000)));
  check('of three copies at once, one is handled', twins.sort(), ['owner', 'repeated', 'repeated']);
  check('the copies were counted once', await stored('result:count'), 21);
  const stopped = await deliver(owner, 'burn', secret, 5001);
  say(`      a bot that computes forever: Cloudflare answers ${stopped.status} ${(await stopped.text()).slice(0, 80)}`);
  check('that answer makes Telegram send the message again', stopped.ok, false);
  check('the second time, the bot doesn\'t run', await write(owner, 'burn', secret, 5001), 'repeated');
  check('the work before the stop was done once', await stored('result:burn'), 1);
} finally {
  // `finally` runs even if something above failed, so nothing stays behind.
  await w.removeProgram(NAME);
  await w.removeDatabase(NAME);
}
const left = await w.listOurs();
check('nothing of this test is left', [...left.programs, ...left.databases].includes(NAME), false);
say(failures ? `\n${failures} FAILED` : '\nAll passed');
process.exitCode = failures ? 1 : 0;
