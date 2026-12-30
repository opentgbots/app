/** Tests for the installer and the command, with a stand-in for Cloudflare and Telegram. */

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readShared } from '../command/files.mjs';
import { toAnswer } from '../command/otb.mjs';
import { CLOUDFLARE, TELEGRAM, createTokenFile, onlyTokenFile, readTokenFile } from '../command/tokens.mjs';
import { createInstaller, isOlder, placeFor } from '../installer/installer.js';
import { packageBot, sharedVersion, toBase64 } from '../installer/package.js';
import { UPDATE_TYPES } from '../shared/contract/bot-json.js';
import { ACCOUNT, BOT_TOKEN, CLOUDFLARE_TOKEN, fakeWorld } from './helpers/fake-world.mjs';

const shared = readShared();
const currency = { id: 'currency', label: 'Which currency?', type: 'choice', options: ['EUR', 'USD'], default: 'EUR', secret: false };

/** A small bot. `version` and `setup` differ between the tests. */
const bot = (version = '1.0.0', setup = [], extra = {}) => ({
  description: {
    contract: 1, id: 'test-bot', name: 'Test Bot', description: 'Says hello.', version, access: ['owner'],
    setup, websites: [], stores: [], schedules: {}, reads_all_messages: false,
  },
  files: {
    'tgcloud/handlers/message.js': `import { hi } from '../lib/deep/texts.js'; export default () => hi; // ${version}`,
    'tgcloud/lib/deep/texts.js': 'export const hi = "ü😀";',
    ...extra,
  },
});

/** An installer that talks to a fake world and never really waits. */
const installerFor = (world, options = {}) => createInstaller({
  cloudflareToken: CLOUDFLARE_TOKEN, shared, send: world.send, pause: async () => {}, ...options,
});
const code = (expected) => (error) => {
  assert.equal(error.code, expected, error.stack);
  return true;
};
/** Look into the bot's database. */
const stored = async (world, key) => (await world.databases.get('otb-test-bot').d1
  .prepare('SELECT value FROM otb_kv WHERE key = ?1').bind(key).first())?.value;

test('install: the owner gets in, strangers don\'t, and the link works once', async () => {
  const world = fakeWorld();
  world.slow = 5; // the first address of a new account needs a moment
  const steps = [];
  const installer = installerFor(world, { onStep: (step) => steps.push(step) });
  const { username, link } = await installer.install(bot(), { botToken: BOT_TOKEN });
  assert.equal(username, 'invented_bot');
  assert.match(link, /^https:\/\/t\.me\/invented_bot\?start=otb-[\w-]{43}$/);
  assert.deepEqual(steps, ['telegram-checked', 'database', 'program', 'uploaded', 'address', 'connected']);

  assert.equal(await world.write(2, 'hello'), 'stranger');
  assert.equal(await world.open(1, link), 'claimed');
  assert.equal(await world.open(2, link), 'stranger');
  assert.equal(await world.write(1, 'hello'), 'owner');
  assert.deepEqual(world.heard, ['/start', 'hello']);
  assert.deepEqual(await installer.list(), [{ place: 'test-bot', id: 'test-bot', version: '1.0.0', username: 'invented_bot', leaving: false }]);

  // The settings that protect people: no logs, no public old versions, and a secret for Telegram.
  const { settings } = world.programs.get('otb-test-bot');
  assert.equal(settings.observability.enabled, false);
  assert.equal(settings.subdomain.previews_enabled, false);
  assert.match(world.webhook.secret_token, /^[0-9a-f]{64}$/);
  // An update can't change what Telegram sends, because the bot token is gone by then. So it must be everything.
  assert.deepEqual(world.webhook.allowed_updates, UPDATE_TYPES);
  assert.equal(world.webhook.drop_pending_updates, true);
});

test('a bot for groups gets its settings at Telegram, and all others keep theirs', async () => {
  const world = fakeWorld();
  await installerFor(world).install(bot(), { botToken: BOT_TOKEN });
  assert.equal(world.settings, null);
  assert.ok(!world.programs.get('otb-test-bot').running.texts['start.js'].includes('groups'));

  // The same bot, now for groups. Installing again with the token is the way to get there.
  const forGroups = (version, extra) => {
    const one = bot(version, [], extra);
    Object.assign(one.description, { contract: 3, access: ['owner', 'group'] });
    return one;
  };
  await installerFor(world).install(forGroups('1.1.0'), { botToken: BOT_TOKEN });
  assert.deepEqual(world.settings, { can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false });
  const typing = { 'tgcloud/handlers/inline_query.js': 'export default () => {};' };
  const { link } = await installerFor(world).install(forGroups('1.2.0', typing), { botToken: BOT_TOKEN });
  assert.equal(world.settings.supports_inline_queries, true);
  await assert.rejects(installerFor(world).install(bot('1.3.0', [], typing), { botToken: BOT_TOKEN }), code('bad-bot'));

  // And it works: a stranger can't add it, the owner can, and both still hold after an update.
  const add = (person) => world.deliver({ from: { id: person }, chat: { id: -5, type: 'group' }, new_chat_members: [{ id: 1000 }] });
  assert.equal(await world.open(1, link), 'claimed');
  assert.equal(await add(2), 'unwanted');
  assert.deepEqual(world.left, [-5]);
  assert.equal(await add(1), 'member');
  await installerFor(world).update(forGroups('1.3.0', typing));
  assert.equal(await world.deliver({ text: 'hi all', from: { id: 2 }, chat: { id: -5, type: 'group' } }), 'member');
  assert.deepEqual(world.heard, ['/start', 'added to group -5', 'hi all']);
});

test('Telegram hears of a new address only after five good answers in a row', async () => {
  const world = fakeWorld();
  let visits = 0;
  // As on the real Cloudflare: the second and the sixth request reach a data centre that doesn't know the bot yet.
  const send = async (url, options) => {
    if (!url.includes('.workers.dev')) {
      if (url.endsWith('/setWebhook')) assert.equal(visits, 11);
      return world.send(url, options);
    }
    visits += 1;
    return [2, 6].includes(visits) ? new Response('There is nothing here yet', { status: 404 }) : world.send(url, options);
  };
  await installerFor(world, { send }).install(bot(), { botToken: BOT_TOKEN });
  assert.ok(world.webhook.url);
});

test('an expired link is refused and a new one works', async () => {
  const world = fakeWorld();
  const { link } = await installerFor(world, { linkSeconds: -10 }).install(bot(), { botToken: BOT_TOKEN });
  assert.equal(await world.open(1, link), 'expired');
  const installer = installerFor(world);
  const second = await installer.newLink('test-bot');
  const third = await installer.newLink('test-bot');
  assert.equal(await world.open(1, second), 'stranger'); // replaced by the third
  assert.equal(await world.open(1, third), 'claimed');
  assert.equal(await installer.newLink('test-bot'), null);
});

/** Run some work in many fresh worlds, and break the connection at a different request each time. */
async function breakEverywhere(prepare, work, afterwards) {
  for (const after of [false, true]) {
    let broke = 0;
    for (let call = 1; ; call += 1) {
      const world = fakeWorld();
      await prepare(world);
      const before = world.calls.length;
      world.breakAt = { call: before + call, after };
      const error = await work(world).then(() => null, (failure) => failure);
      if (error) {
        assert.equal(error.code, 'offline', error.stack);
        broke += 1;
      }
      const reached = world.calls.length >= before + call;
      world.breakAt = null;
      await afterwards(world, `request ${call}, ${after ? 'after' : 'before'} it did its work`);
      if (!reached) break; // the work needs fewer requests than this, so every one of them has been tried
    }
    assert.ok(broke > 3, 'the connection should have broken in several places');
  }
}

test('an install that is interrupted anywhere can be started again', async () => {
  await breakEverywhere(async () => {}, (world) => installerFor(world).install(bot(), { botToken: BOT_TOKEN }), async (world, where) => {
    const { link } = await installerFor(world).install(bot(), { botToken: BOT_TOKEN });
    assert.deepEqual([world.programs.size, world.databases.size], [1, 1], where);
    assert.equal(await world.open(1, link), 'claimed', where);
    assert.equal(await world.write(1, 'hello'), 'owner', where);
  });
});

test('the person never notices when Cloudflare stumbles for a moment, wherever that happens', async () => {
  for (const after of [false, true]) {
    for (let call = 1; ; call += 1) {
      const world = fakeWorld();
      world.hiccup = { call, after, times: 2 };
      const where = `request ${call}, ${after ? 'after' : 'before'} it did its work`;
      const { link } = await installerFor(world).install(bot(), { botToken: BOT_TOKEN }).catch((error) => assert.fail(`${where}: ${error.message}`));
      if (world.hiccup.times === 2) break; // the install needs fewer requests than this, so every one has been tried
      world.hiccup = null;
      assert.deepEqual([world.programs.size, world.databases.size], [1, 1], where);
      assert.equal(await world.open(1, link), 'claimed', where);
      await installerFor(world).remove('test-bot');
      assert.deepEqual([world.programs.size, world.databases.size], [0, 0], where);
    }
  }
});

test('if Cloudflare keeps failing, the installer stops, says so plainly, and can start again', async () => {
  const world = fakeWorld();
  const pauses = [];
  world.hiccup = { call: 1, after: false, times: Infinity };
  await assert.rejects(installerFor(world, { pause: async (ms) => { pauses.push(ms); } }).install(bot(), { botToken: BOT_TOKEN }), (error) => {
    assert.equal(error.code, 'cloudflare');
    assert.match(error.message, /^Cloudflare has a problem at the moment.*try again/);
    assert.match(error.message, /7500/, 'the details are still there, for whoever has to help');
    return true;
  });
  assert.ok(pauses.reduce((sum, ms) => sum + ms, 0) < 30_000, 'nobody waits for long');
  world.hiccup = null;
  assert.ok((await installerFor(world).install(bot(), { botToken: BOT_TOKEN })).link);
});

test('an update that is interrupted anywhere can be started again', async () => {
  const next = bot('1.1.0', [currency]);
  await breakEverywhere(async (world) => {
    const { link } = await installerFor(world).install(bot(), { botToken: BOT_TOKEN });
    await world.open(1, link);
  }, (world) => installerFor(world).update(next, { answers: { currency: 'USD' } }), async (world, where) => {
    assert.equal(await world.write(1, 'hello'), 'owner', where); // in between, the bot goes on working
    const installer = installerFor(world);
    const open = await installer.openQuestions(next.description);
    await installer.update(next, { answers: open.length ? { currency: 'USD' } : {} });
    assert.equal(await stored(world, 'setup:currency'), '"USD"', where);
    assert.equal((await installer.check(next)).same, true, where);
    assert.equal(await world.write(1, 'hello'), 'owner', where);
  });
});

test('a removal that is interrupted anywhere can be started again and leaves nothing', async () => {
  await breakEverywhere((world) => installerFor(world).install(bot(), { botToken: BOT_TOKEN }),
    (world) => installerFor(world).remove('test-bot'), async (world, where) => {
      // If only the very last answer got lost, nothing is left to remove.
      await installerFor(world).remove('test-bot').catch(code('not-installed'));
      assert.deepEqual([world.programs.size, world.databases.size, world.webhook], [0, 0, {}], where);
    });
});

test('a reinstall keeps the owner, the data and the waiting messages', async () => {
  const world = fakeWorld();
  const installer = installerFor(world);
  const { link } = await installer.install(bot('1.0.0', [currency]), { botToken: BOT_TOKEN, answers: { currency: 'USD' } });
  await world.open(1, link);
  // The stored answer is still there, so it isn't asked for again.
  assert.deepEqual(await installer.openQuestions(bot('1.0.0', [currency]).description), []);
  assert.equal((await installer.install(bot('1.0.0', [currency]), { botToken: BOT_TOKEN })).link, null);
  assert.equal(await world.write(1, 'hello'), 'owner');
  assert.equal(await stored(world, 'setup:currency'), '"USD"');
  assert.equal(world.webhook.drop_pending_updates, false);

  // After a removal, everything starts from zero.
  assert.deepEqual(await installer.remove('test-bot'), { telegram: 'disconnected' });
  assert.deepEqual(await installer.list(), []);
  const again = await installer.install(bot(), { botToken: BOT_TOKEN });
  assert.equal(await world.write(1, 'hello'), 'stranger');
  assert.equal(await world.open(1, again.link), 'claimed');
});

test('an update needs no bot token, keeps the owner and asks only new questions', async () => {
  const world = fakeWorld();
  const installer = installerFor(world);
  const { link } = await installer.install(bot('1.9.0', [currency]), { botToken: BOT_TOKEN, answers: { currency: 'EUR' } });
  await world.open(1, link);
  const limit = { id: 'limit', label: 'Which limit?', type: 'number', default: null, secret: false };
  const next = bot('1.10.0', [currency, limit]);
  assert.deepEqual(await installer.openQuestions(next.description), [limit]);
  await assert.rejects(installer.update(next), (error) => code('answers')(error) && /Which limit\?/.test(error.message));
  await assert.rejects(installer.update(next, { answers: { limit: '5' } }), code('answers')); // a text, not a number
  await assert.rejects(installer.update(next, { answers: { limit: 5, other: 1 } }), code('answers'));
  assert.deepEqual(await installer.list(), [{ place: 'test-bot', id: 'test-bot', version: '1.9.0', username: 'invented_bot', leaving: false }]); // nothing has changed yet

  assert.deepEqual(await installer.update(next, { answers: { limit: 5 } }), { from: '1.9.0', to: '1.10.0' });
  assert.equal(await world.write(1, 'hello'), 'owner');
  assert.deepEqual([await stored(world, 'setup:currency'), await stored(world, 'setup:limit')], ['"EUR"', '5']);
  await assert.rejects(installer.update(bot('1.9.0')), code('older-version'));
  await assert.rejects(installer.install(bot('1.9.0'), { botToken: BOT_TOKEN }), code('older-version'));
});

test('code that Cloudflare refuses leaves the old version running', async () => {
  const world = fakeWorld();
  const installer = installerFor(world);
  const { link } = await installer.install(bot(), { botToken: BOT_TOKEN });
  await world.open(1, link);
  const broken = bot('1.1.0', [], { 'tgcloud/lib/bad.js': 'BROKEN' });
  await assert.rejects(installer.update(broken), code('bad-bot'));
  assert.equal(await world.write(1, 'hello'), 'owner');
  assert.deepEqual(await installer.list(), [{ place: 'test-bot', id: 'test-bot', version: '1.0.0', username: 'invented_bot', leaving: false }]);
});

test('check code notices every kind of difference', async () => {
  const world = fakeWorld();
  const installer = installerFor(world);
  await installer.install(bot(), { botToken: BOT_TOKEN });
  assert.deepEqual(await installer.check(bot()), { same: true, version: '1.0.0', otherShared: false, differences: [] });

  const { running } = world.programs.get('otb-test-bot');
  const original = running.modules;
  const find = async (modules) => {
    running.modules = modules;
    const { same, differences } = await installer.check(bot());
    assert.equal(same, false);
    return differences;
  };
  const file = 'otb/access/access.js';
  const changed = original.map((m) => (m.name === file ? { ...m, content_base64: toBase64(`${shared.modules[file]} `) } : m));
  assert.deepEqual(await find(changed), [{ file, problem: 'changed' }]);
  assert.deepEqual(await find(original.filter((m) => m.name !== file)), [{ file, problem: 'missing' }]);
  assert.deepEqual(await find([...original, { name: 'extra.js', content_base64: '' }]), [{ file: 'extra.js', problem: 'extra' }]);
  running.main_module = 'extra.js';
  assert.deepEqual(await find(original), [{ file: 'start.js', problem: 'changed' }]);
  running.main_module = 'start.js';

  // A bot from an older OpenTgBots is different, but the result says why, and an update repairs it.
  const newer = installerFor(world, { shared: { ...shared, modules: { ...shared.modules, [file]: '// newer' } } });
  const result = await newer.check(bot());
  assert.deepEqual([result.same, result.otherShared, result.differences], [false, true, [{ file, problem: 'changed' }]]);
});

test('broken and half installed bots can be removed', async () => {
  const cases = {
    'the token was revoked': [(world) => { world.revoked = true; }, 'failed'],
    'the program has no code yet': [(world) => { world.programs.get('otb-test-bot').running = null; }, 'nothing'],
    'the program is gone': [(world) => { world.programs.clear(); }, 'nothing'],
    'the database is gone': [(world) => { world.databases.clear(); }, 'disconnected'],
    'the program lost its token': [(world) => { world.programs.get('otb-test-bot').running.bindings = []; }, 'failed'],
    'the address never answers': [(world) => { world.slow = Infinity; }, 'failed'],
  };
  for (const [what, [breakIt, telegram]] of Object.entries(cases)) {
    const world = fakeWorld();
    const installer = installerFor(world);
    await installer.install(bot(), { botToken: BOT_TOKEN });
    breakIt(world);
    assert.equal((await installer.remove('test-bot')).telegram, telegram, what);
    assert.deepEqual([world.programs.size, world.databases.size], [0, 0], what);
  }
  await assert.rejects(installerFor(fakeWorld()).remove('test-bot'), code('not-installed'));
});

test('a Telegram bot that works elsewhere is left alone, unless the person insists', async () => {
  const world = fakeWorld();
  world.webhook = { url: 'https://somewhere.example/' };
  const installer = installerFor(world);
  await assert.rejects(installer.install(bot(), { botToken: BOT_TOKEN }), code('bot-in-use'));
  assert.deepEqual([world.programs.size, world.databases.size], [0, 0]);
  await installer.install(bot(), { botToken: BOT_TOKEN, takeOver: true });
  // Installed with one Telegram bot, and now the person comes with another one.
  world.programs.get('otb-test-bot').running.bindings.find((b) => b.name === 'BOT_ID').text = '2000';
  await assert.rejects(installer.install(bot(), { botToken: BOT_TOKEN }), code('bot-in-use'));
});

test('after a removal that couldn\'t reach Telegram, the bot can be installed again', async () => {
  const world = fakeWorld();
  const installer = installerFor(world);
  await installer.install(bot(), { botToken: BOT_TOKEN });
  world.revoked = true;
  assert.equal((await installer.remove('test-bot')).telegram, 'failed');
  world.revoked = false;
  assert.notDeepEqual(world.webhook, {}); // Telegram still has the old address
  const { link } = await installer.install(bot(), { botToken: BOT_TOKEN });
  // Messages from before the removal belong to a bot that no longer exists.
  assert.equal(world.webhook.drop_pending_updates, true);
  assert.equal(await world.open(1, link), 'claimed');
});

test('after a token leaked, installing with the new one keeps the owner and the data', async () => {
  const world = fakeWorld();
  const installer = installerFor(world);
  const { link } = await installer.install(bot('1.0.0', [currency]), { botToken: BOT_TOKEN, answers: { currency: 'USD' } });
  await world.open(1, link);
  world.botToken = '1000:new-token'; // the same bot, so the number in front stays
  await assert.rejects(installer.install(bot('1.0.0', [currency]), { botToken: BOT_TOKEN }), code('bot-token'));
  assert.equal((await installer.install(bot('1.0.0', [currency]), { botToken: world.botToken })).link, null);
  assert.equal(await world.write(1, 'hello'), 'owner');
  assert.equal(await stored(world, 'setup:currency'), '"USD"');
  // The bot on Cloudflare has the new token as well: only with that one can it disconnect itself.
  assert.deepEqual(await installer.remove('test-bot'), { telegram: 'disconnected' });
});

test('a bot whose token was revoked is noticed, also after an update, and the new token repairs it', async () => {
  const world = fakeWorld();
  const installer = installerFor(world);
  const { link } = await installer.install(bot(), { botToken: BOT_TOKEN });
  await world.open(1, link);
  assert.equal(await installer.stateOf('test-bot'), 'running');
  world.botToken = '1000:new-token';
  assert.equal(await installer.stateOf('test-bot'), 'refused');
  // Neither of these needs the token, so they work and can't notice anything. That is why the page asks for the state as well.
  assert.equal((await installer.check(bot())).same, true);
  await installer.update(bot('1.1.0'));
  assert.equal(await installer.stateOf('test-bot'), 'refused');
  await installer.install(bot('1.1.0'), { botToken: world.botToken });
  assert.equal(await installer.stateOf('test-bot'), 'running');
  assert.equal(await world.write(1, 'hello'), 'owner');
});

test('a bot with older shared code is asked for an update, which waits until the new code answers', async () => {
  const world = fakeWorld();
  const installer = installerFor(world, { pause: async () => { rounds += 1; if (rounds === 10) world.oldEdition = false; } });
  let rounds = -100;
  await installer.install(bot(), { botToken: BOT_TOKEN });
  world.oldEdition = true;
  assert.equal(await installer.stateOf('test-bot'), 'old');
  // The version of the bot is the same before and after. For ten seconds, the old code still answers.
  rounds = 0;
  await installer.update(bot());
  assert.equal(rounds, 10);
  assert.equal(await installer.stateOf('test-bot'), 'running');
});

test('while a repaired bot still answers with its old token in some places, one good answer is enough', async () => {
  const world = fakeWorld();
  await installerFor(world).install(bot(), { botToken: BOT_TOKEN });
  /** The bot gives these answers in turn, and then the last one again and again. */
  const stateFrom = (answers) => installerFor(world, {
    send: (url, options) => (url.endsWith('/token')
      ? new Response(`OpenTgBots: test-bot 1.0.0${answers.length > 1 ? answers.shift() : answers[0]}`) : world.send(url, options)),
  }).stateOf('test-bot');
  const [good, bad, old, unsure] = [', token accepted', ', token refused', '', ', token unknown'];
  assert.equal(await stateFrom([bad, bad, old, bad, good, bad]), 'running');
  assert.equal(await stateFrom([bad, bad, bad, bad, bad, bad, good]), 'running', 'one round of refusals isn\'t enough');
  assert.equal(await stateFrom([old, unsure, bad]), 'refused');
  assert.equal(await stateFrom([unsure]), 'silent', 'a bot that can\'t reach Telegram can\'t answer anybody');
});

test('mistakes are explained before anything is created, and never show a token', async () => {
  const wrongToken = 'not-the-right-token';
  const tries = [
    ['cloudflare-token', { cloudflareToken: wrongToken }, bot(), BOT_TOKEN],
    ['bot-token', {}, bot(), '1000:wrong'],
    ['bot-token', {}, bot(), 'wrong/token'],
    ['bad-bot', {}, bot('1.0'), BOT_TOKEN],
    ['bad-bot', {}, { ...bot(), files: {} }, BOT_TOKEN],
    ['answers', {}, bot('1.0.0', [currency]), BOT_TOKEN],
  ];
  for (const [expected, options, theBot, botToken] of tries) {
    const world = fakeWorld();
    await assert.rejects(async () => installerFor(world, options).install(theBot, { botToken }), (error) => {
      const everything = `${error.stack} ${JSON.stringify(error)} ${error.cause}`;
      for (const secret of [CLOUDFLARE_TOKEN, wrongToken, botToken, ACCOUNT]) assert.ok(!everything.includes(secret));
      return code(expected)(error);
    });
    assert.deepEqual([world.programs.size, world.databases.size, world.publicName], [0, 0, null]);
  }
  // The address of a call to Telegram contains the token, and so does the original error when it fails.
  const world = fakeWorld();
  world.breakAt = { call: 1, after: false };
  await assert.rejects(installerFor(world).install(bot(), { botToken: BOT_TOKEN }), (error) => {
    assert.ok(!`${error.stack} ${error.cause}`.includes(BOT_TOKEN));
    return code('offline')(error);
  });
  assert.throws(() => installerFor(fakeWorld(), { cloudflareToken: 'two words' }), code('cloudflare-token'));
});

test('the same bot can be installed twice, and each copy has its own life', async () => {
  const world = fakeWorld();
  const installer = installerFor(world);
  const second = world.addBot('second_bot');
  const places = [BOT_TOKEN, second].map((token) => placeFor('test-bot', token));
  assert.deepEqual(places, ['test-bot-1000', 'test-bot-2000']);
  const { link } = await installer.install(bot(), { botToken: BOT_TOKEN, place: places[0] });
  await installer.install(bot(), { botToken: second, place: places[1] });
  assert.deepEqual((await installer.list()).map(({ place, id, username }) => [place, id, username]),
    [['test-bot-1000', 'test-bot', 'invented_bot'], ['test-bot-2000', 'test-bot', 'second_bot']]);
  assert.equal(await world.open(1, link), 'claimed');
  assert.equal(await installer.newLink(places[0]), null);
  assert.match(await installer.newLink(places[1]), /second_bot/, 'the second one has no owner yet');

  assert.deepEqual(await installer.update(bot('1.1.0'), { place: places[1] }), { from: '1.0.0', to: '1.1.0' });
  assert.equal((await installer.check(bot(), { place: places[0] })).same, true, 'the first one has not changed');
  await installer.remove(places[1]);
  assert.equal(await installer.stateOf(places[0]), 'running');
  assert.equal(await installer.stateOf(places[1]), 'silent');
  world.slow = 12; // a new address: most requests fail at first
  assert.equal(await installer.stateOf(places[0]), 'running', 'a few failures don\'t mean that a bot is down');
  assert.equal(await world.write(1, 'still there?'), 'owner');

  // One bot can't be updated with the code of another.
  const stranger = bot();
  stranger.description = { ...stranger.description, id: 'other-bot' };
  await assert.rejects(installer.update(stranger, { place: places[0] }), code('not-installed'));
});

test('a program without a database isn\'t listed as a bot', async () => {
  // BotShelf itself is such a program. In a test, it can live in the same account.
  const world = fakeWorld();
  world.programs.set('otb-botshelf', { name: 'otb-botshelf', subdomain: {}, running: null, versions: [] });
  assert.deepEqual(await installerFor(world).list(), []);
});

test('things in the account that aren\'t ours are never touched', async () => {
  const world = fakeWorld();
  world.programs.set('my-shop', { name: 'my-shop', subdomain: {}, running: null, versions: [] });
  world.databases.set('my-shop', { name: 'my-shop', uuid: 'x' });
  const installer = installerFor(world);
  await installer.install(bot(), { botToken: BOT_TOKEN });
  assert.equal((await installer.list()).length, 1);
  await installer.remove('test-bot');
  assert.deepEqual([[...world.programs.keys()], [...world.databases.keys()]], [['my-shop'], ['my-shop']]);
});

test('versions are compared number by number', () => {
  assert.deepEqual([isOlder('1.9.0', '1.10.0'), isOlder('2.0.0', '1.9.9'), isOlder('1.0.0', '1.0.0')], [true, false, false]);
});

test('packaging adds a forwarding file to every folder and leaves the bot\'s files alone', async () => {
  const modules = packageBot(bot(), shared.modules);
  assert.equal(modules['tgcloud/handlers/sdk'], 'export * from \'../../otb/adapter/sdk.js\';\n');
  assert.equal(modules['tgcloud/lib/deep/sdk'], 'export * from \'../../../otb/adapter/sdk.js\';\n');
  for (const [name, text] of Object.entries(bot().files)) assert.equal(modules[name], text);
  // The order in which files are found must not matter.
  const reversed = Object.fromEntries(Object.entries(shared.modules).reverse());
  assert.equal(await sharedVersion(reversed), await sharedVersion(shared.modules));
});

test('the installer uses nothing that only Node has', () => {
  for (const file of ['installer.js', 'cloudflare.js', 'telegram.js', 'package.js', 'errors.js', 'cleanup-program.js']) {
    const text = readFileSync(new URL(`../installer/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /from '(node:|[a-z])|\bBuffer\b|\bprocess\.|\brequire\(|console\./, file);
  }
});

test('the token file is private, is never overwritten, and its values are blacked out', () => {
  const folder = mkdtempSync(join(tmpdir(), 'otb-'));
  try {
    const file = join(folder, 'new', 'tokens.env');
    assert.equal(createTokenFile(file), true);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.throws(() => readTokenFile(file).get(TELEGRAM), /is missing or empty/);
    writeFileSync(file, `${CLOUDFLARE} = "abc-def"\n${TELEGRAM}=1:xyz\n`);
    assert.equal(createTokenFile(file), false);
    const tokens = readTokenFile(file);
    assert.deepEqual([tokens.get(CLOUDFLARE), tokens.get(TELEGRAM)], ['abc-def', '1:xyz']);
    assert.deepEqual(tokens.names(), [CLOUDFLARE, TELEGRAM]);
    assert.equal(tokens.redact('a 1:xyz b abc-def'), `a [${TELEGRAM}] b [${CLOUDFLARE}]`);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test('with several token files, the person has to choose', () => {
  const folder = mkdtempSync(join(tmpdir(), 'otb-'));
  try {
    const usual = join(folder, 'secrets.env');
    assert.equal(onlyTokenFile(join(folder, 'missing', 'secrets.env')), join(folder, 'missing', 'secrets.env'));
    createTokenFile(usual);
    assert.equal(onlyTokenFile(usual), usual);
    createTokenFile(join(folder, 'second.env'));
    assert.throws(() => onlyTokenFile(usual), /second\.env\n.*secrets\.env/);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test('typed answers get the type of their question', () => {
  assert.equal(toAnswer({ type: 'number' }, '2.5'), 2.5);
  assert.ok(Number.isNaN(toAnswer({ type: 'number' }, ' '))); // would otherwise count as 0
  assert.deepEqual([toAnswer({ type: 'yes_no' }, 'Yes'), toAnswer({ type: 'yes_no' }, 'maybe')], [true, undefined]);
  assert.equal(toAnswer({ type: 'text' }, '5'), '5');
});

// --- The look of a new bot -------------------------------------------------------------------------------------------------------------------

/** A look as the page makes it, with an invented picture. `about` differs between the tests. */
const lookWith = (about = 'Says hello.') => ({
  picture: new Blob(['a picture'], { type: 'image/jpeg' }),
  texts: [
    { language: '', description: `${about} Created with @shelf_bot`, short: 'By @shelf_bot' },
    { language: 'it', description: `${about} Creato con @shelf_bot`, short: 'Da @shelf_bot' },
  ],
  mark: '@shelf_bot',
});

test('install: a new bot gets its picture and its texts, and without a look it stays as it is', async () => {
  const world = fakeWorld();
  await installerFor(world).install(bot(), { botToken: BOT_TOKEN });
  assert.deepEqual(world.look, { pictures: [], setMyDescription: {}, setMyShortDescription: {} });

  await installerFor(world).install(bot(), { botToken: BOT_TOKEN, look: lookWith() });
  assert.deepEqual(world.look.setMyDescription, { '': 'Says hello. Created with @shelf_bot', it: 'Says hello. Creato con @shelf_bot' });
  assert.deepEqual(world.look.setMyShortDescription, { '': 'By @shelf_bot', it: 'Da @shelf_bot' });
  const [{ type, file }] = world.look.pictures;
  assert.equal(type, 'static');
  assert.equal(await file.text(), 'a picture');
});

test('install: a repetition sets nothing twice, and our own old text is replaced', async () => {
  const world = fakeWorld();
  const changes = () => world.calls.filter((call) => /setMy(Short|Desc|Profile)/.test(call)).length;
  await installerFor(world).install(bot(), { botToken: BOT_TOKEN, look: lookWith() });
  assert.equal(changes(), 5);
  await installerFor(world).install(bot(), { botToken: BOT_TOKEN, look: lookWith() });
  assert.equal(changes(), 5, 'Telegram allows only few changes in a short time');
  await installerFor(world).install(bot(), { botToken: BOT_TOKEN, look: lookWith('Counts sheep.') });
  assert.match(world.look.setMyDescription[''], /^Counts sheep/, 'the same Telegram bot has become another bot of the shelf');
});

test('install: what the owner has chosen in BotFather stays', async () => {
  const world = fakeWorld();
  world.look = { pictures: ['the owner\'s'], setMyDescription: { '': 'My own words' }, setMyShortDescription: {} };
  await installerFor(world).install(bot(), { botToken: BOT_TOKEN, look: lookWith() });
  assert.deepEqual(world.look.pictures, ['the owner\'s']);
  assert.deepEqual(world.look.setMyDescription, { '': 'My own words' });
  assert.equal(world.look.setMyShortDescription[''], 'By @shelf_bot', 'this one was empty');
});

test('install: trouble with the look never stops it', async () => {
  const world = fakeWorld();
  /** Telegram refuses everything about the look, as it does after too many changes. */
  const send = (url, options) => (/Description|Photo/.test(url)
    ? Response.json({ ok: false, error_code: 429, description: 'Too Many Requests: retry after 80000' }) : world.send(url, options));
  const { link } = await installerFor(world, { send }).install(bot(), { botToken: BOT_TOKEN, look: lookWith() });
  assert.equal(await world.open(1, link), 'claimed');
});
