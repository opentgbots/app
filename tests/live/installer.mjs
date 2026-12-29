/**
 * Runs the installer against the real Cloudflare, in the test account.
 *
 * The local tests use a stand-in for Cloudflare. This one shows that the real one behaves the same. It plays
 * Telegram itself, with an invented bot token, so no real person or bot is involved. It removes everything again.
 *
 * There are four scenes. Each has its own bot, so they don't disturb each other and run at the same time.
 *
 * Usage: npm run test:installer   (needs the token file, see docs/INSTALL.md)
 */

import { readShared } from '../../command/files.mjs';
import { CLOUDFLARE, USUAL_FILE, readTokenFile } from '../../command/tokens.mjs';
import { createInstaller } from '../../installer/installer.js';

const BOT_TOKEN = '1:invented';
const { get, redact } = readTokenFile(USUAL_FILE);

/** Do some work that should fail, and return the code of the error. */
const codeOf = (work) => work.then(() => 'no error', (error) => error.code ?? error.message);

/** The kinds of changes on Cloudflare at which a scene can break the connection. */
const CHANGES = {
  database: (method, path) => method === 'POST' && path.endsWith('/d1/database'),
  program: (method, path) => method === 'POST' && path.endsWith('/workers/workers'),
  upload: (method, path) => method === 'POST' && path.endsWith('/versions'),
  'owner code': (method, path, body) => path.endsWith('/query') && body.includes('code_fingerprint = ?1'),
  'deleted program': (method, path) => method === 'DELETE' && path.includes('/workers/workers/'),
};

/** Everything one scene needs: its own bot, its own Telegram and its own list of results. */
function stage(id) {
  const lines = [];
  let failures = 0;
  /** Compare two values, and remember the result. */
  function check(what, actual, expected) {
    const same = JSON.stringify(actual) === JSON.stringify(expected);
    if (!same) failures += 1;
    lines.push(`${same ? 'ok  ' : 'FAIL'}  ${what}`);
    if (!same) lines.push(`      got ${JSON.stringify(actual)}`, `      not ${JSON.stringify(expected)}`);
  }

  // --- The connection: Cloudflare is real, Telegram is ours, and it can break ---------------------------------
  let webhook = {}; // what the installer told Telegram
  const connection = { breakAt: null }; // a name from CHANGES; null means that the connection is fine
  async function send(url, options = {}) {
    if (url.startsWith('https://api.telegram.org/')) {
      const method = url.split('/').at(-1);
      if (method === 'setWebhook') webhook = JSON.parse(options.body);
      const result = { getMe: { id: 1, username: 'invented_bot' }, getWebhookInfo: { url: webhook.url ?? '' }, setWebhook: true, setMySettings: true }[method];
      return Response.json({ ok: true, result });
    }
    const answer = await fetch(url, options);
    // The worst moment: Cloudflare did the work, but the phone never hears about it.
    if (connection.breakAt && CHANGES[connection.breakAt](options.method, new URL(url).pathname, options.body ?? '')) {
      throw new Error('no internet');
    }
    return answer;
  }

  const installerWith = (options = {}) => createInstaller({ cloudflareToken: get(CLOUDFLARE), shared: readShared(), send, ...options });

  /** The bot. It counts the messages that arrive. */
  const bot = (version, extra = {}, setup = []) => ({
    description: {
      contract: 1, id, name: 'Live test', description: 'Only for a test.', version, access: ['owner'],
      setup, websites: [], stores: [], schedules: {}, reads_all_messages: false,
    },
    files: {
      'tgcloud/handlers/message.js': `import { kv } from 'sdk';
import { name } from '../lib/words.js';
// ${version} ü😀
export default async function () { await kv.incr(name); }`,
      'tgcloud/lib/words.js': 'export const name = \'messages\';',
      ...extra,
    },
  });

  let updates = 0;
  /** Play Telegram: deliver a message from a person. Returns the bot's verdict, such as "owner". */
  const write = (person, text) => deliver({ message: { text, from: { id: person }, chat: { id: person, type: 'private' } } });
  /** Play Telegram: deliver anything, for example a button press. */
  async function deliver(update, repeat = 10) {
    updates += 1;
    const answer = await fetch(webhook.url, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': webhook.secret_token, 'User-Agent': 'otb-test/1.0' },
      body: JSON.stringify({ update_id: updates, ...update }),
    });
    const verdict = await answer.text();
    // Right after an upload, some of Cloudflare's data centres still have the old secret (403), or don't know the address (404) or the
    // program (Cloudflare's error 1104) yet. The bot hasn't run then. Telegram tries again, and so do we. Any other error counts.
    const isTooEarly = [403, 404].includes(answer.status) || (answer.status === 500 && verdict.includes('Script not found'));
    if (isTooEarly && repeat > 0) {
      await new Promise((done) => { setTimeout(done, 1000); });
      updates -= 1; // Telegram repeats a message with the same number
      return deliver(update, repeat - 1);
    }
    return verdict;
  }
  /** Play a person who opens an owner link. */
  const open = (person, link) => write(person, `/start ${new URL(link).searchParams.get('start')}`);

  return { id, lines, check, connection, installerWith, installer: installerWith(), bot, write, deliver, open, failed: () => failures };
}

const question = { id: 'limit', label: 'Limit?', type: 'number', default: null, secret: false };

/** Interrupted installs, a complete one, and the owner links. */
async function links({ id, check, connection, installerWith, installer, bot, write, open }) {
  const install = (one = installer) => one.install(bot('1.0.0'), { botToken: BOT_TOKEN });
  for (const change of ['database', 'program', 'upload', 'owner code']) {
    connection.breakAt = change;
    check(`the connection breaks at the ${change}`, await codeOf(install()), 'offline');
    connection.breakAt = null;
    if (change === 'program') {
      check('a half installed bot is listed as incomplete', (await installer.list()).find((one) => one.place === id)?.version, null);
    }
  }
  const { link: old } = await install(installerWith({ linkSeconds: -10 }));
  check('an expired link is refused', await open(1, old), 'expired');
  const replaced = await installer.newLink(id);
  const link = await installer.newLink(id);
  check('a replaced link is refused', await open(1, replaced), 'stranger');
  check('a new link works', await open(1, link), 'claimed');
  check('the used link is refused', await open(2, link), 'stranger');
  check('a stranger is refused', await write(2, 'hello'), 'stranger');
  check('no new link once there is an owner', await installer.newLink(id), null);
}

/** Check code, update and reinstall. */
async function updating({ check, installer, bot, write, open }) {
  const { link } = await installer.install(bot('1.0.0'), { botToken: BOT_TOKEN });
  check('the link works', await open(1, link), 'claimed');
  check('the installed code is identical', await installer.check(bot('1.0.0')),
    { same: true, version: '1.0.0', otherShared: false, differences: [] });
  const broken = bot('1.1.0', { 'tgcloud/lib/words.js': 'export const name = nothing.here;' });
  check('code that can\'t start is refused', await codeOf(installer.update(broken)), 'bad-bot');
  check('the old version goes on working', await write(1, 'hello'), 'owner');
  const next = bot('1.1.0', { 'tgcloud/lib/more/new.js': 'export default 1;' }, [question]);
  check('an update without its new answer is refused', await codeOf(installer.update(next)), 'answers');
  check('update', await installer.update(next, { answers: { limit: 5 } }), { from: '1.0.0', to: '1.1.0' });
  check('after the update the owner is known', await write(1, 'hello'), 'owner');
  check('the new code is identical', (await installer.check(next)).same, true);
  check('the old code is recognised as different', (await installer.check(bot('1.0.0'))).same, false);
  check('going back to an older version is refused', await codeOf(installer.update(bot('1.0.0'))), 'older-version');
  check('a reinstall keeps the owner', (await installer.install(next, { botToken: BOT_TOKEN })).link, null);
  check('after the reinstall the owner is known', await write(1, 'hello'), 'owner');
}

/** Removal of a broken bot, an interrupted removal, and a new install afterwards. */
async function removal({ id, check, connection, installer, bot, write, open }) {
  const failing = bot('1.0.0', { 'tgcloud/handlers/message.js': 'export default () => { throw new Error("always"); };' });
  const { link } = await installer.install(failing, { botToken: BOT_TOKEN });
  check('a bot that always fails still gets its owner', await open(1, link), 'claimed');
  connection.breakAt = 'deleted program';
  check('the removal is interrupted', await codeOf(installer.remove(id)), 'offline');
  connection.breakAt = null;
  check('the removal goes on where it stopped', await installer.remove(id), { telegram: 'nothing' });
  // Telegram refused the invented token, so it still has the old address. That must not prevent a new install.
  await installer.install(bot('1.0.0'), { botToken: BOT_TOKEN });
  check('after a removal, the old owner is a stranger', await write(1, 'hello'), 'stranger');
  check('removal with a token that Telegram refuses', await installer.remove(id), { telegram: 'failed', reason: 'Unauthorized' });
}

/** A bot in groups: who gets in, and does it stay that way when the group gets a new number, and after an update? */
async function groups({ check, installer, bot, write, deliver, open }) {
  const forGroups = (version) => {
    const one = bot(version, { 'tgcloud/handlers/inline_query.js': 'export default async () => {};', 'tgcloud/handlers/callback_query.js': 'export default async () => {};' });
    Object.assign(one.description, { contract: 3, access: ['owner', 'group'] });
    return one;
  };
  const [HOME, BIG] = [{ id: -5, type: 'group' }, { id: -1009007199254, type: 'supergroup' }]; // a number as long as Telegram's
  const say = (person, chat, more = {}) => deliver({ message: { text: 'x', from: { id: person }, chat, date: Math.floor(Date.now() / 1000), ...more } });
  const press = (person, message, instance) => deliver({ callback_query: { id: 'c', from: { id: person }, message, chat_instance: instance, data: 'x' } });
  const type = (person) => deliver({ inline_query: { id: 'q', from: { id: person }, query: '20 Pizza' } });
  const added = { new_chat_members: [{ id: 1 }] }; // the number of the invented bot

  const { link } = await installer.install(forGroups('1.0.0'), { botToken: BOT_TOKEN });
  check('the link works', await open(1, link), 'claimed');
  check('a stranger can\'t add the bot', await say(2, HOME, added), 'unwanted');
  check('that group stays closed, also for the owner', await say(1, HOME), 'ignored');
  check('the owner adds it', await say(1, HOME, added), 'member');
  check('before a friend has used the bot, they can\'t type behind its name', await type(2), 'ignored');
  check('a friend writes', await say(2, HOME), 'member');
  check('a friend types behind its name', await type(2), 'member');
  check('a stranger types behind its name', await type(3), 'ignored');
  check('an old unseen message is refused', await say(2, HOME, { ephemeral_message_id: 4, date: 1_700_000_000 }), 'ignored');
  check('in a private chat, the friend is a stranger', await write(2, 'hello'), 'stranger');
  check('a button', await press(2, { chat: HOME }, 'home'), 'member');
  check('a button without a group, from somebody new', await press(4, undefined, 'home'), 'member');
  check('the same in another chat', await press(5, undefined, 'elsewhere'), 'ignored');
  check('the group becomes a supergroup', await say(1, HOME, { migrate_to_chat_id: BIG.id }), 'ignored');
  check('the new number is open', await say(2, BIG), 'member');
  check('the old one isn\'t', await say(2, HOME), 'ignored');
  check('update', await installer.update(forGroups('1.1.0')), { from: '1.0.0', to: '1.1.0' });
  check('after the update, the group is still open', await say(2, BIG), 'member');
  check('the installed code is identical', (await installer.check(forGroups('1.1.0'))).same, true);
  check('the friend leaves', await say(2, BIG, { left_chat_member: { id: 2 } }), 'member');
  check('now they can\'t type behind its name any more', await type(2), 'ignored');
  check('the bot is removed', await say(1, BIG, { left_chat_member: { id: 1 } }), 'ignored');
  check('the group is closed', await say(1, BIG), 'ignored');
}

/** Play one scene from start to end, clean up, and print its results. Returns the number of failures. */
async function play(name, scene) {
  const started = Date.now();
  const the = stage(`live-${name}`);
  const clear = () => the.installer.remove(the.id).catch((error) => { if (error.code !== 'not-installed') throw error; });
  try {
    await clear(); // something may be left of an earlier test that was stopped
    await scene(the);
  } catch (error) {
    the.check(`the scene stopped: ${error.stack}`, true, false);
  }
  the.connection.breakAt = null;
  await clear();
  the.check('nothing of this scene is left', (await the.installer.list()).some(({ place }) => place === the.id), false);
  console.log(redact(`\n${name}, ${Math.round((Date.now() - started) / 1000)} seconds\n${the.lines.join('\n')}`));
  return the.failed();
}

const failures = await Promise.all([play('links', links), play('updating', updating), play('removal', removal), play('groups', groups)]);
const sum = failures.reduce((a, b) => a + b, 0);
console.log(sum ? `\n${sum} FAILED` : '\nAll passed');
process.exitCode = sum ? 1 : 0;
