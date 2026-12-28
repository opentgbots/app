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

/** Telegram's servers. Calls go to /bot<token>/<method>, and files are fetched from /file/bot<token>/<path>. */
const TELEGRAM = 'https://api.telegram.org';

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
    // Telegram Serverless has this one as well, but the contract doesn't. Without this line, Telegram would answer "not found".
    if (method === 'getFileStream') throw new Error('The contract has no getFileStream. Use getFileContent instead');

    // This happens before the `try`, so that a mistake in the parameters isn't reported as a missing connection.
    const { body, headers } = toBody(parameters);
    let answer;
    try {
      const response = await send(`${TELEGRAM}/bot${getToken()}/${method}`, {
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

  /**
   * Fetch a file that somebody has sent to the bot. This is no function of the Bot API: Telegram Serverless adds it to its `api`,
   * and so do we. https://core.telegram.org/bots/serverless#files
   *
   * It takes two requests: getFile tells where the file is, and then we fetch it from there. The address contains the bot token.
   * So it is put together here, used here, and never handed to the bot. https://core.telegram.org/bots/api#getfile
   *
   * @param {string} fileId the `file_id` from a message
   * @returns {Promise<Uint8Array>} the whole file
   */
  async function getFileContent(fileId) {
    if (typeof fileId !== 'string' || fileId === '') throw new TypeError('getFileContent needs the file_id of a file, as a text');
    // Telegram refuses files of more than 20 MB here, with a BotApiError.
    const { file_path: path } = await call('getFile', { file_id: fileId });
    // The documentation calls the path optional, without saying when it is missing.
    if (!path) throw new Error('Telegram did not say where the file is');

    let response;
    let bytes;
    try {
      // The path looks like "photos/file_1.jpg". A sign such as "?" or "#" in it would cut the address short, so every part of the
      // path is encoded. The "/" between the parts stays.
      response = await send(`${TELEGRAM}/file/bot${getToken()}/${path.split('/').map(encodeURIComponent).join('/')}`);
      // This also belongs into the `try`, because the connection can still break while the file is arriving.
      if (response.ok) bytes = new Uint8Array(await response.arrayBuffer());
      else await response.body?.cancel(); // we don't need the rest, and Cloudflare allows only a few open connections
    } catch {
      // As above: the original error may contain the address, and with it the token.
      throw new Error('Telegram could not be reached for getFileContent');
    }
    if (!bytes) throw new BotApiError('getFileContent', { error_code: response.status, description: 'the file could not be fetched' });
    return bytes;
  }

  // A Proxy is an object that makes up its properties on request. Asking it for `sendMessage` gives a function
  // that calls Telegram's function of that name, so we don't have to list Telegram's 100+ functions, and new
  // ones work without an update.
  return new Proxy({}, {
    get(_, name) {
      // JavaScript itself asks objects for a few special names. `then` is one: it would take `api` for an
      // unfinished task and wait for it. Real names of Telegram contain only letters.
      if (typeof name !== 'string' || name === 'then' || !/^[A-Za-z]+$/.test(name)) return undefined;
      if (name === 'getFileContent') return getFileContent;
      return (parameters) => call(name, parameters);
    },
  });
}
