/**
 * The program that Cloudflare runs. It receives everything Telegram sends, checks who is writing, and only
 * then calls the bot.
 *
 * The installer adds a small generated file that connects this to a bot, like this:
 *
 *   import { createStart } from './otb/adapter/start.js';   // must come first, see network.js
 *   import message from './tgcloud/handlers/message.js';
 *   export default createStart({ message }, 'hello-world 1.0.0');
 *
 * For a bot that works in groups, the last line ends with `, { groups: true });`.
 */

import { realFetch } from './network.js';
import { checkAccess, fingerprint } from '../access/access.js';
import { accessStore } from '../access/d1-store.js';
import { BotApiError, createApi } from './api.js';
import { isFirstTime } from './once.js';

/** What the shared code itself says to people. */
export const REPLIES = {
  expired: 'This link has expired. Ask for a new one where you installed this bot.',
  stranger: 'This is not your bot.',
  failed: 'Sorry, something went wrong. Please try again.',
  repeated: 'I may not have finished with your last message. Please check before you send it again.',
  unwanted: 'I belong to somebody else, so I can\'t help here. Only my owner can add me to a group.',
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
 * Does Telegram still accept the bot's token? Only the bot itself can find out, because nobody else keeps the token.
 *
 * Telegram refuses a token after its owner has revoked it in BotFather, and also after the whole bot was deleted there. We can't tell
 * the two apart.
 *
 * @param {object} api
 * @returns {Promise<'accepted' | 'refused' | 'unknown'>} "unknown" if Telegram couldn't be reached or had another problem
 */
async function tokenState(api) {
  try {
    // Telegram recommends this call for testing a token. It changes nothing. https://core.telegram.org/bots/api#getme
    await api.getMe();
    return 'accepted';
  } catch (error) {
    // 401 means "unknown token". Telegram answers 404 if the token doesn't even have the right shape.
    return error instanceof BotApiError && [401, 404].includes(error.code) ? 'refused' : 'unknown';
  }
}

/**
 * Make the program for one bot.
 *
 * @param {Record<string, Function>} handlers the bot's functions by kind of update, for example { message }
 * @param {string} label the bot's id and version. The installer reads it to see which version is running
 * @param {object} [options]
 * @param {boolean} [options.groups] true if the bot works in groups. Without it, everything from groups is ignored
 * @param {typeof fetch} [options.send] makes web requests; only tests change it
 * @returns {{ fetch: (request: Request, env: object) => Promise<Response>}} what Cloudflare expects
 */
export function createStart(handlers, label, { groups = false, send = realFetch } = {}) {
  return {
    /** Cloudflare calls this for every request. `env` holds the bot token, the secret and the database. */
    async fetch(request, env) {
      const api = createApi(() => env.BOT_TOKEN, send);
      // A visit from a browser, or from the installer. The address /token also says whether the bot's token still works. It never says
      // the token itself, so everybody may ask.
      if (request.method !== 'POST') {
        const more = new URL(request.url).pathname === '/token' ? `, token ${await tokenState(api)}` : '';
        return new Response(`OpenTgBots: ${label}${more}`);
      }
      if (!(await isFromTelegram(request, env.WEBHOOK_SECRET))) return new Response('refused', { status: 403 });

      // If the database fails here, the error reaches Cloudflare, which answers with status 500. Telegram then
      // sends the same update again later. That is safe, because the bot hasn't done anything yet.
      // Every bot token begins with the bot's own number, which isn't secret.
      const botId = groups ? Number(env.BOT_TOKEN.split(':')[0]) : null;
      const { who, update, group } = await checkAccess(await request.json(), accessStore(env.DB), undefined, botId);

      if (['owner', 'claimed', 'member'].includes(who)) {
        // If this fails, Telegram sends the update again, which is still safe: the bot hasn't started.
        if (!(await isFirstTime(env.DB, update.update_id))) {
          // The first attempt was cut off, or its "OK" got lost on the way. We can't tell which, so the bot
          // doesn't run again, and the person is asked to look. Our "OK" ends the repeating.
          await tellPerson(api, update, group, REPLIES.repeated);
          return new Response('repeated');
        }
        await runBot(handlers, update, group, api);
      } else if (who === 'unwanted') {
        await tell(api, chatOf(update), REPLIES.unwanted);
        await api.leaveChat({ chat_id: chatOf(update).id }).catch(() => {}); // it fails if somebody has already removed the bot
      } else if (REPLIES[who]) {
        await tell(api, chatOf(update), REPLIES[who]);
      }
      // Telegram only looks at the status, 200. The word helps when testing.
      return new Response(who);
    },
  };
}

/** The chat an update belongs to. For a button press, that is the chat of its message, if Telegram tells it. */
const chatOf = (update) => (update.message ?? update.edited_message ?? update.callback_query?.message)?.chat;

/** Send a short text. If that fails, for example because the person has blocked the bot, nothing is lost. */
const tell = (api, chat, text) => api.sendMessage({ chat_id: chat.id, text }).catch(() => {});

/**
 * Tell something to the person who wrote or pressed, and to nobody else. In a group, that isn't always possible. Then we say nothing,
 * because the whole group shouldn't read about somebody's trouble.
 */
async function tellPerson(api, update, group, text) {
  const { callback_query: press, message = update.edited_message } = update;
  if (chatOf(update)?.type === 'private') {
    await tell(api, chatOf(update), text);
  } else if (press) {
    // Until this call, the button shows a clock. It fails if the bot has already made it, which is fine.
    await api.answerCallbackQuery({ callback_query_id: press.id }).catch(() => {});
    // "Ephemeral" is Telegram's word for a message that only one person sees. As an answer to a button it needs no chat.
    await api.sendMessage({ text, ephemeral_message_parameters: { callback_query_id: press.id } }).catch(() => {});
  } else if (message?.ephemeral_message_id !== undefined) {
    // The person's message was seen only by the bot, so Telegram allows an answer of the same kind.
    await api.sendMessage({
      chat_id: group.chat_id, text,
      ephemeral_message_parameters: { receiver_user_id: message.from.id },
      reply_parameters: { ephemeral_message_id: message.ephemeral_message_id },
    }).catch(() => {});
  }
}

/** Pass an update on to the matching function of the bot, and tell the person if it fails. */
async function runBot(handlers, update, group, api) {
  // An update holds its number (update_id) and one more field, whose name says what happened.
  const type = Object.keys(handlers).find((name) => update[name]);
  if (!type) return; // the bot doesn't handle this kind of update
  try {
    await handlers[type](update[type], { update, group });
  } catch (error) {
    // Cloudflare can show this to a developer who is watching. It isn't stored, because the installer
    // switches the logs off.
    console.error(error);
    // We don't pass the error on. Telegram would send the update again, and the bot would repeat whatever it
    // had already done, such as counting an expense twice.
    await tellPerson(api, update, group, REPLIES.failed);
  }
}
