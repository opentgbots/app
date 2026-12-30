/**
 * Puts BotShelf, the "master bot", on a Cloudflare account, and takes it away again. docs/MASTER-BOT.md explains it step by step.
 *
 * Usage:
 *   node botshelf/deploy.mjs           install it, or replace it by the code on this computer
 *   node botshelf/deploy.mjs remove    delete it from Cloudflare and disconnect the bot
 *
 * It needs three lines in the token file ~/.config/opentgbots/secrets.env:
 *   MASTER_BOT_TOKEN          the bot that people open. While BotShelf uses it, no other program can: a Telegram bot delivers its
 *                             messages to one address only
 *   CLOUDFLARE_ACCOUNT_TOKEN  the account that BotShelf runs in
 *   CLOUDFLARE_OAUTH_TOKEN    the same account, only with the permission "OAuth Client Write". Needed only for the first
 *                             install and for removing. An update finds the registration in the running version
 *
 * If another bot in the token file is still connected to BotShelf, because BotShelf used it before, an install disconnects it. See
 * `releaseOldBots`.
 *
 * References:
 *   https://core.telegram.org/bots/api#setmysettings
 *   https://core.telegram.org/bots/api#setmyname
 *   https://core.telegram.org/bots/api#setmyprofilephoto
 *   https://core.telegram.org/bots/api#setmycommands
 *   https://developers.cloudflare.com/fundamentals/oauth/create-an-oauth-client/
 */

import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { waitUntilSteady } from '../command/steady.mjs';
import { CLOUDFLARE, MASTER, USUAL_FILE, readTokenFile } from '../command/tokens.mjs';
import { createCloudflare } from '../installer/cloudflare.js';
import { START, packBotShelf } from './package.mjs';
import { UPDATES } from './server.js';

/** The program's name on Cloudflare, and the name that people see on the "Authorize" page during the test. */
const NAME = 'otb-botshelf';
/** Where the code of this master bot is. The AGPL asks for such a link: whoever uses the bot must be able to get its code. */
const SOURCE = 'https://github.com/opentgbots/app';
/**
 * What people read in Telegram: the bot's name, the text in the empty chat (up to 512 letters), and the text in its profile (up to 120).
 * The last part of each line is the language. An empty one is for everybody whose language isn't here. The name is the same everywhere.
 */
const TEXTS = [
  ['Name', 'name', 'Open-Source Bots', ''],
  ['Description', 'description', `Pick an open-source bot and get your own private copy of it. No coding needed.\n\nPress "Start" to open your Bot Shelf.\n\nThe code: ${SOURCE}`, ''],
  ['Description', 'description', `Scegli un bot open source e ricevine una copia privata, tutta tua. Non serve saper programmare.\n\nPremi "Avvia" per aprire il tuo Bot Shelf.\n\nIl codice: ${SOURCE}`, 'it'],
  ['ShortDescription', 'short_description', `Your own private copies of open-source bots. No coding needed.\nCode: ${SOURCE}`, ''],
  ['ShortDescription', 'short_description', `Le tue copie private di bot open source. Senza programmare.\nCodice: ${SOURCE}`, 'it'],
];
/** The menu that appears when somebody types "/" in the chat, by language as above. */
const COMMANDS = {
  '': { start: 'Open your Bot Shelf', privacy: 'What happens to your data' },
  it: { start: 'Apri il tuo Bot Shelf', privacy: 'Che cosa succede ai tuoi dati' },
};
/** Telegram's way to name a language in a call. Without it, a call is about everybody whose language has no text of its own. */
const inLanguage = (language) => (language ? { language_code: language } : {});
/** The bot's picture. picture.svg says how to change it. */
const PICTURE = readFileSync(new URL('./picture.jpg', import.meta.url));
/** The same two permissions as in experiment 8: programs and databases. */
const SCOPES = ['workers-scripts.write', 'd1.write'];

const { get, names, redact } = readTokenFile(USUAL_FILE);
const cloudflare = createCloudflare(get(CLOUDFLARE), fetch);
const say = (text) => console.log(redact(text));

/**
 * Call Telegram, normally as BotShelf.
 * @param {string} [line] the line of the token file that holds the bot's token
 */
async function telegram(method, parameters = {}, line = MASTER) {
  const response = await fetch(`https://api.telegram.org/bot${get(line)}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(parameters),
  });
  const { ok, result, description } = await response.json();
  if (!ok) throw new Error(`Telegram refused ${method}: ${description}`);
  return result;
}

/**
 * Set the bot's picture, if it isn't the present one.
 *
 * Telegram can't tell us whether it has this picture already, because it packs every picture anew. So the running version of our program
 * holds the fingerprint of the picture that was set last, together with the name of the bot.
 *
 * @param {string} username
 * @returns {Promise<string>} the fingerprint of the picture that the bot has now, or an empty text if it could not be set
 */
async function setPicture(username) {
  const fingerprint = createHash('sha256').update(PICTURE).digest('hex');
  const known = Object.fromEntries(((await cloudflare.runningVersion(NAME))?.bindings ?? []).map(({ name, text }) => [name, text]));
  if (known.PICTURE === fingerprint && known.BOT_USERNAME === username) return fingerprint;
  // A picture can only be sent as a form with a file. The first field says that the picture is in the field called "file".
  const form = new FormData();
  form.set('photo', JSON.stringify({ type: 'static', photo: 'attach://file' }));
  form.set('file', new Blob([PICTURE], { type: 'image/jpeg' }), 'picture.jpg');
  try {
    const { ok, description } = await (await fetch(`https://api.telegram.org/bot${get(MASTER)}/setMyProfilePhoto`, { method: 'POST', body: form })).json();
    if (!ok) throw new Error(description);
    say('ok  the bot has its picture');
    return fingerprint;
  } catch (error) {
    // The bot works without a picture too, so this doesn't stop the install. The next run tries again.
    say(`The picture could not be set. ${error.message}`);
    return '';
  }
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

/**
 * Disconnect the bot that BotShelf used before, if its token is still in the token file, in whichever line.
 *
 * Telegram doesn't do that by itself. The old bot would go on sending us messages, which we refuse, because each install makes a new
 * secret. And its button would still open our page, which then refuses everybody: it only accepts visitors of the new bot.
 *
 * The old bot itself stays in Telegram. Bots that people created through it keep running, because each of them has a token and a program
 * of its own.
 */
async function releaseOldBots(origin) {
  // All lines with a bot's token end like this. The tokens for Cloudflare don't.
  for (const line of names().filter((name) => name.endsWith('BOT_TOKEN') && get(name) !== get(MASTER))) {
    try {
      const { url } = await telegram('getWebhookInfo', {}, line);
      if (url !== `${origin}/telegram`) continue; // it is free already, or works for another program
      await telegram('setChatMenuButton', { menu_button: { type: 'default' } }, line);
      for (const language of Object.keys(COMMANDS)) await telegram('deleteMyCommands', inLanguage(language), line);
      // This comes last. If something above fails, the next install still finds the bot connected, and tries again.
      await telegram('deleteWebhook', {}, line);
      say(`ok  the bot in the line ${line} no longer belongs to the Bot Shelf`);
    } catch (error) {
      // BotShelf already works at this point. So trouble with an old bot, for example a revoked token, is only a note.
      say(`The bot in the line ${line} could not be disconnected. ${error.message}`);
    }
  }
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

  const picture = await setPicture(username); // before the upload, because the new version remembers the result
  const webhookSecret = randomBytes(32).toString('hex');
  const version = randomBytes(8).toString('hex');
  await cloudflare.uploadVersion(NAME, {
    start: START,
    modules: packBotShelf().modules,
    bindings: [
      { type: 'secret_text', name: 'BOT_TOKEN', text: get(MASTER) },
      { type: 'secret_text', name: 'WEBHOOK_SECRET', text: webhookSecret },
      { type: 'plain_text', name: 'BOT_USERNAME', text: username },
      { type: 'plain_text', name: 'OAUTH_CLIENT_ID', text: clientId },
      { type: 'plain_text', name: 'VERSION', text: version },
      { type: 'plain_text', name: 'PICTURE', text: picture }, // only for the next run of this script, see `setPicture`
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
  for (const [method, field, text, language] of TEXTS) {
    if ((await telegram(`getMy${method}`, inLanguage(language)))[field] !== text) await telegram(`setMy${method}`, { [field]: text, ...inLanguage(language) });
  }
  for (const [language, descriptions] of Object.entries(COMMANDS)) {
    const commands = Object.entries(descriptions).map(([command, description]) => ({ command, description }));
    await telegram('setMyCommands', { commands, ...inLanguage(language) });
  }
  say('ok  Telegram knows where to find it, and what it is called');

  // Creating bots for people has to be switched on. Telegram documents a call for that; BotFather is the other way.
  if (!(await telegram('getMe')).can_manage_bots) await telegram('setMySettings', { can_manage_bots: true }).catch((error) => say(error.message));
  const { can_manage_bots: may } = await telegram('getMe');
  say(may ? 'ok  it may create bots for people'
    : 'TO DO  Open BotFather\'s Mini App, choose this bot, and switch on "Bot Management Mode".');
  await releaseOldBots(origin);
  say(`\nNow write /start to @${username} in Telegram.`);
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
