/**
 * BotShelf's server: the bot that people talk to, the page that opens inside Telegram, and the relay.
 *
 * People see the name "Open-Source Bots", and "Bot Shelf" is the page with all their bots. In the code, the whole thing is
 * called BotShelf.
 *
 * It runs on Cloudflare and has no database. What it keeps in memory for a few minutes is explained in mailbox.js. This is
 * a test version (phase 2, session 5).
 *
 *   GET  /…                  the page and the code it uses
 *   GET  /version            which upload is running; only the setup script asks
 *   GET  /privacy            our privacy policy, for every browser
 *   GET  /back               where Cloudflare sends the person after "Authorize"
 *   POST /telegram           what Telegram tells our bot
 *   POST /api/new-bot        prepare Telegram's window for creating a bot
 *   POST /api/bot-token      get the token of the bot that this person has just created
 *   POST /api/maker          the username of this master bot, for the profile of a new bot
 *   POST /api/sign-in        what the page needs for the link to Cloudflare's "Authorize" page
 *   POST /api/letter         has the person come back from Cloudflare, or created a bot? See mailbox.js
 *   POST /api/letter-done    the page has used it: forget it, and take the button out of the chat
 *   any  /api/cloudflare/…   the relay to Cloudflare, see relay.js
 *   any  /api/bot?at=…       the relay to an installed bot
 */

import { mailbox } from './mailbox.js';
import { wordsFor } from './page/language.js';
import { POLICY, VERSION } from './page/privacy.js';
import { readInitData, readNote, writeNote } from './proof.js';
import { refuse, toBot, toCloudflare } from './relay.js';

/** How long a person has to go on after creating a bot, or after pressing "Authorize", in seconds: one hour. */
const NOTE_SECONDS = 60 * 60;

/** The updates that we want from Telegram. News about a bot that was created through us also comes as a message. */
export const UPDATES = ['message'];

/**
 * What our page may do. The browser enforces this, even if somebody managed to slip foreign code into the page:
 * code only from us and from Telegram, and calls only to us, Telegram and Cloudflare's sign-in.
 */
const PAGE_RULES = [
  'default-src \'none\'',
  'script-src \'self\' https://telegram.org',
  'style-src \'self\'',
  'connect-src \'self\' https://api.telegram.org https://dash.cloudflare.com',
  // Only Telegram's own web version may show our page inside another page.
  'frame-ancestors https://web.telegram.org',
  'base-uri \'none\'',
  'form-action \'none\'',
].join('; ');

/** What the page may ask the letter box for. */
const LETTERS = ['sign-in', 'bot'];

const json = (value) => Response.json(value, { headers: { 'Cache-Control': 'no-store' } });

/** Make a text safe to put into a web page: characters with a special meaning there are written differently. */
const escape = (text) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/**
 * A simple page for a normal browser, outside Telegram. It runs no code at all, so its rule allows nothing but our own style
 * sheet.
 * @param {string} language for example "en"
 * @param {string} title a plain text
 * @param {string} content safe HTML: everything in it that isn't ours has been through `escape`
 */
const plainPage = (language, title, content, look = '') => new Response(`<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${escape(title)} · Open-Source Bots</title><link rel="stylesheet" href="/page/page.css"><main class="${look}"><h1>${escape(title)}</h1>${content}</main></html>`, {
  headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': 'default-src \'none\'; style-src \'self\'',
    'Cache-Control': 'no-store',
    // An address of ours can contain a code, see `comeBack`. So it isn't passed on to the next page.
    'Referrer-Policy': 'no-referrer',
  },
});

/** One line of the policy as HTML. Web addresses in it become links; a full stop after an address isn't part of it. */
const policyLine = (line) => `<li>${escape(line).replace(/https:\/\/[^\s]+[^\s.]/g, (address) => `<a href="${address}">${address}</a>`)}</li>`;

/** The privacy policy, in the language of `words`. */
function policyPage({ language, t }) {
  const parts = POLICY.map(({ title, lines }) => `<h2>${escape(t(title))}</h2><ul>${lines.map((line) => policyLine(t(line))).join('')}</ul>`);
  return plainPage(language, t('Privacy policy'), `<p class="hint">${escape(t('Open-Source Bots, version of {day}', { day: t(VERSION) }))}</p>`
    + `<div id="record">${parts.join('')}</div>`);
}

/**
 * The words for somebody who visits us with a normal browser. We don't know who that is, but every browser says which languages its person
 * prefers, for example "it-IT,it;q=0.9,en;q=0.8". The first one counts. A link of ours can also name the language itself, with "?lang=it".
 */
const wordsOf = (request, url) => wordsFor(url.searchParams.get('lang') ?? request.headers.get('Accept-Language')?.split(/[,;]/)[0].trim());

/**
 * @param {Record<string, { type: string, text: string }>} files the page's files by address, for example "/page/page.js"
 * @param {typeof fetch} [send] makes web requests; only tests change it
 */
export function createServer(files, send = (...call) => fetch(...call)) {
  /** Call Telegram as BotShelf. */
  async function telegram(env, method, parameters) {
    const response = await send(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parameters),
    });
    const { ok, result, description } = await response.json();
    // The address contains our token, so it must not be part of the message. Telegram's description is harmless.
    if (!ok) throw new Error(`Telegram refused ${method}: ${description}`);
    return result;
  }

  /** Send a message with one button that opens our page. `parameters` are added to the page's address. */
  const sendButton = (env, origin, person, text, button, parameters = {}) => telegram(env, 'sendMessage', {
    chat_id: person,
    text,
    reply_markup: { inline_keyboard: [[{ text: button, web_app: { url: `${origin}/?${new URLSearchParams(parameters)}` } }]] },
  });

  /**
   * Tell the page something that it is waiting for.
   *
   * It goes two ways: into the letter box, where the open page finds it at once, and into the chat, behind a button. The
   * button is for people who have closed the page. When the page has used the letter, it takes the button away again.
   *
   * `text` is already in the person's language, and `t` translates the button.
   */
  async function deliver(env, origin, person, kind, letter, text, t) {
    const message = await sendButton(env, origin, person, text, t('Continue'), letter).catch(() => null);
    await mailbox(env, person, kind, 'PUT', { ...letter, message: message?.message_id });
  }

  // --- What Telegram tells our bot -----------------------------------------------------------------------

  async function hear(request, env, origin) {
    // At setup, Telegram was given a secret, and it sends that secret along. Nobody else knows it.
    if (!env.WEBHOOK_SECRET || request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.WEBHOOK_SECRET) {
      return new Response('refused', { status: 403 });
    }
    const { message } = await request.json();
    const { language, t } = wordsFor(message?.from?.language_code);
    if (message?.managed_bot_created) {
      // The person has just created a bot through us. We write down for ourselves whose bot it is, in a signed note
      // inside the button, because we have no database.
      const { bot } = message.managed_bot_created;
      const note = await writeNote('bot', [bot.id, message.from.id], NOTE_SECONDS, env.BOT_TOKEN);
      await deliver(env, origin, message.from.id, 'bot', { note },
        t('@{username} is yours. It can\'t do anything yet.', { username: bot.username }), t);
    } else if (message?.chat.type === 'private' && message.text?.startsWith('/privacy')) {
      // The address is written out, so that it can also be copied, for example for BotFather.
      await telegram(env, 'sendMessage', { chat_id: message.chat.id, text: t('What happens to your data: {address}', {
        // Without a language in the address, the policy follows the browser. For English that is good enough, and the address stays short.
        address: `${origin}/privacy${language === 'en' ? '' : `?lang=${language}`}`,
      }) });
    } else if (message?.chat.type === 'private') {
      await sendButton(env, origin, message.chat.id, t('Pick a bot, and get your own private copy of it.'), t('Open Bot Shelf'));
    }
    return new Response('OK');
  }

  // --- The way back from Cloudflare ---------------------------------------------------------------------------

  /**
   * After "Authorize", Cloudflare sends the person's browser here, with a short code in the address.
   *
   * The browser isn't Telegram, so the page that waits for the code can't see it. We pass the code on. That is safe: the
   * code is worth nothing without a random text that never left the page (see page/access.js).
   */
  async function comeBack(url, env, origin, { language, t }) {
    const state = url.searchParams.get('state');
    // The note in "state" was written for one person. So nobody can send a stranger's code into someone else's chat.
    const [person] = await readNote('sign-in', state, env.BOT_TOKEN) ?? [];
    let title = t('This link has expired');
    let text = t('Please go back to Telegram and start again.');
    if (person && url.searchParams.get('code')) {
      await deliver(env, origin, person, 'sign-in', { code: url.searchParams.get('code'), state }, t('Cloudflare said yes.'), t);
      title = t('Done');
      text = t('Go back to Telegram. The page there goes on by itself.');
    } else if (person) {
      await mailbox(env, person, 'sign-in', 'PUT', { refused: true, state });
      title = t('Nothing has changed');
      text = t('You didn\'t allow it. You can go back to Telegram.');
    }
    return plainPage(language, title, `<p>${escape(text)}</p><a class="button" href="https://t.me/${escape(env.BOT_USERNAME)}">${escape(t('Back to Telegram'))}</a>`, 'middle');
  }

  // --- What our page asks for -----------------------------------------------------------------------------------

  async function api(request, url, env) {
    const person = await readInitData(request.headers.get('X-Telegram-Init-Data'), env.BOT_TOKEN);
    if (!person) return refuse('Please close this page and open it again from the chat.');

    if (url.pathname.startsWith('/api/cloudflare/')) {
      return toCloudflare(request, url.pathname.slice('/api/cloudflare'.length), url.search, send);
    }
    if (url.pathname === '/api/bot') return toBot(request, url.searchParams.get('at') ?? '', send);
    if (request.method !== 'POST') return refuse('There is nothing here.');

    if (url.pathname === '/api/new-bot') {
      const { name, username } = await request.json();
      // A letter about an earlier bot may still be there. The page must not mistake it for the new one.
      await mailbox(env, person.id, 'bot', 'DELETE');
      // Telegram keeps the button for this one person, and the page opens it by its number.
      const { id } = await telegram(env, 'savePreparedKeyboardButton', {
        user_id: person.id,
        button: { text: 'Create', request_managed_bot: { request_id: 1, suggested_name: name, suggested_username: username } },
      });
      return json({ id });
    }
    if (url.pathname === '/api/bot-token') {
      const { note } = await request.json();
      const [bot, owner] = await readNote('bot', note, env.BOT_TOKEN) ?? [];
      // The note alone isn't enough: somebody could have forwarded it. The person must be the one it was written for.
      if (!bot || owner !== person.id) return refuse('This button has expired. Please create the bot again.');
      return json({ token: await telegram(env, 'getManagedBotToken', { user_id: bot }) });
    }
    if (url.pathname === '/api/letter') {
      const { kind } = await request.json();
      return json({ letter: LETTERS.includes(kind) ? await mailbox(env, person.id, kind, 'GET') : null });
    }
    if (url.pathname === '/api/letter-done') {
      const { kind } = await request.json();
      const letter = LETTERS.includes(kind) ? await mailbox(env, person.id, kind, 'DELETE') : null;
      // The button in the chat has done its duty. If it can't be deleted, it does no harm: it opens the page.
      if (letter?.message) await telegram(env, 'deleteMessage', { chat_id: person.id, message_id: letter.message }).catch(() => {});
      return json({});
    }
    if (url.pathname === '/api/maker') return json({ username: env.BOT_USERNAME });
    if (url.pathname === '/api/sign-in') {
      return json({
        clientId: env.OAUTH_CLIENT_ID,
        state: await writeNote('sign-in', [person.id], NOTE_SECONDS, env.BOT_TOKEN),
      });
    }
    return refuse('There is nothing here.');
  }

  return {
    /** Cloudflare calls this for every request. `env` holds our token and our settings. */
    async fetch(request, env) {
      const url = new URL(request.url);
      try {
        if (url.pathname === '/telegram' && request.method === 'POST') return await hear(request, env, url.origin);
        if (url.pathname === '/version') return new Response(env.VERSION, { headers: { 'Cache-Control': 'no-store' } });
        if (url.pathname === '/privacy') return policyPage(wordsOf(request, url));
        if (url.pathname === '/back') return await comeBack(url, env, url.origin, wordsOf(request, url));
        if (url.pathname.startsWith('/api/')) return await api(request, url, env);
      } catch (error) {
        // Our messages contain no tokens. "error" itself could, for example inside an address, so only the text of
        // errors that we made ourselves is shown.
        const known = error.message?.startsWith('Telegram refused');
        return refuse(known ? error.message : 'Something went wrong. Please try again.');
      }
      const file = files[url.pathname === '/' ? '/page/index.html' : url.pathname];
      if (!file) return new Response('There is nothing here.', { status: 404 });
      return new Response(file.text, {
        headers: {
          'Content-Type': `${file.type}; charset=utf-8`,
          'Content-Security-Policy': PAGE_RULES,
          'Cache-Control': 'no-cache', // ask again each time, so that a new version arrives at once
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    },
  };
}
