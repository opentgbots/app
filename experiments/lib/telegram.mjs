/**
 * Calls to Telegram's Bot API with the test bot's token.
 * Reference: https://core.telegram.org/bots/api
 */

import { token } from './tokens.mjs';

/**
 * @param {string} method for example "setWebhook"
 * @param {object} [parameters]
 * @returns {Promise<any>} the `result` part of Telegram's answer
 */
export async function telegram(method, parameters = {}) {
  // The token is part of the address. Never print this address.
  const response = await fetch(`https://api.telegram.org/bot${token('TELEGRAM_BOT_TOKEN')}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(parameters),
  });
  const answer = await response.json();
  if (!answer.ok) throw new Error(`Telegram refused ${method}: ${answer.error_code} ${answer.description}`);
  return answer.result;
}
