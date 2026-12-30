/**
 * The installer: puts bots into a person's own Cloudflare account, updates them, checks their code and removes
 * them.
 *
 * Every step can be repeated. If the phone loses its connection halfway, the person simply starts the same thing
 * again, and it goes on with whatever is already there.
 *
 * BotShelf's page and the developer command both use this file. So it has nothing that only Node has, it prints
 * nothing, and it gets everything it needs from outside.
 */

import { ACCESS_TABLE, GROUPS_TABLE, SAVE_CODE } from '../shared/access/d1-store.js';
import { fingerprint, newOwnerCode, ownerLink } from '../shared/access/access.js';
import { KV_TABLE } from '../shared/adapter/kv.js';
import { UPDATES_TABLE } from '../shared/adapter/once.js';
import { ANSWER_FITS, UPDATE_TYPES, checkDescription, worksInGroups } from '../shared/contract/bot-json.js';
import { PREFIX, createCloudflare } from './cloudflare.js';
import { InstallerError } from './errors.js';
import { giveLook } from './look.js';
import { START, differences, labelOf, packageBot, sharedVersion } from './package.js';
import { createTelegram } from './telegram.js';

/** How long an owner link works, in seconds: one hour. The app can always make a new one. */
const LINK_SECONDS = 60 * 60;
/** How long we wait for a public address. The first one of a new account took 70 seconds in our test. */
const ADDRESS_MS = 180_000;
/**
 * How many good answers in a row a new address must give. A new address works in some of Cloudflare's data centres
 * earlier than in others, so for about 30 seconds good and bad answers can alternate.
 */
const NEW_ADDRESS_ANSWERS = 5;
/** How patiently we ask how a bot is: so many requests at once, and so many times. */
const ASK_AT_ONCE = 5;
const ASK_ROUNDS = 6;
/** After so many rounds in which Telegram refused the bot's token, and never accepted it, we believe it. */
const REFUSED_ROUNDS = 2;
/** How long we wait for the cleanup program. Its address already works, so this is short. */
const CLEANUP_MS = 60_000;

/** The note on a version whose code is the cleanup program and no longer the bot. */
const CLEANUP = 'cleanup';

/** All tables of the shared code. Creating them again changes nothing. */
const TABLES = ACCESS_TABLE + GROUPS_TABLE + KV_TABLE + UPDATES_TABLE;

/** Everything a program is connected to. An update takes all of it over, so it needs no bot token. */
const CONNECTIONS = ['DB', 'BOT_TOKEN', 'WEBHOOK_SECRET', 'BOT_ID', 'BOT_USERNAME'];

/**
 * The name on Cloudflare, for the program and for its database.
 *
 * A "place" is that name without our prefix. Usually it is the id of the bot, such as "hello-world". Whoever wants the
 * same bot twice needs two places, so BotShelf's page makes one for each Telegram bot, see `placeFor`.
 */
const nameOf = (place) => PREFIX + place;

/**
 * A place of its own for one Telegram bot. It is always the same for the same bot, so an interrupted install finds what is
 * already there. Every Telegram bot token begins with the bot's number, which isn't secret.
 *
 * @param {string} id the bot's id in bot.json, for example "hello-world"
 * @param {string} botToken for example "123456:ABC…"
 * @returns {string} for example "hello-world-123456"
 */
export const placeFor = (id, botToken) => `${id}-${botToken.split(':')[0].replace(/\D/g, '')}`;

/** A random text that nobody can guess: 64 characters from 0-9 and a-f. Telegram and web headers accept it. */
const randomSecret = () =>
  [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** Is version `a` older than version `b`? Compares number by number, so that 1.10.0 is newer than 1.9.0. */
export function isOlder(a, b) {
  const [left, right] = [a, b].map((version) => version.split('.').map(Number));
  const i = left.findIndex((number, index) => number !== right[index]); // the first number that differs
  return i !== -1 && left[i] < right[i];
}

/**
 * Read our note on a version: which bot it is, and which shared code it was installed with.
 * Returns null for the cleanup program, and for anything that we didn't upload.
 */
function readTag(version) {
  const parts = version?.annotations?.['workers/tag']?.split(' ') ?? [];
  return parts.length === 3 ? { id: parts[0], version: parts[1], shared: parts[2] } : null;
}

/**
 * The address at which a bot says whether Telegram still accepts its token, see shared/adapter/start.js.
 * @param {string} url the bot's public address
 */
const tokenAddress = (url) => new URL('/token', url).href;

/** Read a connection that isn't secret, such as the bot's username. */
const readConnection = (version, name) => version?.bindings?.find((binding) => binding.name === name)?.text;

/**
 * @typedef {{ description: object, files: Record<string, string> }} Bot
 *   bot.json as an object, and the bot's code: path -> text, for example { 'tgcloud/handlers/message.js': '…' }
 */

/**
 * @param {object} options
 * @param {string} options.cloudflareToken
 * @param {{ modules: Record<string, string>, cleanup: string }} options.shared the shared code (path -> text)
 *   and the text of cleanup-program.js. They are texts because a phone has no folders to read them from
 * @param {typeof fetch} [options.send] makes web requests; tests change it
 * @param {(ms: number) => Promise<void>} [options.pause] waits; tests change it
 * @param {number} [options.linkSeconds] how long owner links work; tests change it
 * @param {(step: string) => void} [options.onStep] is told which step is done, so that the app can show progress:
 *   'telegram-checked', 'database', 'program', 'uploaded', 'address', 'connected', 'disconnected', 'deleted'
 */
export function createInstaller({
  cloudflareToken, shared, send = fetch, linkSeconds = LINK_SECONDS, onStep = () => {},
  pause = (ms) => new Promise((done) => { setTimeout(done, ms); }),
}) {
  const cloudflare = createCloudflare(cloudflareToken, send, pause);

  // --- Small pieces that several functions need -------------------------------------------------

  /** Stop if a description breaks the contract, for example because the bot needs a newer app. */
  function mustFollowContract({ description, files }) {
    const problems = checkDescription(description);
    if (!files['tgcloud/handlers/message.js']) problems.push('tgcloud/handlers/message.js: this file is missing or empty');
    if (files['tgcloud/handlers/inline_query.js'] && !worksInGroups(description)) {
      problems.push('tgcloud/handlers/inline_query.js: only for bots that work in groups');
    }
    if (problems.length) throw new InstallerError('bad-bot', problems.join('\n'));
  }

  /** Stop if the account already runs a newer version. Its data may be in a form that the older one can't read. */
  function mustNotBeOlder(description, running) {
    const installed = readTag(running)?.version;
    if (installed && isOlder(description.version, installed)) {
      throw new InstallerError('older-version', `Version ${installed} is installed, which is newer than ${description.version}.`);
    }
  }

  /**
   * Ask a public address again and again until the answer is the expected one. A new address or version needs a
   * moment before it works everywhere.
   *
   * @param {string} url
   * @param {object} options what to send
   * @param {(status: number, body: string) => boolean} isReady
   * @param {number} limitMs give up after this long
   * @param {number} [inARow] so many expected answers must come directly after each other
   * @returns {Promise<{ ready: boolean, body: string }>}
   */
  async function askUntil(url, options, isReady, limitMs, inARow = 1) {
    let body = '';
    let good = 0;
    for (let waited = 0; waited < limitMs; waited += 1000) {
      try {
        // Cloudflare blocks some programs that don't say who they are, so we send a name.
        const response = await send(url, { ...options, headers: { ...options.headers, 'User-Agent': 'OpenTgBots/1.0' } });
        body = await response.text();
        good = isReady(response.status, body) ? good + 1 : 0;
        if (good === inARow) return { ready: true, body };
      } catch {
        // The address may not exist yet, or its certificate isn't ready. Both are normal at first.
        good = 0;
      }
      await pause(1000);
    }
    return { ready: false, body };
  }

  /** Upload a bot. Turns Cloudflare's complaints about the bot's code into a clearer error. */
  async function upload(bot, place, bindings) {
    try {
      await cloudflare.uploadVersion(nameOf(place), {
        start: START,
        modules: packageBot(bot, shared.modules),
        bindings,
        tag: `${labelOf(bot.description)} ${await sharedVersion(shared.modules)}`,
      });
    } catch (error) {
      // Cloudflare starts the code once before accepting it. 10021 means that this failed.
      if (!error.numbers?.includes(10021)) throw error;
      throw new InstallerError('bad-bot', `Cloudflare can't run this bot. ${error.message}`);
    }
    onStep('uploaded');
  }

  // --- The answers to setup questions -------------------------------------------------------------

  /** Which questions already have an answer in the bot's database? Returns their ids. */
  async function answeredIds(database) {
    if (!database) return [];
    // An interrupted install may have left a database without tables.
    await cloudflare.sql(database, TABLES);
    const { results } = await cloudflare.sql(database, 'SELECT key FROM otb_kv WHERE key LIKE \'setup:%\'');
    return results.map((row) => row.key.slice('setup:'.length));
  }

  /**
   * Which setup questions must the person still answer? For a new bot, that is all of them. For an update, it is
   * only the ones that the installed version didn't have.
   *
   * @param {object} description bot.json as an object
   * @param {string} [place] where the bot is, or will be, installed
   */
  async function openQuestions(description, place = description.id) {
    if (description.setup.length === 0) return [];
    const answered = await answeredIds(await cloudflare.findDatabase(nameOf(place)));
    return description.setup.filter((question) => !answered.includes(question.id));
  }

  /** Stop if an answer is missing, doesn't fit its question or belongs to no question. Changes nothing. */
  async function checkAnswers(description, place, answers) {
    for (const [id, answer] of Object.entries(answers)) {
      const question = description.setup.find((one) => one.id === id);
      if (!question) throw new InstallerError('answers', `This bot has no setup question "${id}".`);
      if (!ANSWER_FITS[question.type](answer, question)) {
        throw new InstallerError('answers', `This answer doesn't fit the question "${question.label}"`);
      }
    }
    // Defaults aren't filled in here. The person should see them first, so that is the caller's job.
    const missing = (await openQuestions(description, place)).filter((question) => !Object.hasOwn(answers, question.id));
    if (missing.length) {
      throw new InstallerError('answers', `Please answer first: ${missing.map((question) => question.label).join(' ')}`);
    }
  }

  /** Save the answers where the bot finds them: in its key-value storage, as JSON, without an expiry time. */
  async function saveAnswers(database, answers) {
    for (const [id, answer] of Object.entries(answers)) {
      await cloudflare.sql(database, `INSERT INTO otb_kv (key, value) VALUES (?1, ?2)
        ON CONFLICT (key) DO UPDATE SET value = excluded.value, expires_at = NULL`, [`setup:${id}`, JSON.stringify(answer)]);
    }
  }

  // --- The owner link ---------------------------------------------------------------------------------

  /** Make a new owner link. The one before stops working. Returns null if the bot already has an owner. */
  async function makeLink(database, username) {
    const code = newOwnerCode();
    const expires = Math.floor(Date.now() / 1000) + linkSeconds;
    // The database gets only the fingerprint. The code itself is in the link and nowhere else.
    const { meta } = await cloudflare.sql(database, SAVE_CODE, [await fingerprint(code), expires]);
    // SAVE_CODE changes nothing once somebody owns the bot.
    return meta.changes === 1 ? ownerLink(username, code) : null;
  }

  /**
   * Make a new owner link for an installed bot, for example because the first one has expired.
   * @returns {Promise<string | null>} null if the bot already has an owner
   */
  async function newLink(place) {
    const { database, running } = await mustBeInstalled(place);
    return makeLink(database, readConnection(running, 'BOT_USERNAME'));
  }

  // --- Install ------------------------------------------------------------------------------------------

  /**
   * Find an installed bot, or stop.
   * @param {string} place
   * @param {string} [id] also stop if another bot lives there
   */
  async function mustBeInstalled(place, id) {
    const name = nameOf(place);
    const program = await cloudflare.findProgram(name);
    const running = program && await cloudflare.runningVersion(name);
    const database = await cloudflare.findDatabase(name);
    // Without our note, the program is empty, or a removal was interrupted after the cleanup program started.
    if (!readTag(running) || !database || (id && readTag(running).id !== id)) {
      throw new InstallerError('not-installed', `"${id ?? place}" isn't installed in this Cloudflare account, or not completely.`);
    }
    return { program, running, database };
  }

  /**
   * Install a bot, or finish an install that was interrupted.
   *
   * The caller must keep the bot token until this has succeeded, and should forget it afterwards.
   *
   * @param {Bot} bot
   * @param {{ botToken: string, place?: string, answers?: object, takeOver?: boolean, look?: import('./look.js').Look }} options `place` is
   *   explained at `nameOf`. `answers` is question id -> answer. `takeOver` connects the Telegram bot even if it is already connected to another
   *   program, which then goes silent. `look` is the picture and the texts that a new bot gets in Telegram. Without it, they stay as they are
   * @returns {Promise<{ username: string, link: string | null }>} `link` is null if the bot already has an owner
   */
  async function install(bot, { botToken, place = bot.description.id, answers = {}, takeOver = false, look = null }) {
    mustFollowContract(bot);
    const { description } = bot;
    const name = nameOf(place);

    // First everything that can go wrong without changing anything.
    const telegram = createTelegram(botToken, send);
    const me = await telegram.getMe();
    const before = await telegram.getWebhookInfo();
    const existing = await cloudflare.findProgram(name);
    // An empty text means that the bot isn't connected yet. Our own address is fine as well, even if no program is
    // there any more: that happens when a removal couldn't reach Telegram.
    if (before.url && before.url !== await cloudflare.addressOf(name) && !takeOver) {
      throw new InstallerError('bot-in-use', `@${me.username} already works for another program. Create a new bot in `
        + 'BotFather, so that the other one keeps working.');
    }
    const running = existing && await cloudflare.runningVersion(name);
    const installedAs = readTag(running) && readConnection(running, 'BOT_ID');
    if (installedAs && installedAs !== String(me.id)) {
      // Replacing it would leave the first Telegram bot connected to a program that refuses its messages.
      throw new InstallerError('bot-in-use', `${description.name} is already installed with another Telegram bot, `
        + `@${readConnection(running, 'BOT_USERNAME')}. Remove it first, or use that bot's token.`);
    }
    mustNotBeOlder(description, running);
    await checkAnswers(description, place, answers);
    onStep('telegram-checked');

    const database = await cloudflare.ensureDatabase(name);
    await cloudflare.sql(database, TABLES);
    await saveAnswers(database, answers);
    onStep('database');

    await cloudflare.ensurePublicName();
    const { subdomain: { url } } = await cloudflare.ensureProgram(name);
    onStep('program');

    // Telegram will send this secret with every message, so the bot can tell Telegram from anyone else.
    const webhookSecret = randomSecret();
    await upload(bot, place, [
      { type: 'd1', name: 'DB', database_id: database.uuid },
      // "secret_text" is stored encrypted. Nobody can read it back, not even with the Cloudflare token.
      { type: 'secret_text', name: 'BOT_TOKEN', text: botToken },
      { type: 'secret_text', name: 'WEBHOOK_SECRET', text: webhookSecret },
      // Not secret. A new owner link needs the username, and by then nobody has the bot token any more.
      { type: 'plain_text', name: 'BOT_ID', text: String(me.id) },
      { type: 'plain_text', name: 'BOT_USERNAME', text: me.username },
    ]);

    // Telegram slows down on an address that fails, so it hears of the address only once it works. We send an
    // empty update, as Telegram would. The right answer proves that this version, with this secret, is live.
    const { ready } = await askUntil(url, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': webhookSecret },
      body: JSON.stringify({ update_id: 0 }),
    }, (status, body) => status === 200 && body === 'ignored', ADDRESS_MS, NEW_ADDRESS_ANSWERS);
    if (!ready) {
      throw new InstallerError('not-ready', 'The bot\'s address doesn\'t work yet. Wait a few minutes, then install again.');
    }
    onStep('address');

    if (worksInGroups(description)) {
      await telegram.setMySettings({
        can_join_groups: true,
        // The bot gets only what is meant for it: commands, buttons, answers to its messages, and who joins or leaves.
        can_read_all_group_messages: false,
        // "Inline" is Telegram's word for typing behind the bot's name, which then suggests something. Only some bots can do that.
        supports_inline_queries: 'tgcloud/handlers/inline_query.js' in bot.files,
      });
    }
    await telegram.setWebhook({
      url,
      secret_token: webhookSecret,
      // Every kind of update in the contract, even if this bot doesn't handle all of them. Only the bot token can
      // change this list, and an update of the bot, which may handle more, no longer has the token.
      allowed_updates: UPDATE_TYPES,
      // Forget messages from before this bot existed. If it was already here and connected, this install is only a
      // repetition, and the waiting messages are real ones: keep them.
      drop_pending_updates: !existing || before.url !== url,
    });
    // Ask Telegram instead of assuming: after this, the app forgets the bot token.
    if ((await telegram.getWebhookInfo()).url !== url) {
      throw new InstallerError('telegram', 'Telegram didn\'t save the bot\'s address. Please install again.');
    }
    // The bot works now. This comes last, because it only makes it prettier.
    if (look) await giveLook(telegram, me.id, look);
    onStep('connected');
    return { username: me.username, link: await makeLink(database, me.username) };
  }

  // --- Update ---------------------------------------------------------------------------------------------

  /**
   * Replace an installed bot by a newer version. The bot token, the owner and all data stay as they are.
   *
   * If Cloudflare refuses the new code, the old version goes on working.
   *
   * @param {Bot} bot
   * @param {{ place?: string, answers?: object }} [options] answers to the questions that are new, see openQuestions
   * @returns {Promise<{ from: string, to: string }>} the two versions
   */
  async function update(bot, { place = bot.description.id, answers = {} } = {}) {
    mustFollowContract(bot);
    const { description } = bot;
    const { program, running, database } = await mustBeInstalled(place, description.id);
    mustNotBeOlder(description, running);
    await checkAnswers(description, place, answers);

    // The new shared code may need tables that the old one didn't have.
    await cloudflare.sql(database, TABLES);
    await saveAnswers(database, answers);
    onStep('database');

    await upload(bot, place, CONNECTIONS.map((connection) => ({ type: 'inherit', name: connection })));
    // The version number alone wouldn't prove enough: often the bot stays the same, and only our shared code is newer. The older
    // shared code doesn't add the part about the token. Whether the token works makes no difference here: an update never needs it.
    const { ready } = await askUntil(tokenAddress(program.subdomain.url), {},
      (status, body) => body.startsWith(`OpenTgBots: ${labelOf(description)}, token `), ADDRESS_MS);
    if (!ready) throw new InstallerError('not-ready', 'The new version doesn\'t answer yet. Look again in a few minutes.');
    onStep('address');
    return { from: readTag(running).version, to: description.version };
  }

  // --- Check code -------------------------------------------------------------------------------------------

  /**
   * Compare the code that is running with the published code.
   *
   * @param {Bot} bot the published code
   * @param {{ place?: string }} [options]
   * @returns {Promise<{ same: boolean, version: string, otherShared: boolean, differences: object[] }>}
   *   `version` is the installed version. `otherShared` means that the bot was installed with another edition of
   *   OpenTgBots, so differences in the shared code (the files under otb/) are expected. Update the bot, then
   *   check again
   */
  async function check(bot, { place = bot.description.id } = {}) {
    mustFollowContract(bot);
    await mustBeInstalled(place, bot.description.id);
    const running = await cloudflare.runningVersion(nameOf(place), true);
    const found = differences(packageBot(bot, shared.modules), running.modules);
    // The right files are worth nothing if Cloudflare starts with another one.
    if (running.main_module !== START) found.push({ file: START, problem: 'changed' });
    const { version, shared: installedShared } = readTag(running);
    return {
      same: found.length === 0,
      version,
      // The note could be false, but then `same` is false as well. It only helps to explain a difference.
      otherShared: installedShared !== await sharedVersion(shared.modules),
      differences: found,
    };
  }

  // --- Remove -------------------------------------------------------------------------------------------------

  /**
   * Replace the bot by the cleanup program, and let that disconnect the bot from Telegram.
   * @returns {Promise<{ telegram: 'disconnected' | 'failed', reason?: string }>}
   */
  async function disconnect(name, url) {
    const cleanupCode = randomSecret();
    try {
      await cloudflare.uploadVersion(name, {
        start: 'cleanup.js',
        modules: { 'cleanup.js': shared.cleanup },
        bindings: [{ type: 'inherit', name: 'BOT_TOKEN' }, { type: 'secret_text', name: 'CLEANUP_CODE', text: cleanupCode }],
        tag: CLEANUP,
      });
    } catch (error) {
      // Without internet or with a wrong token, nothing else would work either, so the person should try again.
      // Any other refusal must not stop the removal.
      if (error.code !== 'cloudflare') throw error;
      return { telegram: 'failed', reason: error.message };
    }
    // For a moment, the old bot may still answer at this address. It refuses our call, so we ask again.
    const { ready, body } = await askUntil(url, { method: 'POST', headers: { 'X-Cleanup-Code': cleanupCode } },
      (status, text) => status === 200 && text.startsWith('{'), CLEANUP_MS);
    if (!ready) return { telegram: 'failed', reason: 'the cleanup program didn\'t answer' };
    const { disconnected, reason } = JSON.parse(body);
    return disconnected ? { telegram: 'disconnected' } : { telegram: 'failed', reason };
  }

  /**
   * Disconnect a bot from Telegram and delete its program and all its data. This can't be undone.
   *
   * It also works for a bot that is broken or only half installed, and it never needs the bot token.
   *
   * @returns {Promise<{ telegram: 'disconnected' | 'failed' | 'nothing', reason?: string }>} 'failed' means that
   *   everything was deleted, but Telegram still has the old address, for example because the token was revoked.
   *   'nothing' means that there was no program left to disconnect
   */
  async function remove(place) {
    const name = nameOf(place);
    const program = await cloudflare.findProgram(name);
    if (!program && !(await cloudflare.findDatabase(name))) {
      throw new InstallerError('not-installed', `"${place}" isn't installed in this Cloudflare account.`);
    }
    // A program without any version comes from an install that stopped early. Telegram never heard of it.
    const result = program && await cloudflare.runningVersion(name)
      ? await disconnect(name, program.subdomain.url) : { telegram: 'nothing' };
    onStep('disconnected');
    // The program goes first. If the removal stops in between, no bot is left running without its database.
    await cloudflare.removeProgram(name);
    await cloudflare.removeDatabase(name);
    onStep('deleted');
    return result;
  }

  // --- List ----------------------------------------------------------------------------------------------------

  /**
   * Find all our bots in this account, for example from a new phone.
   *
   * We look at the databases: an install makes the database first, and a removal deletes it last. So whatever has a
   * program but no database isn't a bot, for example BotShelf itself, which a test installs into the same account.
   *
   * @returns {Promise<{ place: string, id: string | null, version: string | null, username: string | null,
   *   leaving: boolean }[]>} `id`, `version` and `username` are null for something half installed or half removed.
   *   Installing or removing it again repairs that. `leaving` means that a removal has begun, so only removing makes sense
   */
  async function list() {
    const names = (await cloudflare.listDatabases()).sort();
    return Promise.all(names.map(async (name) => {
      const running = await cloudflare.runningVersion(name);
      const tag = readTag(running);
      return {
        place: name.slice(PREFIX.length),
        id: tag?.id ?? null,
        version: tag?.version ?? null,
        username: (tag && readConnection(running, 'BOT_USERNAME')) ?? null,
        leaving: running?.annotations?.['workers/tag'] === CLEANUP,
      };
    }));
  }

  /**
   * How is an installed bot? We ask the bot itself, at its public address.
   *
   * "running" comes at once. Everything else takes some seconds, because we ask again to be sure.
   *
   * @param {string} place
   * @returns {Promise<'running' | 'refused' | 'old' | 'silent'>}
   *   'refused': the program runs, but Telegram no longer accepts the bot's token, so the bot can't answer anybody. The token was
   *     revoked, or the bot was deleted in Telegram. Installing it again in the same place with its new token repairs it
   *   'old': it answers, but its shared code is too old to say anything about its token. An update solves that
   *   'silent': it doesn't answer, or it can't reach Telegram
   */
  async function stateOf(place) {
    /** Ask once. Every error counts as "silent". */
    const ask = async (url) => {
      try {
        const response = await send(url, { headers: { 'User-Agent': 'OpenTgBots/1.0' } });
        const body = await response.text();
        if (!body.startsWith('OpenTgBots: ')) return 'silent';
        const token = body.split(', token ')[1];
        return token ? { accepted: 'running', refused: 'refused' }[token] ?? 'silent' : 'old';
      } catch {
        return 'silent';
      }
    };
    const url = await cloudflare.addressOf(nameOf(place)).catch(() => null);
    if (!url) return 'silent';
    // For about half a minute after an install, many of Cloudflare's data centres don't know the new address yet, and after a change some
    // still run the version before. So a healthy bot can seem to be missing, old or without a good token. One good answer proves that it
    // runs, because Telegram never accepts a revoked token again. Only many bad answers mean that something is wrong.
    const seen = new Set();
    let refused = 0; // in so many rounds, Telegram refused the token
    for (let round = 1; ; round += 1) {
      const answers = await Promise.all(Array.from({ length: ASK_AT_ONCE }, () => ask(tokenAddress(url))));
      if (answers.includes('running')) return 'running';
      for (const answer of answers) seen.add(answer);
      if (answers.includes('refused')) refused += 1;
      if (refused === REFUSED_ROUNDS || round === ASK_ROUNDS) break;
      await pause(1000);
    }
    // The answer that tells us most wins.
    return ['refused', 'old', 'silent'].find((state) => seen.has(state));
  }

  return { install, update, check, remove, newLink, openQuestions, list, stateOf };
}
