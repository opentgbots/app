/**
 * The four calls to Telegram that an install needs.
 * Reference: https://core.telegram.org/bots/api
 *
 * A bot can't connect or disconnect itself: the adapter refuses these calls.
 */

import { InstallerError } from './errors.js';

/**
 * @param {string} token the bot token from BotFather
 * @param {typeof fetch} send makes web requests
 */
export function createTelegram(token, send) {
  // The token becomes part of a web address. A text with a space or a slash in it would lead somewhere else,
  // so anything that doesn't look like "123456:letters" stops here.
  if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) {
    throw new InstallerError('bot-token', 'This doesn\'t look like a bot token. Copy the whole token from BotFather.');
  }

  /** Make one call and return the `result` part of Telegram's answer. */
  async function call(method, parameters = {}) {
    let answer;
    try {
      const response = await send(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parameters),
      });
      answer = await response.json();
    } catch {
      // The original error may contain the address, and the address contains the token. So it isn't passed on.
      throw new InstallerError('offline', 'Telegram could not be reached. Check your internet connection and try again.');
    }
    if (answer.ok) return answer.result;
    // 401 means "unknown token"; Telegram answers 404 if the token doesn't even have the right shape.
    if ([401, 404].includes(answer.error_code)) {
      throw new InstallerError('bot-token', 'Telegram doesn\'t accept this bot token. Copy it again from BotFather.');
    }
    throw new InstallerError('telegram', `Telegram refused ${method}: ${answer.error_code} ${answer.description}`);
  }

  return {
    /** Who is this bot? The answer contains its username, which the owner link needs. */
    getMe: () => call('getMe'),
    /** Where does Telegram deliver this bot's messages? `url` is empty if the bot isn't connected. */
    getWebhookInfo: () => call('getWebhookInfo'),
    /** Tell Telegram where to deliver the messages. A "webhook" is simply that address. */
    setWebhook: (parameters) => call('setWebhook', parameters),
    /** Change what the bot may do, as its owner could in BotFather. Settings that aren't named stay as they are. */
    setMySettings: (parameters) => call('setMySettings', parameters),
  };
}
