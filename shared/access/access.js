/**
 * The access check: decides who is writing before any code of the bot runs.
 *
 * A bot's name on Telegram is public, so strangers will find it. The bot belongs to the first person who
 * opens its one-time owner link; everyone else is refused.
 *
 * This file knows nothing about where the data is kept. It gets a `store` with two functions:
 *   claim(personId, codeFingerprint, now)  make this person the owner if the code is right; true if it worked
 *   read()                                 { ownerId, codeFingerprint }, each null if there is none
 * d1-store.js is the one for Cloudflare. A bot that works in groups needs some more functions, see groups.js.
 */

import { checkGroup } from './groups.js';

/**
 * The first letters of every owner code. They let the access check recognise its own codes, so a bot can
 * use other /start texts for itself.
 */
const PREFIX = 'otb-';

/** Exactly the message that Telegram sends when someone opens an owner link. */
const OWNER_LINK_MESSAGE = /^\/start (otb-[A-Za-z0-9_-]{43})$/;

/**
 * Make a new random owner code. The installer calls this; the code goes into the link and nowhere else.
 *
 * It has 32 random bytes (256 bits), far too many to guess. Written with 64 different characters, that is 43
 * characters. With the prefix it is 47 long, and Telegram allows 64 in a link.
 */
export function newOwnerCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(32)); // random numbers that are safe for secrets
  // btoa writes bytes as "base64" text. That uses +, / and =, which have a meaning in links, so they are
  // replaced or removed.
  const text = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  return PREFIX + text;
}

/** The link that makes someone the owner. Telegram then sends the bot the text "/start CODE". */
export const ownerLink = (botUsername, code) => `https://t.me/${botUsername}?start=${code}`;

/**
 * The fingerprint (SHA-256) of a text. It is easy to compute, but can't be turned back into the text. The
 * database holds only the fingerprint of the owner code, so reading the database doesn't reveal the code.
 */
export async function fingerprint(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Find the person and the chat of an update. This knows the three kinds of updates that a private chat has; for
 * all others it returns nothing. A button press belongs to the chat of its message.
 */
function personAndChat(update) {
  if (update.callback_query) return { person: update.callback_query.from, chat: update.callback_query.message?.chat };
  const message = update.message ?? update.edited_message;
  return { person: message?.from, chat: message?.chat };
}

/**
 * Decide who sent an update.
 *
 * The results:
 *   owner     let the bot handle it
 *   claimed   this person has just become the owner; let the bot greet them
 *   expired   the code is right, but the link is too old
 *   stranger  someone else wrote a message
 *   ignored   nothing to answer: a group, a channel, an unknown kind of update, or a stranger's button press
 * Only for a bot that works in groups, see groups.js:
 *   member    somebody in a group that is open; let the bot handle it
 *   unwanted  a stranger has added the bot to a group; it should leave
 *
 * @param {object} update what Telegram sent
 * @param {{ claim: Function, read: Function }} store
 * @param {number} [now] the time in seconds; only tests set it
 * @param {number | null} [botId] the bot's own Telegram number if it works in groups, or null if groups are none of its business
 * @returns {Promise<{ who: string, update: object, group: object | null }>} `update` is the same as before, but without the owner code.
 *   `group` is explained in groups.js; in a private chat it is null
 */
export async function checkAccess(update, store, now = Math.floor(Date.now() / 1000), botId = null) {
  const { person, chat } = personAndChat(update);
  if (!person || chat?.type !== 'private') {
    // In a private chat, exactly one person can write. In a group, others would read the owner's answers. So a bot must ask for groups.
    if (botId === null) return { who: 'ignored', update, group: null };
    const { ownerId } = await store.read();
    return { update, ...await checkGroup(update, store, { ownerId, botId, now }) };
  }

  const code = update.message?.text?.match(OWNER_LINK_MESSAGE)?.[1];
  const codeFingerprint = code ? await fingerprint(code) : null;
  // The code is our business. The bot sees a plain "/start", as if the person had pressed Start.
  const clean = code ? { ...update, message: { ...update.message, text: '/start' } } : update;

  if (code && (await store.claim(person.id, codeFingerprint, now))) return { who: 'claimed', update: clean, group: null };

  const access = await store.read();
  // The first part matters: as long as nobody owns the bot, nobody may count as the owner.
  if (access.ownerId !== null && access.ownerId === person.id) return { who: 'owner', update: clean, group: null };
  if (!update.message) return { who: 'ignored', update: clean, group: null };
  // Someone with the right code who comes too late gets a helpful answer instead of a plain refusal.
  if (code && access.codeFingerprint === codeFingerprint) return { who: 'expired', update: clean, group: null };
  return { who: 'stranger', update: clean, group: null };
}
