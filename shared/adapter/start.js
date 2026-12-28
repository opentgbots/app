/**
 * The program that Cloudflare runs. It receives everything Telegram sends, checks who is writing, and only
 * then calls the bot.
 *
 * The installer adds a small generated file that connects this to a bot, like this:
 *
 *   import { createStart } from './otb/adapter/start.js';   // must come first, see network.js
 *   import message from './tgcloud/handlers/message.js';
 *   export default createStart({ message }, 'hello-world 1.0.0');
 */

import { realFetch } from './network.js';
import { checkAccess, fingerprint } from '../access/access.js';
import { accessStore } from '../access/d1-store.js';
import { createApi } from './api.js';
import { isFirstTime } from './once.js';

/** What the shared code itself says to people. */
export const REPLIES = {
  expired: 'This link has expired. Ask for a new one where you installed this bot.',
  stranger: 'This is not your bot.',
  failed: 'Sorry, something went wrong. Please try again.',
  repeated: 'I may not have finished with your last message. Please check before you send it again.',
};

/**
 * Does this request really come from Telegram? At install, Telegram was given a secret, and it sends that
 * secret with every request.
 */
async function isFromTelegram(request, secret) {
  // A missing secret would mean a broken install. Without this line, a request without a secret would then
  // look right, and anybody could play Telegram.
  if (!secret) return false;
  const given = request.headers.get('X-Telegram-Bot-Api-Secret-Token') ?? '';
  // Comparing two texts takes a little longer the more they have in common, and that time could give the
  // secret away. The fingerprints of two texts have nothing in common unless the texts are the same.
  return (await fingerprint(given)) === (await fingerprint(secret));
}

/**
 * Make the program for one bot.
 *
 * @param {Record<string, Function>} handlers the bot's functions by kind of update, for example { message }
 * @param {string} label the bot's id and version. The installer reads it to see which version is running
 * @param {typeof fetch} [send] makes web requests; only tests change it
 * @returns {{ fetch: (request: Request, env: object) => Promise<Response>}} what Cloudflare expects
 */
export function createStart(handlers, label, send = realFetch) {
  return {
    /** Cloudflare calls this for every request. `env` holds the bot token, the secret and the database. */
    async fetch(request, env) {
      // A visit from a browser, or from the installer.
      if (request.method !== 'POST') return new Response(`OpenTgBots: ${label}`);
      if (!(await isFromTelegram(request, env.WEBHOOK_SECRET))) return new Response('refused', { status: 403 });

      const api = createApi(() => env.BOT_TOKEN, send);
      // If the database fails here, the error reaches Cloudflare, which answers with status 500. Telegram then
      // sends the same update again later. That is safe, because the bot hasn't done anything yet.
      const { who, update } = await checkAccess(await request.json(), accessStore(env.DB));

      if (who === 'owner' || who === 'claimed') {
        // If this fails, Telegram sends the update again, which is still safe: the bot hasn't started.
        if (!(await isFirstTime(env.DB, update.update_id))) {
          // The first attempt was cut off, or its "OK" got lost on the way. We can't tell which, so the bot
          // doesn't run again, and the owner is asked to look. Our "OK" ends the repeating.
          await tell(api, chatOf(update), REPLIES.repeated);
          return new Response('repeated');
        }
        await runBot(handlers, update, api);
      } else if (REPLIES[who]) {
        await tell(api, chatOf(update), REPLIES[who]);
      }
      // Telegram only looks at the status, 200. The word helps when testing.
      return new Response(who);
    },
  };
}

/** The chat an update belongs to. For a button press, that is the chat of its message. */
const chatOf = (update) => (update.message ?? update.edited_message ?? update.callback_query.message).chat;

/** Send a short text. If that fails, for example because the person has blocked the bot, nothing is lost. */
const tell = (api, chat, text) => api.sendMessage({ chat_id: chat.id, text }).catch(() => {});

/** Pass an update on to the matching function of the bot, and tell the owner if it fails. */
async function runBot(handlers, update, api) {
  // An update holds its number (update_id) and one more field, whose name says what happened.
  const type = Object.keys(handlers).find((name) => update[name]);
  if (!type) return; // the bot doesn't handle this kind of update
  try {
    await handlers[type](update[type], { update });
  } catch (error) {
    // Cloudflare can show this to a developer who is watching. It isn't stored, because the installer
    // switches the logs off.
    console.error(error);
    // We don't pass the error on. Telegram would send the update again, and the bot would repeat whatever it
    // had already done, such as counting an expense twice.
    await tell(api, chatOf(update), REPLIES.failed);
  }
}
