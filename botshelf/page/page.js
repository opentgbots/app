/**
 * The page that opens inside Telegram. It guides one person through installing one bot, Hello World.
 *
 * All the work happens here, on the person's phone: the page runs the same installer as the command for computers.
 * This is a test version. It is plain on purpose, and it shows a bit more about what happens than people need.
 */

import { createInstaller } from '/installer/installer.js';
import { createAccess } from './access.js';
import { createSend } from './send.js';
import { createVault } from './vault.js';

const telegram = window.Telegram.WebApp;
const { ask, forInstaller } = createSend(telegram.initData);
const vault = createVault(telegram, window.sessionStorage);
const access = createAccess({ vault, ask, origin: window.location.origin });

/** Find a part of the page by its id. */
const part = (id) => document.getElementById(id);
const show = (id, visible) => { part(id).hidden = !visible; };
/** Tell the person what is going on. `textContent` never treats a text as code, wherever it comes from. */
const say = (text) => { part('status').textContent = text; };

/** What the installer reports, in words for people. */
const STEPS = {
  'telegram-checked': 'Your bot is ready to be filled…',
  database: 'A place for its data is ready…',
  program: 'A place for its program is ready…',
  uploaded: 'The bot is uploaded. Waiting until it wakes up. The first time, this can take two minutes…',
  address: 'It is awake…',
  connected: 'It is connected to Telegram.',
  disconnected: 'It is disconnected from Telegram…',
  deleted: 'Everything is deleted.',
};

let bot; // the bot from the shelf: its description and its code
let shared; // the code that every bot gets from us
let accessToken = null; // the access to Cloudflare. It lives only here, and is gone when the page closes
let botToken = null; // the same for the token of the new bot
let installed = false;
let link = null; // the one-time link that makes the person the owner

/** Make an installer with the current access. */
const installer = () => createInstaller({
  cloudflareToken: accessToken, shared, send: forInstaller, onStep: (step) => say(STEPS[step]),
});

/** Show the steps that come next, and hide the others. */
function refresh() {
  show('step-access', !accessToken);
  show('step-bot', accessToken && !installed && !botToken);
  show('step-install', accessToken && !installed && botToken);
  show('installed', accessToken && installed);
  show('forget', accessToken);
  part('install-text').textContent = `This puts ${bot.description.name} into your bot.`;
}

/**
 * Connect a button with some work. While it runs, no button can be pressed, and if it fails, the person sees why.
 * The messages of our own errors never contain a token.
 */
function onPress(id, work) {
  part(id).addEventListener('click', async () => {
    const buttons = document.querySelectorAll('button');
    for (const button of buttons) button.disabled = true;
    try {
      await work();
    } catch (error) {
      say(error.message);
      // This token doesn't work, or its bot is busy elsewhere. Forget it, so that the page offers step 2 again.
      if (['bot-token', 'bot-in-use'].includes(error.code)) botToken = null;
      if (error.code === 'cloudflare-token') {
        // The access lasts only an hour. Usually we can renew it, and the person just presses the button again.
        accessToken = await access.renew().catch(() => null);
        if (accessToken) say('Please press the button again.');
        else signIn = await access.link().catch(() => signIn);
      }
    } finally {
      for (const button of buttons) button.disabled = false;
      refresh();
    }
  });
}

// --- The buttons ---------------------------------------------------------------------------------------------

/** The link to Cloudflare's page is prepared early: phones open a new window only directly after a press. */
let signIn = null;
onPress('allow', async () => {
  // Pressing twice opens the same link again. A new one would make the first one worthless, and the person may already
  // be looking at it.
  telegram.openLink(signIn);
  say('Press "Authorize" on Cloudflare\'s page. Then come back, close this page and press "Continue" in the chat.');
});

onPress('create', async () => {
  if (!telegram.isVersionAtLeast('9.6')) {
    say('Your Telegram is too old for this. Update it, or use a token from BotFather.');
    return;
  }
  // Bot names are unique in all of Telegram, so we suggest one with a random end. The person can change it.
  const random = [...crypto.getRandomValues(new Uint8Array(3))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const { id } = await ask('new-bot', { name: bot.description.name, username: `hello_${random}_bot` });
  say('Telegram opens a window. Confirm the name there.');
  const sent = await new Promise((done) => { telegram.requestChat(id, done); });
  if (sent) telegram.close(); // back to the chat, where the bot is just sending the button "Continue"
  else say('No bot was created.');
});

onPress('paste', async () => {
  botToken = part('token').value.trim();
  part('token').value = '';
  say('');
});

onPress('install', async () => {
  ({ link } = await installer().install(bot, { botToken }));
  botToken = null; // the bot has it now, and the page doesn't need it any more
  installed = true;
  say('Done. Now open your bot.');
});

onPress('open', async () => {
  link ??= await installer().newLink(bot.description.id);
  if (link) telegram.openTelegramLink(link);
  else say('You are already the owner of this bot. You find it in your chats.');
});

onPress('check', async () => {
  const { same, version, differences } = await installer().check(bot);
  say(same ? `Version ${version} is exactly the published code.`
    : `Not the published code: ${differences.map(({ file, problem }) => `${file} (${problem})`).join(', ')}`);
});

onPress('update', async () => {
  const { from, to } = await installer().update(bot);
  say(from === to ? `Version ${to} is installed again.` : `Updated from ${from} to ${to}.`);
});

onPress('remove', async () => {
  const sure = await new Promise((done) => { telegram.showConfirm('Delete the bot\'s program and all its data?', done); });
  if (!sure) return;
  const { telegram: result } = await installer().remove(bot.description.id);
  installed = false;
  link = null;
  say(result === 'failed' ? 'Deleted, but Telegram couldn\'t be told.' : 'Deleted. The empty bot stays in BotFather until you delete it there.');
});

onPress('forget', async () => {
  const ended = await access.forget();
  accessToken = null;
  signIn = await access.link();
  say(ended ? 'Cloudflare has ended BotShelf\'s access. Your bot goes on working.'
    : 'This phone has forgotten the access, but Cloudflare didn\'t confirm. You can end it in your Cloudflare profile.');
});

/** Links to Telegram open inside Telegram, all others in the browser. */
for (const [id, open] of [['botfather', 'openTelegramLink'], ['source', 'openLink']]) {
  part(id).addEventListener('click', (event) => { event.preventDefault(); telegram[open](part(id).href); });
}

// --- Start ------------------------------------------------------------------------------------------------------

/** Read what the address of the page brings along: a note about a new bot, or a code from Cloudflare. */
async function start() {
  telegram.ready(); // tells Telegram to hide its loading picture
  telegram.expand();
  const address = new URLSearchParams(window.location.search);
  // A code or a note in the address is used once. Take it out, so that reloading the page doesn't use it again.
  window.history.replaceState(null, '', '/');

  [bot, shared] = await Promise.all(['/files/hello-world.json', '/files/shared.json'].map((path) => fetch(path).then((file) => file.json())));
  part('name').textContent = bot.description.name;
  part('about').textContent = bot.description.description;
  part('stores').textContent = `It stores: ${bot.description.stores.join(' ')}`;

  // Without a code, or with one that no longer works, the access that this phone has saved may still do.
  if (address.has('code')) accessToken = await access.finish(address.get('code'), address.get('state'));
  accessToken ??= await access.renew();
  if (accessToken) {
    // Is the bot already there? A bot without a version is only half installed, and installing it again repairs that.
    installed = (await installer().list()).some(({ id, version }) => id === bot.description.id && version);
  } else {
    signIn = await access.link();
  }
  if (address.has('note') && !installed) ({ token: botToken } = await ask('bot-token', { note: address.get('note') }));
  say(await vault.isSafe() ? '' : 'This Telegram has no safe place for your access. You will have to allow it again next time.');
  refresh();
}

start().catch((error) => say(error.message));
