/**
 * The page that opens inside Telegram: the "Bot Shelf" with the person's bots, and everything one can do with them.
 *
 * Everybody sees the bots that one can get first. Tapping one opens its explanation, and only there one can create it. Whoever hasn't
 * connected a Cloudflare account yet is asked for it only then. With an account, the person's own bots stand above the available ones.
 *
 * All the work happens here, on the person's phone: the page runs the same installer as the command for computers.
 */

import { createCloudflare, tokenLink } from '/installer/cloudflare.js';
import { createInstaller, isOlder, placeFor } from '/installer/installer.js';
import { createAccess } from './access.js';
import { CATALOG, TAGS, chatIn, sourceOf } from './catalog.js';
import { exampleChat } from './chat.js';
import { createChoice } from './choice.js';
import { wordsFor } from './language.js';
import { createLetters } from './letters.js';
import { textsOf } from './look.js';
import { portrait } from './portrait.js';
import { robot } from './robot.js';
import { createSend } from './send.js';
import { RECORD } from './stored.js';
import { createVault } from './vault.js';

const telegram = window.Telegram.WebApp;
/**
 * The person's language. `t` translates our own texts, and `told` the finished messages of the installer and of our server, see language.js.
 *
 * "Unsafe" is Telegram's word for: nobody has checked this yet. For the language that doesn't matter. Our server checks who the person is.
 */
const { language, t, told } = wordsFor(telegram.initDataUnsafe.user?.language_code);
const { ask, forInstaller } = createSend(telegram.initData);
const vault = createVault(telegram, window.sessionStorage);
const access = createAccess({ vault, ask, origin: window.location.origin });
const choice = createChoice(vault);
const letters = createLetters(ask);

/** The parts of the page. Exactly one is visible. */
const PARTS = ['loading', 'first', 'host', 'connect', 'waiting', 'home', 'pick', 'add', 'making', 'bot', 'gone', 'stored'];
/** From here, "Back" leads one step back, see `goBack`. While something is being installed, there is no way back. */
const WITH_BACK = ['host', 'connect', 'pick', 'add', 'bot', 'gone', 'stored'];

/**
 * Opens BotFather at "delete a bot". Telegram documents this link: https://core.telegram.org/api/bots/managed-bots
 *
 * We can't delete a bot ourselves. Telegram's list of calls for bots has none for that, not even for a bot that was created
 * through us, so only its owner can do it.
 */
const DELETE_A_BOT = 'https://t.me/BotFather?start=deletebot';

/** The steps of an install in the installer's order, in words for people. */
const STEPS = {
  'telegram-checked': t('Look at your bot in Telegram'),
  database: t('Make a place for its data'),
  program: t('Make a place for its program'),
  uploaded: t('Upload the bot'),
  address: t('Wait until it wakes up. This can take two minutes'),
  connected: t('Connect it to Telegram'),
};

let catalogue; // all bots that one can get: what their bot.json says, with our tags and examples from catalog.js
let picked = null; // the description of the bot that the person is about to add
let wanted = null; // the description of the bot for which the person is connecting their account, or null if they only want their shelf back
let homeless = null; // the token of a new Telegram bot for which the person has to pick again what it should become, see `start`
let shared; // the code that every bot gets from us
let accessToken = null; // the access to Cloudflare. It lives only here, and is gone when the page closes
let signIn = null; // the prepared link to Cloudflare's page
let bots = []; // the person's bots, as the installer lists them
let chosen = null; // the bot whose page is open
let visible = 'loading';
const links = new Map(); // place -> the one-time link that makes the person the owner

// --- The bots that one can get -----------------------------------------------------------------------------------

/** Get a file of ours that is written as JSON. */
const load = (path) => fetch(path).then((file) => file.json()).catch(() => {
  throw new Error(t('Open-Source Bots could not be reached. Check your internet connection and try again.'));
});

/** Load the descriptions of all bots that one can get, and add what our own catalog says about them. */
const loadCatalogue = async () => (await load('/files/bots.json'))
  .map((description) => ({ ...CATALOG.find(({ id }) => id === description.id), ...description }));

/** The published description of a bot, or undefined if we don't offer a bot with this id. */
const published = (id) => catalogue.find((one) => one.id === id);

const loaded = new Map(); // id -> the bot with its code, once it has been loaded
/** Get a bot with its code. The code is loaded only when it is needed, so that the page starts quickly with many bots too. */
async function withCode(id) {
  if (!loaded.has(id)) loaded.set(id, await load(`/files/bots/${id}.json`));
  return loaded.get(id);
}

// --- Showing things ----------------------------------------------------------------------------------------------

/** Find a part of the page by its id. */
const part = (id) => document.getElementById(id);

/**
 * Translate everything that index.html says. It is written there in English, so that the page shows something before any code has run.
 *
 * A "text node" is a piece of text between two tags. Line breaks and spaces at its ends belong to the file and not to the text, so they stay.
 */
function translatePage() {
  document.documentElement.lang = language; // programs that read the page aloud choose their voice by this
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const node = texts.currentNode;
    const text = node.data.trim();
    if (text) node.data = node.data.replace(text, () => t(text.replace(/\s+/g, ' ')));
  }
  for (const name of ['aria-label', 'placeholder']) {
    for (const element of document.querySelectorAll(`[${name}]`)) element.setAttribute(name, t(element.getAttribute(name)));
  }
}

/** Make an element with a text. `textContent` never treats a text as code, wherever it comes from. */
function make(tag, text, look = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = look;
  return element;
}

/** Tell the person something. `look` is '', 'good' or 'bad'. An empty text takes the message away. */
function say(text, look = '') {
  part('status').textContent = text;
  part('status').className = look;
  part('status').hidden = !text;
  if (text) window.scrollTo(0, 0); // the message is at the top
}

/** Tell the person what went wrong. The message may come from the installer, which speaks only English. */
const sayWrong = (error) => say(told(error.message), 'bad');

/** A link to the code of one of our bots. It opens in the browser. */
function sourceLink(id) {
  const link = make('a', t('See its source code'));
  link.href = sourceOf(id);
  link.addEventListener('click', (event) => { event.preventDefault(); telegram.openLink(link.href); });
  return link;
}

/** Telegram's own "Back" button, at the top of its window. Computers and old versions get one inside the page. */
const nativeBack = ['ios', 'android'].includes(telegram.platform) && telegram.isVersionAtLeast('6.1');

/** Show one part and hide all others. */
function show(id) {
  visible = id;
  for (const one of PARTS) part(one).hidden = one !== id;
  const back = WITH_BACK.includes(id);
  if (nativeBack) telegram.BackButton[back ? 'show' : 'hide']();
  part('back').hidden = nativeBack || !back;
  window.scrollTo(0, 0);
}

let running = 0; // so many pieces of work are going on
/** Move the bar at the top while some work is going on. */
async function busy(work) {
  running += 1;
  document.body.setAttribute('aria-busy', 'true');
  try {
    return await work();
  } finally {
    running -= 1;
    document.body.setAttribute('aria-busy', String(running > 0));
  }
}

/**
 * Connect a button with some work. While it runs, no button can be pressed, this one shows a turning ring, and if the work
 * fails, the person sees why. The messages of our own errors never contain a token.
 */
function onPress(id, work) {
  part(id).addEventListener('click', () => busy(async () => {
    const buttons = [...document.querySelectorAll('button')].filter((button) => !button.disabled);
    for (const button of buttons) button.disabled = true;
    part(id).classList.add('working');
    say('');
    try {
      await work();
    } catch (error) {
      sayWrong(error);
    } finally {
      for (const button of buttons) button.disabled = false;
      part(id).classList.remove('working');
    }
  }));
}

/**
 * Ask "Are you sure?" in Telegram's own window.
 * @param {string} title up to 64 characters
 * @param {string} message up to 256 characters
 * @param {string} yes the text on the red button
 * @returns {Promise<boolean>}
 */
const isSure = (title, message, yes) => new Promise((done) => {
  telegram.showPopup({ title, message, buttons: [{ id: 'yes', type: 'destructive', text: yes }, { type: 'cancel' }] }, (pressed) => done(pressed === 'yes'));
});

/** Do something that must not stop halfway. If the person closes the page meanwhile, Telegram asks whether they mean it. */
async function guarded(work) {
  const can = telegram.isVersionAtLeast('6.2');
  if (can) telegram.enableClosingConfirmation();
  try {
    return await work();
  } finally {
    if (can) telegram.disableClosingConfirmation();
  }
}

// --- The access to Cloudflare ----------------------------------------------------------------------------------------

/** Show the first page: all bots that one can get. Nothing here asks for Cloudflare. */
function showFirst() {
  accessToken = null;
  wanted = null;
  // We can no longer see the person's bots, so we must not go on as if we did.
  bots = [];
  states.clear();
  listBots(part('first-available'));
  show('first');
}

/**
 * Ask where the bots should live, and offer to connect the account.
 *
 * The link to Cloudflare is prepared here, before anybody presses the button: phones open a new window only directly after a press.
 * @param {object | null} [bot] the description of the bot that the person wants. Without it, they want their own shelf back
 */
async function askForAccess(bot = null) {
  accessToken = null;
  wanted = bot;
  signIn = await access.link();
  part('host-title').textContent = bot ? t('Where should your bot live?') : t('Get your Bot Shelf back');
  part('host-line').textContent = bot ? t('{name} needs a home on the internet, so that it can answer you day and night. For now, there is one place:', { name: t(bot.name) })
    : t('Connect the same Cloudflare account as before. Your bots are still there.');
  show('host');
  if (!await vault.isSafe()) say(t('This Telegram can\'t keep your access safely, so it forgets it when you close this page. Better use your phone.'));
}

/** There is access now. Go on with whatever the person came for. */
async function goOn() {
  // The button "Continue" in the chat brings a note about a new bot along. An old button for a bot that has already moved in does nothing.
  const note = address.get('note');
  if (note) {
    const { token } = await ask('bot-token', { note });
    await openShelf();
    address.delete('note'); // it is used once, even if the person connects another account later
    // Telegram doesn't tell us for which of our bots it was created, and we don't store it. If an install has already begun,
    // the place in the person's account tells us. Otherwise the person picks once more.
    const begun = bots.find(({ place }) => catalogue.some(({ id }) => place === placeFor(id, token)));
    if (begun?.version) return;
    if (begun) await installWith(catalogue.find(({ id }) => begun.place === placeFor(id, token)).id, token, true);
    else askAgain(token);
    return;
  }
  const id = await choice.recall();
  await openShelf();
  if (!published(id)) return;
  await choice.forget();
  wanted = null;
  // Back to the bot that they had picked, with the button in view. What they have read before is above it.
  pick(id);
  part('connected').hidden = false;
  part('create').parentElement.scrollIntoView({ block: 'end' });
}

/**
 * Do something in the person's Cloudflare account.
 *
 * The access lasts only an hour. If it has ended, we renew it and try once more. The person notices nothing. A pasted key
 * can't be renewed. If Cloudflare refuses it, the person has deleted it, or it has reached its last day.
 * @param {(installer: object) => Promise<any>} work
 * @param {(step: string) => void} [onStep]
 */
async function inAccount(work, onStep) {
  const attempt = () => work(createInstaller({ cloudflareToken: accessToken, shared, send: forInstaller, onStep }));
  try {
    return await attempt();
  } catch (error) {
    if (error.code !== 'cloudflare-token') throw error;
    const refused = accessToken;
    accessToken = await access.renew();
    if (accessToken && accessToken !== refused) return attempt();
    await askForAccess();
    throw new Error(t('Cloudflare no longer lets us in. Your bots keep running. Please connect your account again.'));
  }
}

/** Use the code that Cloudflare gave us for the person's yes. */
async function useCode({ code, state }) {
  accessToken = await access.finish(code, state);
  if (accessToken) letters.done('sign-in');
  return accessToken;
}

let waiting = 0; // counts how often we began to wait, so that an earlier waiting notices that it is over
/** Open Cloudflare's page, and go on as soon as the person has said yes there. */
function goToCloudflare() {
  telegram.openLink(signIn.link);
  if (visible === 'waiting') return; // pressed again: we are already waiting
  show('waiting');
  const { state } = signIn;
  waiting += 1;
  const mine = waiting;
  letters.wait('sign-in', {
    isRight: (letter) => letter.state === state,
    goOn: () => visible === 'waiting' && waiting === mine,
  }).then((letter) => letter && busy(async () => {
    show('loading');
    if (letter.refused) {
      letters.done('sign-in');
      await access.cancel();
      await askForAccess(wanted);
      say(t('You didn\'t allow it, so nothing has changed.'));
    } else if (await useCode(letter)) {
      await goOn();
    } else {
      await askForAccess(wanted);
      say(t('That didn\'t work. Please try again.'), 'bad');
    }
  })).catch(async (error) => {
    // If we already have access, only the last step failed, for example a look into the account. Then "Authorize" once more wouldn't help.
    if (visible === 'loading') await (accessToken ? openShelf() : askForAccess(wanted)).catch(() => showFirst());
    sayWrong(error);
  });
}
for (const id of ['allow', 'again']) part(id).addEventListener('click', () => { say(''); goToCloudflare(); });
part('stop').addEventListener('click', () => show('host'));

// --- The other way to Cloudflare: a pasted key -----------------------------------------------------------------------------

/** For people who have a shelf already, for example on a new phone. They don't have to pick a bot first. */
onPress('come-back', async () => {
  await choice.forget();
  await askForAccess();
});
part('to-connect').addEventListener('click', () => { say(''); show('connect'); });
/** Cloudflare's pages open in the browser. This page stays open behind it. */
for (const [id, link] of [
  ['sign-up', 'https://dash.cloudflare.com/sign-up'],
  ['key-form', tokenLink('OpenSourceBots')],
  ['keys', 'https://dash.cloudflare.com/?to=/:account/settings/api-tokens'],
]) part(id).addEventListener('click', () => telegram.openLink(link));

onPress('use-key', async () => {
  const key = part('key').value.trim();
  if (!key) throw new Error(t('Paste your key first.'));
  // BotFather's tokens begin with a number and a colon. People have to handle both kinds, so they may mix them up.
  if (/^\d+:/.test(key)) throw new Error(t('This is a bot\'s token from BotFather. Here you need the key from Cloudflare. It starts with "cfat_".'));
  try {
    await createCloudflare(key, forInstaller).tryToken();
  } catch (error) {
    if (error.code !== 'cloudflare-token') throw error; // for example no internet. The key stays in the field
    throw new Error(t('Cloudflare doesn\'t accept this key. Did you copy all of it? If it still doesn\'t work, create a new one with step 2.'));
  }
  await access.paste(key);
  part('key').value = '';
  accessToken = key;
  await goOn();
  // On the page of the bot that they had picked, there is a line about it already, right beside the button.
  if (visible === 'home') say(bots.length ? t('Connected. Welcome back.') : t('Connected. Now add your first bot.'), 'good');
});

// --- The shelf ---------------------------------------------------------------------------------------------------------

/**
 * What kind of bot is it, in words for people? For example "QR Code". For a half installed bot, Cloudflare can't tell us the id,
 * but its place begins with it, see `placeFor`.
 */
function kindOf({ id, place }) {
  const kind = id ?? place.replace(/-\d+$/, '');
  const name = published(kind)?.name;
  return name ? t(name) : kind;
}

/** What the shelf says about each answer of `stateOf`, and the colour of the dot beside it. */
const STATES = {
  running: [t('Running'), 'good'],
  refused: [t('Needs a new token'), 'bad'],
  old: [t('Please update'), ''],
  silent: [t('Not answering'), 'bad'],
};

const states = new Map(); // place -> what we last asked about this bot, as a promise of one of the words in STATES
/** Ask a bot how it is. This can take some seconds, so nothing waits for it unless it has to. */
function askState(place) {
  const answer = inAccount((installer) => installer.stateOf(place)).catch(() => 'silent');
  states.set(place, answer);
  return answer;
}

/** One place on the shelf. */
function placeOnShelf(one) {
  const { place, username, version, leaving } = one;
  const button = document.createElement('button');
  const state = make('small', version ? t('Looking…') : leaving ? t('Half removed') : t('Half installed'), `state ${version ? '' : 'bad'}`);
  button.append(robot(place), make('strong', version ? `@${username}` : t('Unfinished')), make('small', kindOf(one), 'kind'), state);
  button.addEventListener('click', () => openBot(place));
  // Ask the bot itself how it is. The shelf is already visible meanwhile.
  if (version) {
    askState(place).then((answer) => {
      const [text, look] = STATES[answer];
      state.textContent = text;
      state.className = `state ${look}`;
    });
  }
  const wrap = document.createElement('div');
  wrap.append(button);
  return wrap;
}

/** Show the shelf with the bots that we know of, and the available ones below. */
function showShelf() {
  homeless = null; // whoever is here has not answered what the new bot should become. The button in the chat asks again
  const plus = document.createElement('button');
  plus.append(make('span', '+', 'plus'), make('strong', t('Add a bot')), make('small', bots.length ? t('There is room for more') : t('Your Bot Shelf is empty')));
  // The bots that one can add are further down on the same page.
  plus.addEventListener('click', () => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches; // some people get dizzy from movement
    part('available-title').scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
  });
  const last = document.createElement('div');
  last.append(plus);
  part('shelf').replaceChildren(...bots.map(placeOnShelf), last);
  part('count').textContent = { 0: t('Nothing here yet. Add your first bot.'), 1: t('You have one bot. Tap it to see more.') }[bots.length]
    ?? t('You have {n} bots. Tap one to see more.', { n: bots.length });
  listBots(part('available'));
  show('home');
}

/** Look into the person's account for bots, then show the shelf. */
async function openShelf() {
  bots = await inAccount((installer) => installer.list());
  showShelf();
}

/** Show the page of one bot. */
function openBot(place) {
  say('');
  chosen = bots.find((one) => one.place === place);
  const { username, version, id, leaving } = chosen;
  // Undefined for a bot that came from somewhere else, for example one that a developer installed with the command.
  const known = published(id);
  const newer = version && known && isOlder(version, known.version);
  part('bot-robot').replaceChildren(robot(place));
  part('bot-name').textContent = version ? `@${username}` : t('Unfinished');
  part('bot-line').textContent = version ? [
    t('{name}, version {version}', { name: known ? t(known.name) : id, version }),
    newer && t('Version {version} is available', { version: known.version }),
    !known && t('We don\'t offer this bot here, so we can\'t check or update it'),
  ].filter(Boolean).join('. ')
    : leaving ? t('Its removal was interrupted. Press "Remove" to finish it.')
      : t('Its installation was interrupted. Remove it, then add it again.');
  // Everybody can read the code that we published. For a bot from somewhere else, we don't know where its code is.
  part('bot-source').replaceChildren(...(version && known ? [sourceLink(id)] : []));
  for (const one of ['check', 'update']) part(one).hidden = !version || !known;
  part('refused-name').textContent = `@${username}`;
  part('reconnect').hidden = !known;
  part('new-token').value = '';
  showState(null);
  show('bot');
  if (!version) return;
  // The shelf has already asked, or is still asking.
  const asked = states.get(place) ?? askState(place);
  asked.then((state) => {
    // Meanwhile, the person may have opened another bot, or an update may have asked again. Then this answer is too old.
    if (chosen.place === place && states.get(place) === asked) showState(state);
  });
}

/** Show on the page of one bot what its state means for the person. `state` is null while we don't know it yet. */
function showState(state) {
  part('refused').hidden = state !== 'refused';
  part('outdated').hidden = state !== 'old' || part('update').hidden;
  // Without a good token, nobody would answer there.
  part('open').hidden = !chosen.version || state === 'refused';
}

let storedFrom = null; // the part from which the person opened "What we store"

function goBack() {
  say('');
  const from = visible;
  // Both can belong to the page that asks where the bots should live. Nobody should lose their place there.
  if (from === 'connect' || (from === 'stored' && storedFrom === 'host')) {
    show('host');
    return;
  }
  if (from === 'host' && wanted) { // back to the explanation of the bot, which is still filled in
    choice.forget().catch(() => {});
    show('add');
    return;
  }
  // "What we store" and the explanations can also be opened before there is any access.
  if (accessToken) showShelf();
  else showFirst();
  // From an explanation, go back to where the person was in the list. So they can look at one bot after the other.
  if (from === 'add') window.scrollTo(0, listAt);
}
part('back').addEventListener('click', goBack);
if (nativeBack) telegram.BackButton.onClick(goBack);

// --- Adding a bot --------------------------------------------------------------------------------------------------------

/** Does the person have this bot already? They may add it once more all the same. */
const isMine = (id) => bots.some((one) => one.version && one.id === id);

/** A small label. `look` is '' for a tag, 'fact' for something that is good to know, 'beta' for a bot that is still being tested, and 'mine' for a bot that the person has. */
const label = (text, look = '') => make('span', text, `tag ${look}`);

/**
 * The tags and labels of a bot, in one row.
 *
 * We don't write "Stores nothing", because that wouldn't be quite true, see ALWAYS_STORED.
 */
function labelsOf({ id, tags, stores, beta, onlyEnglish }) {
  const row = make('span', '', 'tags');
  row.append(...tags.map((tag) => label(t(tag))));
  if (beta) row.append(label(t('Beta'), 'beta'));
  if (onlyEnglish && language !== 'en') row.append(label(t('Only in English'), 'fact'));
  if (!stores.length) row.append(label(t('Stores nothing you send'), 'fact'));
  if (isMine(id)) row.append(label(t('You have this one'), 'mine'));
  return row;
}

/** One bot in the list of all bots. */
function availableBot(bot) {
  const button = make('button', '', 'card');
  const words = document.createElement('span');
  words.append(make('strong', t(bot.name)), make('small', t(bot.description)), labelsOf(bot));
  button.append(robot(bot.id), words);
  button.addEventListener('click', () => pick(bot.id));
  return button;
}

let filter = null; // the tag that the person has chosen, or null for all bots. It stays while the page is open
let listAt = 0; // how far down the person was in the list when they opened an explanation

/** Fill a part of the page with all bots that one can get, and with a button for each tag above them. */
function listBots(where) {
  const cards = catalogue.map(availableBot);
  // A tag without any bot would only disappoint people.
  const tags = TAGS.filter((tag) => catalogue.some((bot) => bot.tags.includes(tag)));
  const buttons = [null, ...tags].map((tag) => {
    const button = make('button', tag ? t(tag) : t('All'), 'choice');
    button.addEventListener('click', () => choose(tag));
    return button;
  });
  /** Show only the bots with this tag. */
  function choose(tag) {
    filter = tag;
    cards.forEach((card, i) => { card.hidden = tag !== null && !catalogue[i].tags.includes(tag); });
    // "aria-pressed" tells programs that read the page aloud which one is chosen. The colour in page.css follows it.
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String([null, ...tags][i] === tag)));
  }
  choose(filter);
  const row = make('div', '', 'choices');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', t('Show only'));
  row.append(...buttons);
  where.replaceChildren(row, ...cards);
}

/** Ask once more what a new Telegram bot should become, see `start`. */
function askAgain(token) {
  homeless = token;
  listBots(part('choices'));
  show('pick');
}

/**
 * What our shared code keeps for every bot, whatever the bot itself stores: see shared/access/d1-store.js and
 * shared/adapter/once.js. A bot.json doesn't mention it, so we do.
 */
const ALWAYS_STORED = t('Like every bot here, it also keeps your Telegram number and the numbers of your latest messages. All of it stays in an '
  + 'account that belongs to you, not with us.');

/** What to say about who can use a bot. A bot.json names either only the owner, or the owner and groups. */
const whoCanUse = (access) => (access.includes('group')
  ? t('You, and everybody in the groups to which you add it. It leaves a group if somebody else adds it.') : t('Only you. It refuses everybody else.'));

/** For groups, our shared code keeps some more numbers, see shared/access/groups.js. */
const STORED_FOR_GROUPS = t('It also keeps the numbers of these groups, and of the people who use it there.');

/** In a group, the bot holds what other people wrote, and the person who gets the bot answers for that. So they must know it before. */
const WHO_CAN_READ = t('In a group, everybody there can ask the bot. All of it is stored in your account, so you could also read what the others have '
  + 'entered. Tell them before they begin. If you remove the bot here, everything it has stored is gone, for the whole group.');

/** The facts about a bot, as pairs of a title and lines. All of them come from its bot.json. */
const factsOf = ({ stores, websites, access: who, setup, version }) => [
  [t('What it stores'), [stores.length ? stores.map((line) => t(line)).join(' ') : t('Nothing that you send it.'), ALWAYS_STORED,
    ...(who.includes('group') ? [STORED_FOR_GROUPS] : [])]],
  ...(who.includes('group') ? [[t('Who can read it'), [WHO_CAN_READ]]] : []),
  [t('Websites it contacts'), [websites.length ? websites.join(', ') : t('None. It talks only to Telegram.')]],
  [t('Who can use it'), [whoCanUse(who)]],
  [t('Questions at the start'), setup.length ? setup.map((question) => t(question.label)) : [t('None.')]],
  [t('Version'), [version]],
];

/** Fill the explanation of a bot. */
function explain(bot) {
  part('add-robot').replaceChildren(robot(bot.id));
  part('add-name').textContent = t(bot.name);
  part('add-labels').replaceChildren(labelsOf(bot));
  part('add-about').textContent = t(bot.description);
  part('add-beta').hidden = !bot.beta;
  part('add-beta').textContent = bot.beta ? t(bot.beta) : '';
  part('add-chat').replaceChildren(...exampleChat(chatIn(bot.chat, t), t));
  part('add-facts').replaceChildren(...factsOf(bot).flatMap(([title, lines]) => [make('dt', title), ...lines.map((line) => make('dd', line))]));
  part('add-facts').lastElementChild.append(' · ', sourceLink(bot.id)); // behind the version, which is the last fact
}

/** The person has tapped a bot in the list. */
function pick(id) {
  say('');
  picked = published(id);
  if (homeless) {
    // There is a Telegram bot already, so there is nothing left to ask.
    const token = homeless;
    homeless = null;
    busy(() => installWith(id, token, true)).catch(sayWrong);
    return;
  }
  if (['home', 'first'].includes(visible)) listAt = window.scrollY;
  explain(picked);
  part('trouble').hidden = true;
  part('connected').hidden = true;
  show('add');
}

/**
 * The person wants the bot whose explanation is open. Without access, ask first where it should live.
 * @returns {Promise<boolean>} true if there is access, so that the bot can be created now
 */
async function hasHome() {
  if (accessToken) return true;
  await choice.remember(picked.id);
  await askForAccess(picked);
  return false;
}

/** Show the progress page. `now` is the step that is going on; everything before it is ready. */
function showProgress(title, now) {
  const names = Object.keys(STEPS);
  const at = names.indexOf(now);
  part('making-title').textContent = title;
  part('steps').replaceChildren(...names.map((name, i) => make('li', STEPS[name], { [-1]: 'ready', 0: 'now' }[Math.sign(i - at)] ?? '')));
  // First jump to what is really done. Then creep towards the end of this step, so that the bar never stands still. Only
  // the waiting step is long enough to see that.
  const bar = part('bar');
  bar.className = '';
  bar.style.width = `${(at / names.length) * 100}%`;
  setTimeout(() => {
    if (bar.className) return;
    bar.className = 'slow';
    bar.style.width = `${((at + 0.9) / names.length) * 100}%`;
  }, 1200);
}

/**
 * How the new bot shall look in Telegram, see look.js. Undefined if we can't find out, for example without internet. The bot then works too, and
 * only keeps the empty look that Telegram gives it.
 * @param {object} description the bot's bot.json
 * @param {string} place decides about the robot. So the bot has the same picture in Telegram as on the shelf
 */
async function lookFor(description, place) {
  try {
    const [{ username }, picture] = await Promise.all([ask('maker'), portrait(place)]);
    return { ...textsOf(description, username), picture };
  } catch {
    return undefined;
  }
}

let again = null; // what "Try again" does
/**
 * Install a bot into a new Telegram bot, and open its page afterwards.
 * @param {string} id which bot, for example "qr-code"
 * @param {string} botToken
 * @param {boolean} [fromLetter] the bot was created here. Its button in the chat stays until everything has worked
 * @param {string} [place] only for a bot that is already there and gets a new token
 */
async function installWith(id, botToken, fromLetter = false, place = placeFor(id, botToken)) {
  const before = bots.find((one) => one.place === place && one.version);
  const names = Object.keys(STEPS);
  part('making-robot').replaceChildren(robot(place));
  part('retry').hidden = true;
  part('making').classList.remove('stopped');
  const title = before ? t('Your bot is being connected again') : t('Your bot is moving in');
  showProgress(title, names[0]);
  show('making');
  try {
    const bot = await withCode(id);
    const look = await lookFor(bot.description, place);
    const { username, link } = await guarded(() => inAccount((installer) => installer.install(bot, { botToken, place, look }),
      (step) => showProgress(title, names[names.indexOf(step) + 1])));
    if (link) links.set(place, link);
    if (fromLetter) letters.done('bot');
    const now = { place, id, version: bot.description.version, username };
    bots = before ? bots.map((one) => (one === before ? now : one)) : [...bots.filter((one) => one.place !== place), now];
    states.delete(place); // what we knew about it is no longer true
    openBot(place);
    // Without a link, the bot already has its owner.
    say(link ? t('Your bot is ready. Open it and press "Start". You become its owner.') : t('Your bot is connected again. Your data is still there.'), 'good');
  } catch (error) {
    // This token doesn't work, or its bot is busy elsewhere. Trying again wouldn't help, another bot does.
    if (['bot-token', 'bot-in-use'].includes(error.code)) {
      if (before) openBot(place);
      else pick(id);
    }
    else if (visible === 'making') {
      part('retry').hidden = false; // it goes on where it stopped
      part('making').classList.add('stopped');
    }
    again = () => installWith(id, botToken, fromLetter, place);
    throw error;
  }
}
onPress('retry', () => again());

let until = 0; // until when we wait for a new bot, as a time in milliseconds
/**
 * "Cancel" while we wait for the new bot. Normally Telegram tells us when its window is closed. If it doesn't, the person
 * would otherwise sit in front of blocked buttons for minutes.
 */
part('stop-creating').addEventListener('click', () => { until = 0; });

onPress('create', async () => {
  part('trouble').hidden = true;
  if (!telegram.isVersionAtLeast('9.6')) {
    throw new Error(t('Your Telegram is too old for this. Update it, or use a token from BotFather below.'));
  }
  if (!await hasHome()) return;
  // Bot names are unique in all of Telegram, so we suggest one with a random end. The person can change it. Telegram allows
  // 32 characters, and no dashes.
  const random = [...crypto.getRandomValues(new Uint8Array(3))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const { id: kind, name } = picked;
  const username = `${kind.replaceAll('-', '_').slice(0, 18)}_${random}_bot`;
  const { id } = await ask('new-bot', { name: t(name), username });
  // Two things tell us how it went: Telegram's window says that it was closed, and the letter says that there is a bot.
  // Telegram's documentation isn't clear about what the window reports, so only the letter counts. After the window has
  // closed without success, we still look for a few seconds.
  until = Date.now() + 5 * 60_000;
  try {
    telegram.requestChat(id, (sent) => { until = Date.now() + (sent ? 30_000 : 4_000); });
  } catch {
    // Telegram's helper allows one window at a time. If it never heard that the last one was closed, it refuses every new
    // one, until our page is opened again.
    throw new Error(t('Telegram thinks that its last window is still open. Please close this page, open it again and try once more.'));
  }
  // onPress has just blocked all buttons. This one appears only now, and must work.
  part('creating').hidden = false;
  part('stop-creating').disabled = false;
  let letter;
  try {
    letter = await letters.wait('bot', { goOn: () => Date.now() < until });
  } finally {
    part('creating').hidden = true;
  }
  if (!letter) {
    // We never hear why. The person may have changed their mind, or Telegram has refused. On a phone, Telegram's window was
    // seen to refuse without a word, so we name the two usual reasons ourselves.
    part('trouble').hidden = false;
    throw new Error(t('No bot was created. If you did create one, press "Continue" in the chat.'));
  }
  await installWith(kind, (await ask('bot-token', { note: letter.note })).token, true);
});

onPress('paste', async () => {
  const token = part('token').value.trim();
  if (!token) throw new Error(t('Paste the token first.'));
  // The token stays in its field meanwhile. We save it nowhere, so it is gone if the page closes.
  if (!await hasHome()) return;
  part('token').value = '';
  await installWith(picked.id, token);
});

// --- One bot --------------------------------------------------------------------------------------------------------------

onPress('open', async () => {
  const { place, username } = chosen;
  if (!links.has(place)) links.set(place, await inAccount((installer) => installer.newLink(place)));
  // Without a link, the bot already has its owner, and we simply open the chat.
  telegram.openTelegramLink(links.get(place) ?? `https://t.me/${username}`);
  links.delete(place); // it works only once
});

onPress('check', async () => {
  const bot = await withCode(chosen.id);
  const { same, version, otherShared, differences } = await inAccount((installer) => installer.check(bot, { place: chosen.place }));
  // The right code doesn't help if Telegram no longer lets the bot in, so we don't leave it at good news then.
  if (same && await states.get(chosen.place) === 'refused') say(t('Version {version} is exactly the published code. But the bot needs its new token, see below.', { version }), 'bad');
  else if (same) say(t('Version {version} is exactly the published code.', { version }), 'good');
  // We have only the newest edition here. An older bot differs from it, which is no reason to worry and easy to solve. But
  // the bot's own code, in tgcloud/, must be the same whenever the version is.
  else if (version !== bot.description.version || (otherShared && !differences.some(({ file }) => file.startsWith('tgcloud/')))) {
    say(t('Your bot comes from an older edition, so we can\'t compare it. Press "Update", then check again.'));
  } else say(t('Not the published code: {files}', { files: differences.map(({ file, problem }) => `${file} (${t(problem)})`).join(', ') }), 'bad');
});

onPress('update', async () => {
  say(t('Updating. This can take a minute. Please keep this page open.'));
  const bot = await withCode(chosen.id);
  const { from, to } = await guarded(() => inAccount((installer) => installer.update(bot, { place: chosen.place })));
  chosen.version = to;
  // The update itself doesn't need the token, so it works without a good one. Ask the new version, and say so.
  const state = await askState(chosen.place);
  openBot(chosen.place);
  if (state === 'refused') say(t('Version {version} is installed. But the bot needs its new token, see below.', { version: to }), 'bad');
  else say(from === to ? t('Version {version} is the newest one. It is installed again.', { version: to }) : t('Updated from {from} to {to}.', { from, to }), 'good');
});

part('to-botfather').addEventListener('click', () => telegram.openTelegramLink('https://t.me/BotFather'));

/** The token was revoked, and the person brings the new one. Installing once more in the same place puts it in and keeps all data. */
onPress('use-new-token', async () => {
  const { id, place, username } = chosen;
  const token = part('new-token').value.trim();
  if (!token) throw new Error(t('Paste the new token first.'));
  // The token begins with the number of its bot, and so does the end of the place. Only a bot that a developer installed with the
  // command has a place without a number. There, the installer notices another bot by itself.
  if (/-\d+$/.test(place) && /^\d+:/.test(token) && placeFor(id, token) !== place) {
    throw new Error(t('This token belongs to another bot. In BotFather, choose @{username}.', { username }));
  }
  await installWith(id, token, false, place);
});

onPress('remove', async () => {
  if (!await isSure(t('Are you sure?'), t('This deletes the bot\'s program and all its data. It can\'t be undone. The empty bot stays in Telegram. '
    + 'We show you afterwards how to delete it there.'), t('Remove'))) return;
  say(t('Removing. This can take a minute. Please keep this page open.'));
  const { telegram: result } = await guarded(() => inAccount((installer) => installer.remove(chosen.place)));
  links.delete(chosen.place);
  bots = bots.filter((one) => one.place !== chosen.place);
  // The last step is the person's, so it gets a page of its own. In a line above the shelf, people overlooked it. For a bot
  // that was only half installed, we don't know the name.
  part('gone-name').textContent = chosen.username ? `@${chosen.username}` : t('the bot that you have just removed');
  part('gone-failed').hidden = result !== 'failed';
  show('gone');
  say(t('The bot\'s program and all its data are deleted.'), 'good');
});
for (const id of ['delete-bot', 'make-room']) part(id).addEventListener('click', () => telegram.openTelegramLink(DELETE_A_BOT));
part('gone-done').addEventListener('click', goBack);

// --- Access and record ---------------------------------------------------------------------------------------------------

onPress('forget', async () => {
  if (!await isSure(t('Are you sure?'), t('Your bots keep running. But without Cloudflare, you can\'t see your Bot Shelf, and you can\'t change your bots from '
    + 'here. To get everything back, just connect the same Cloudflare account again.'), t('Forget'))) return;
  const pasted = await access.isPasted();
  const ended = await access.forget();
  await choice.forget();
  if (pasted) {
    await askForAccess(); // "Back" leads there
    show('connect'); // the link for deleting the key is there
    say(t('Your phone has forgotten the key, and your bots keep running. The key itself still works. To end it, delete "OpenSourceBots" with the link at the end of this page.'));
    return;
  }
  showFirst();
  say(ended ? t('The access has ended, and your bots keep running. To see your Bot Shelf again, connect the same Cloudflare account.')
    : t('Your bots keep running. This phone has forgotten the access, but Cloudflare didn\'t confirm. You can end it in your Cloudflare profile.'), ended ? 'good' : 'bad');
});

for (const { title, lines } of RECORD) {
  const list = document.createElement('ul');
  list.append(...lines.map((line) => make('li', t(line))));
  part('record').append(make('h2', t(title)), list);
}
for (const button of document.querySelectorAll('.to-stored')) button.addEventListener('click', () => { say(''); storedFrom = visible; show('stored'); });

/** The policy is a page of its own, for the browser, so that people can also read it before they open Telegram. */
for (const button of document.querySelectorAll('.to-privacy')) button.addEventListener('click', () => telegram.openLink(`${window.location.origin}/privacy?lang=${language}`));

/** A link to Telegram opens inside Telegram. */
part('botfather').addEventListener('click', (event) => { event.preventDefault(); telegram.openTelegramLink(part('botfather').href); });

// --- Start ------------------------------------------------------------------------------------------------------------------

/** Get the access to Cloudflare without asking the person, if there is any way. */
async function enter() {
  // The button "Continue" in the chat brings the code along.
  if (address.has('code') && await useCode({ code: address.get('code'), state: address.get('state') })) return;
  accessToken = await access.renew();
  if (accessToken) return;
  // The person may have said yes while our page was closed, and then opened it without that button.
  const letter = await letters.look('sign-in');
  if (letter?.code) await useCode(letter);
}

translatePage();
telegram.ready(); // tells Telegram to hide its loading picture
telegram.expand();
/** What the button "Continue" in the chat brought along: a code or a note. "Try again" needs it a second time. */
const address = new URLSearchParams(window.location.search);
// It is used once. Take it out of the address, so that reloading the page doesn't use it again.
window.history.replaceState(null, '', '/');

async function start() {
  // Both take a moment, so they happen at the same time.
  [[catalogue, shared]] = await Promise.all([Promise.all([loadCatalogue(), load('/files/shared.json')]), enter()]);
  if (accessToken) {
    await goOn();
    return;
  }
  // The person has closed the page while they were connecting their account. They have picked their bot already, so go on from there.
  const bot = published(await choice.recall());
  if (bot) {
    picked = bot;
    explain(bot); // "Back" leads there
    await askForAccess(bot);
  } else if (address.has('note')) await askForAccess(); // they have created a bot, so they have been here before
  else showFirst();
}

/** Start the page. If that fails, there must always be something to press. */
function begin() {
  part('looking').hidden = false;
  part('start-again').hidden = true;
  say('');
  busy(start).catch(async (error) => {
    // Without "catalogue", the start stopped so early that nothing would work yet, so "Try again" is all we offer. Later, with an
    // access, there is the shelf, unless an install is showing its own "Try again". Without an access, there is the first page.
    if (visible === 'loading' && catalogue) await (accessToken ? openShelf().catch(() => {}) : showFirst());
    part('looking').hidden = true;
    part('start-again').hidden = false; // seen only if the first part is still the visible one
    sayWrong(error);
  });
}
part('start-again').addEventListener('click', begin);
begin();
