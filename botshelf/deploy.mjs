/**
 * Puts the test version of BotShelf on the test Cloudflare account, and takes it away again.
 *
 * Usage:
 *   node botshelf/deploy.mjs           install it, or replace it by the code on this computer
 *   node botshelf/deploy.mjs remove    delete it from Cloudflare and disconnect the bot
 *
 * It needs three lines in the token file ~/.config/opentgbots/secrets.env:
 *   TELEGRAM_BOT_TOKEN        the test bot. While BotShelf uses it, no other program can: a Telegram bot delivers its
 *                             messages to one address only
 *   CLOUDFLARE_ACCOUNT_TOKEN  the test account, as for the other experiments
 *   CLOUDFLARE_OAUTH_TOKEN    the same account, only with the permission "OAuth Client Write". Needed only for the first
 *                             install and for removing. An update finds the registration in the running version
 *
 * References:
 *   https://core.telegram.org/bots/api#setmysettings
 *   https://core.telegram.org/bots/api#setmyname
 *   https://core.telegram.org/bots/api#setmycommands
 *   https://developers.cloudflare.com/fundamentals/oauth/create-an-oauth-client/
 */

import { randomBytes } from 'node:crypto';
import { waitUntilSteady } from '../command/steady.mjs';
import { CLOUDFLARE, TELEGRAM, USUAL_FILE, readTokenFile } from '../command/tokens.mjs';
import { createCloudflare } from '../installer/cloudflare.js';
import { START, packBotShelf } from './package.mjs';
import { UPDATES } from './server.js';

/** The program's name on Cloudflare, and the name that people see on the "Authorize" page during the test. */
const NAME = 'otb-botshelf';
/** What people read in Telegram: the bot's name, the text in the empty chat, and the text in its profile. */
const TEXTS = [
  ['Name', 'name', 'Open-Source Bots'],
  ['Description', 'description', 'Pick an open-source bot and get your own private copy of it. No coding needed.\n\nPress "Start" to open your Bot Shelf.'],
  ['ShortDescription', 'short_description', 'Your own private copies of open-source bots. No coding needed.'],
];
/** The same two permissions as in experiment 8: programs and databases. */
const SCOPES = ['workers-scripts.write', 'd1.write'];

const { get, redact } = readTokenFile(USUAL_FILE);
const cloudflare = createCloudflare(get(CLOUDFLARE), fetch);
const say = (text) => console.log(redact(text));

/** Call Telegram as BotShelf. */
async function telegram(method, parameters = {}) {
  const response = await fetch(`https://api.telegram.org/bot${get(TELEGRAM)}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(parameters),
  });
  const { ok, result, description } = await response.json();
  if (!ok) throw new Error(`Telegram refused ${method}: ${description}`);
  return result;
}

/** Call the part of Cloudflare that knows the apps with an "Authorize" page. */
async function oauthApps(method, path = '', body = undefined) {
  const ask = async (address, options) => {
    const response = await fetch(`https://api.cloudflare.com/client/v4${address}`, {
      ...options, headers: { Authorization: `Bearer ${get('CLOUDFLARE_OAUTH_TOKEN')}`, 'Content-Type': 'application/json' },
    });
    const answer = await response.json();
    if (!answer.success) throw new Error(`Cloudflare refused: ${answer.errors.map((error) => error.message).join('; ')}`);
    return answer.result;
  };
  const [{ id }] = await ask('/accounts');
  return ask(`/accounts/${id}/oauth_clients${path}`, { method, body: body && JSON.stringify(body) });
}

const ourApps = async () => (await oauthApps('GET')).filter((app) => app.client_name === NAME);

/** Register BotShelf at Cloudflare, or find the registration from last time. Returns its public number. */
async function registerApp(origin) {
  // The running version knows the number. So an update needs no extra token, and that one can be deleted after the install.
  const known = (await cloudflare.runningVersion(NAME))?.bindings?.find((binding) => binding.name === 'OAUTH_CLIENT_ID')?.text;
  if (known) return known;
  const back = `${origin}/back`;
  const existing = (await ourApps()).find((app) => app.redirect_uris.includes(back));
  if (existing) return existing.client_id;
  const made = await oauthApps('POST', '', {
    client_name: NAME,
    redirect_uris: [back],
    response_types: ['code'],
    grant_types: ['authorization_code', 'refresh_token'],
    scopes: SCOPES,
    token_endpoint_auth_method: 'none', // an app without a password: a page can't keep one secret
    allowed_cors_origins: [origin], // our page may call Cloudflare's sign-in directly
  });
  return made.client_id;
}

async function install() {
  const { username } = await telegram('getMe');
  await cloudflare.ensurePublicName();
  const { subdomain: { url: origin } } = await cloudflare.ensureProgram(NAME);
  // Never take over a bot that already does something else.
  const { url: before } = await telegram('getWebhookInfo');
  if (before && before !== `${origin}/telegram`) throw new Error('This Telegram bot already works for another program.');

  const clientId = await registerApp(origin);
  say('ok  registered at Cloudflare for the "Authorize" page');

  const webhookSecret = randomBytes(32).toString('hex');
  const version = randomBytes(8).toString('hex');
  await cloudflare.uploadVersion(NAME, {
    start: START,
    modules: packBotShelf().modules,
    bindings: [
      { type: 'secret_text', name: 'BOT_TOKEN', text: get(TELEGRAM) },
      { type: 'secret_text', name: 'WEBHOOK_SECRET', text: webhookSecret },
      { type: 'plain_text', name: 'BOT_USERNAME', text: username },
      { type: 'plain_text', name: 'OAUTH_CLIENT_ID', text: clientId },
      { type: 'plain_text', name: 'VERSION', text: version },
      { type: 'durable_object_namespace', name: 'MAILBOX', class_name: 'Mailbox' }, // see mailbox.js
    ],
    memory: ['Mailbox'],
    tag: 'botshelf test',
    // In the test, BotShelf and the bots it installs share one account. Without this, Cloudflare doesn't let one of them
    // call the public address of the other.
    flags: ['global_fetch_strictly_public'],
  });
  // The page consists of many files, and a single missing or old one breaks it. For some seconds, a part of Cloudflare's
  // data centres still answers with the version before. So all of them must name the version that we have just uploaded.
  if (!await waitUntilSteady(async () => await (await fetch(`${origin}/version`)).text() === version)) {
    throw new Error('The page doesn\'t answer reliably yet. Run this again in a few minutes.');
  }
  say('ok  the page is online');

  await telegram('setWebhook', { url: `${origin}/telegram`, secret_token: webhookSecret, allowed_updates: UPDATES });
  await telegram('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Open', web_app: { url: `${origin}/` } } });
  // Telegram allows only few changes of these texts per day, so we change only what is different.
  for (const [method, field, text] of TEXTS) {
    if ((await telegram(`getMy${method}`))[field] !== text) await telegram(`setMy${method}`, { [field]: text });
  }
  // The menu that appears when somebody types "/" in the chat.
  await telegram('setMyCommands', { commands: [
    { command: 'start', description: 'Open your Bot Shelf' },
    { command: 'privacy', description: 'What happens to your data' },
  ] });
  say('ok  Telegram knows where to find it, and what it is called');

  // Creating bots for people has to be switched on. Telegram documents a call for that; BotFather is the other way.
  if (!(await telegram('getMe')).can_manage_bots) await telegram('setMySettings', { can_manage_bots: true }).catch((error) => say(error.message));
  const { can_manage_bots: may } = await telegram('getMe');
  say(may ? 'ok  it may create bots for people'
    : 'TO DO  Open BotFather\'s Mini App, choose this bot, and switch on "Bot Management Mode".');
  say('\nNow write /start to the bot in Telegram.');
}

async function remove() {
  await telegram('deleteWebhook');
  await telegram('setChatMenuButton', { menu_button: { type: 'default' } });
  await cloudflare.removeProgram(NAME);
  for (const app of await ourApps()) await oauthApps('DELETE', `/${app.client_id}`);
  say('ok  BotShelf is removed. Bots that it installed are still there.');
}

const action = { undefined: install, remove }[process.argv[2]];
if (!action) throw new Error('Write nothing or "remove" after the command.');
await action().catch((error) => { say(error.message); process.exitCode = 1; });
