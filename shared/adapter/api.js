/**
 * `api`: calls any function of Telegram's Bot API, as on Telegram Serverless.
 *
 * What it must do: https://core.telegram.org/bots/serverless#the-bot-api
 */

import { toBody } from './files.js';

/** Telegram refused a call. The bot can catch this error and look at its fields. */
export class BotApiError extends Error {
  /**
   * @param {string} method which function failed, for example "sendMessage"
   * @param {{ error_code: number, description: string, parameters?: object }} answer what Telegram said
   */
  constructor(method, answer) {
    super(`Telegram refused ${method}: ${answer.error_code} ${answer.description}`);
    this.name = 'BotApiError';
    this.method = method;
    this.code = answer.error_code; // for example 400 for a wrong request, 429 for too many of them
    this.description = answer.description;
    this.parameters = answer.parameters ?? {}; // for example { retry_after: 5 }, in seconds
  }
}

/** Calls that would cut the connection between Telegram and the bot. Only the installer may do that. */
const NOT_FOR_BOTS = new Set(['setwebhook', 'deletewebhook', 'getupdates', 'logout', 'close']);

/** Telegram Serverless has these helpers for receiving files; the adapter doesn't have them yet. */
const NOT_YET = new Set(['getFileContent', 'getFileStream']);

/**
 * Make an `api` object.
 *
 * @param {() => string} getToken gives the bot token. It is a function because the token is only needed, and
 *   on Cloudflare only certain to be there, at the moment of a call
 * @param {typeof fetch} send the function that makes web requests
 */
export function createApi(getToken, send) {
  /** Make one call and return Telegram's result. */
  async function call(method, parameters = {}) {
    // Telegram doesn't care about capital letters in names, so we must not either.
    if (NOT_FOR_BOTS.has(method.toLowerCase())) throw new Error(`A bot can't call ${method}: it would disconnect the bot`);
    if (NOT_YET.has(method)) throw new Error(`${method} doesn't work yet: bots can send files, but not receive them`);

    // This happens before the `try`, so that a mistake in the parameters isn't reported as a missing connection.
    const { body, headers } = toBody(parameters);
    let answer;
    try {
      const response = await send(`https://api.telegram.org/bot${getToken()}/${method}`, {
        method: 'POST',
        headers,
        body,
      });
      answer = await response.json();
    } catch {
      // The address contains the bot token, and the original error may contain the address. So we throw a
      // new error and don't pass on the old one.
      throw new Error(`Telegram could not be reached for ${method}`);
    }
    if (!answer.ok) throw new BotApiError(method, answer);
    return answer.result;
  }

  // A Proxy is an object that makes up its properties on request. Asking it for `sendMessage` gives a function
  // that calls Telegram's function of that name, so we don't have to list Telegram's 100+ functions, and new
  // ones work without an update.
  return new Proxy({}, {
    get(_, name) {
      // JavaScript itself asks objects for a few special names. `then` is one: it would take `api` for an
      // unfinished task and wait for it. Real names of Telegram contain only letters.
      if (typeof name !== 'string' || name === 'then' || !/^[A-Za-z]+$/.test(name)) return undefined;
      return (parameters) => call(name, parameters);
    },
  });
}
