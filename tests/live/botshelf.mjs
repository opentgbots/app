/**
 * Checks the BotShelf that runs on the test account, from the outside. Run it after `node botshelf/deploy.mjs`:
 *
 *   node tests/live/botshelf.mjs
 *
 * It installs a small bot through the real server and removes it again, which takes about a minute. It leaves nothing
 * behind, and it prints no address and no token. What it can't check are Telegram's own windows, such as
 * the one that creates a bot. Those need a real person with a phone.
 */

import { createHmac } from 'node:crypto';
import { packBotShelf } from '../../botshelf/package.mjs';
import { createSend } from '../../botshelf/page/send.js';
import { readShared } from '../../command/files.mjs';
import { CLOUDFLARE, MASTER, USUAL_FILE, readTokenFile, testBotLine } from '../../command/tokens.mjs';
import { createCloudflare } from '../../installer/cloudflare.js';
import { createInstaller, placeFor } from '../../installer/installer.js';

const { get, names, redact } = readTokenFile(USUAL_FILE);

/** Only `goodToken` below needs a test bot. */
const TEST_BOT = testBotLine(names());

/** Ask Telegram something as the master bot, the one that people open. */
const telegram = async (method) => (await (await fetch(`https://api.telegram.org/bot${get(MASTER)}/${method}`)).json()).result;

let failed = false;
/** Print one result, and remember whether anything went wrong. */
function check(what, good, detail = '') {
  if (!good) failed = true;
  console.log(redact(`${good ? 'ok    ' : 'FAILED'}  ${what}${good ? '' : `  ${detail}`}`));
}

/**
 * Make the proof that Telegram gives to our page, for an invented person. This works only because we have the bot's
 * token. The recipe is explained in botshelf/proof.js.
 */
function proofFor(id) {
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id, first_name: 'Test' }) };
  const text = Object.entries(fields).map(([name, value]) => `${name}=${value}`).sort().join('\n');
  const key = createHmac('sha256', 'WebAppData').update(get(MASTER)).digest();
  return new URLSearchParams({ ...fields, hash: createHmac('sha256', key).update(text).digest('hex') }).toString();
}

const hook = await telegram('getWebhookInfo');
if (!hook.url.endsWith('/telegram')) throw new Error('The master bot isn\'t connected to BotShelf. Run: node botshelf/deploy.mjs');
const { origin } = new URL(hook.url);

/** Ask our own server something as the invented person 1. */
const ask = (path, options = {}) => fetch(origin + path, { ...options, headers: { 'X-Telegram-Init-Data': proofFor(1), ...options.headers } });

/** What a browser sends whose person prefers Italian. */
const ITALIAN = { headers: { 'Accept-Language': 'it' } };

// The groups don't depend on each other, so they run at the same time.
await Promise.all([
  async function files() {
    const wrong = [];
    await Promise.all(Object.entries(packBotShelf().files).map(async ([path, { text }]) => {
      if (await (await fetch(origin + path)).text() !== text) wrong.push(path);
    }));
    check('every file of the page is online, exactly as on this computer', !wrong.length, wrong.join(', '));
  },

  async function bot() {
    const [me, menu] = await Promise.all([telegram('getMe'), telegram('getChatMenuButton')]);
    check('it may create bots, and Telegram sends it messages and nothing else', me.can_manage_bots && String(hook.allowed_updates) === 'message');
    check('the button "Open" leads to the page', menu.web_app?.url === `${origin}/`);
    check('Telegram had no trouble reaching it', !hook.last_error_message, hook.last_error_message);
  },

  async function strangers() {
    const [message, page, elsewhere] = await Promise.all([
      fetch(`${origin}/telegram`, { method: 'POST', body: '{}' }),
      fetch(`${origin}/api/sign-in`, { method: 'POST', body: '{}' }),
      ask('/api/bot?at=https://example.com/'),
    ]);
    check('a message that isn\'t from Telegram is refused', message.status === 403, message.status);
    check('a visitor without Telegram\'s proof is refused', page.status === 400, page.status);
    check('it doesn\'t pass calls on to other websites', elsewhere.status === 400, elsewhere.status);
  },

  async function relay() {
    const response = await ask('/api/cloudflare/accounts', { headers: { Authorization: `Bearer ${get(CLOUDFLARE)}` } });
    const { success, result } = await response.json();
    check('it passes calls on to Cloudflare', success && result.length === 1, response.status);
  },

  /** The whole life of a bot, in the way the page does it: every call to Cloudflare goes through the real server. */
  async function life() {
    let webhook = '';
    // Telegram is played by us, with an invented bot, so no real bot is involved.
    const telegramForPage = (address, { body }) => {
      const method = address.split('/').at(-1);
      if (method === 'setWebhook') webhook = body.get('url');
      return Response.json({ ok: true, result: { getMe: { id: 1, username: 'invented_bot' }, getWebhookInfo: { url: webhook }, setWebhook: true }[method] });
    };
    const { forInstaller } = createSend(proofFor(1), async (address, options) => (address.startsWith('/')
      ? fetch(origin + address, options) : telegramForPage(address, options)));
    const installer = createInstaller({ cloudflareToken: get(CLOUDFLARE), shared: readShared(), send: forInstaller });
    const botToken = '1:invented';
    const place = placeFor('live-page-test', botToken);
    const bot = {
      description: { contract: 1, id: 'live-page-test', name: 'Live test', description: 'Only for a test.', version: '1.0.0', access: ['owner'],
        setup: [], websites: [], stores: [], schedules: {}, reads_all_messages: false },
      files: { 'tgcloud/handlers/message.js': 'export default () => {};' },
    };
    // The page tries a pasted key out in the same way.
    const tried = await createCloudflare(get(CLOUDFLARE), forInstaller).tryToken().then(() => true, () => false);
    const wrong = await createCloudflare('cfat_invented', forInstaller).tryToken().then(() => 'accepted', (error) => error.code);
    check('through the server: a good key is accepted, and a wrong one refused', tried && wrong === 'cloudflare-token', wrong);
    const mine = async () => (await installer.list()).find((one) => one.place === place);
    try {
      const { link } = await installer.install(bot, { botToken, place });
      check('through the server: install', Boolean(link));
      const [found, state, { same }] = await Promise.all([mine(), installer.stateOf(place), installer.check(bot, { place })]);
      check('through the server: it is on the shelf', found?.version === '1.0.0');
      // The real Telegram doesn't know our invented token, exactly as after an owner has revoked theirs.
      check('through the server: it runs, and says that Telegram refuses its token', state === 'refused', state);
      check('through the server: it has the published code', same);
      check('through the server: update', (await installer.update(bot, { place })).to === '1.0.0');
    } finally {
      const began = Date.now();
      const removed = await installer.remove(place).catch((error) => ({ error: error.message }));
      // The invented token is unknown to the real Telegram. This answer proves that the cleanup program asked there.
      check(`through the server: remove, in ${Math.round((Date.now() - began) / 1000)} seconds`, removed.reason === 'Unauthorized' && !await mine(), JSON.stringify(removed));
    }
  },

  /**
   * Does a bot whose token works say so? The group above can only show a refused token, because its bot is invented.
   *
   * This one gets the real token of the test bot. The master bot's token stays out of it: a second copy would only be a risk. We play
   * Telegram for the installer, so nothing changes for the test bot, which may be busy with an experiment. For the same reason we never
   * call `installer.remove` here: the cleanup program would really disconnect it. We delete the program and the database directly.
   */
  async function goodToken() {
    const place = 'live-token-test';
    let webhook = '';
    const send = (address, options) => {
      if (!address.startsWith('https://api.telegram.org/')) return fetch(address, options);
      const method = address.split('/').at(-1);
      if (method === 'setWebhook') webhook = JSON.parse(options.body).url;
      return Response.json({ ok: true, result: { getMe: { id: 1, username: 'invented_bot' }, getWebhookInfo: { url: webhook }, setWebhook: true }[method] });
    };
    const installer = createInstaller({ cloudflareToken: get(CLOUDFLARE), shared: readShared(), send });
    const cloudflare = createCloudflare(get(CLOUDFLARE), send);
    const bot = {
      description: { contract: 1, id: 'live-token-test', name: 'Live test', description: 'Only for a test.', version: '1.0.0', access: ['owner'],
        setup: [], websites: [], stores: [], schedules: {}, reads_all_messages: false },
      files: { 'tgcloud/handlers/message.js': 'export default () => {};' },
    };
    try {
      await installer.install(bot, { botToken: get(TEST_BOT), place });
      const state = await installer.stateOf(place);
      check('a bot whose token works is "running"', state === 'running', state);
    } finally {
      await cloudflare.removeProgram(`otb-${place}`);
      await cloudflare.removeDatabase(`otb-${place}`);
    }
    check('the master bot is still connected to BotShelf', (await telegram('getWebhookInfo')).url === hook.url);
  },

  async function privacy() {
    const page = await (await fetch(`${origin}/privacy`)).text();
    check('everybody can read the privacy policy', page.includes('Privacy policy') && page.includes('On our side, for good: nothing'));
    const italian = await (await fetch(`${origin}/privacy`, ITALIAN)).text();
    check('people with an Italian browser read it in Italian', italian.includes('Informativa sulla privacy') && italian.includes('Da noi, per sempre: niente'));
    const texts = await Promise.all(['getMyDescription', 'getMyDescription?language_code=it', 'getMyShortDescription', 'getMyShortDescription?language_code=it'].map(telegram));
    check('its descriptions name the code, in both languages', texts.every((text) => (text.description ?? text.short_description).includes('https://github.com/opentgbots/app'))
      && texts[0].description !== texts[1].description);
    check('the chat has the commands /start and /privacy', (await telegram('getMyCommands')).map(({ command }) => command).join() === 'start,privacy');
  },

  async function signIn() {
    const post = async (path, question = {}) => (await ask(path, { method: 'POST', body: JSON.stringify(question) })).json();
    const { clientId, state } = await post('/api/sign-in');
    check('it hands out the start of a sign-in', clientId && state);

    // Play the browser that comes back from Cloudflare, and then the page that waits for it inside Telegram. The button in
    // the chat can't be sent, because person 1 is invented. The page must hear of the code all the same.
    const back = await (await fetch(`${origin}/back?${new URLSearchParams({ code: 'invented', state })}`)).text();
    check('the way back tells the person what to do', back.includes('goes on by itself'));
    const { letter } = await post('/api/letter', { kind: 'sign-in' });
    check('the open page hears of the code by itself', letter?.code === 'invented' && letter.state === state, JSON.stringify(letter));
    await post('/api/letter-done', { kind: 'sign-in' });
    check('after that, the code is forgotten', (await post('/api/letter', { kind: 'sign-in' })).letter === null);

    // An invented code. Cloudflare must refuse it, but in a way that our page is allowed to read. A browser hides the
    // answer from the page unless Cloudflare names the page's address in this header.
    const answer = await fetch('https://dash.cloudflare.com/oauth2/token', {
      method: 'POST',
      headers: { Origin: origin },
      body: new URLSearchParams({
        client_id: clientId, grant_type: 'authorization_code', code: 'invented', redirect_uri: `${origin}/back`, code_verifier: 'x'.repeat(43),
      }),
    });
    const { error } = await answer.json().catch(() => ({}));
    const allowed = answer.headers.get('Access-Control-Allow-Origin');
    check('Cloudflare knows the app and refuses an invented code', error === 'invalid_grant', `${answer.status} ${error}`);
    check('Cloudflare lets our page read its answer', allowed === origin, `the header says: ${allowed && allowed.replace(origin, 'our address')}`);
  },
].map((group) => group().catch((error) => check(`${group.name} ran to its end`, false, error.message))));

console.log(failed ? '\nSomething is wrong.' : '\nAll passed.');
process.exitCode = failed ? 1 : 0;
