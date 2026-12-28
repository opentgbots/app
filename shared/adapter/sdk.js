/**
 * What a bot gets when it writes `import { api, kv } from 'sdk'` and runs on Cloudflare.
 *
 * On Telegram Serverless, Telegram provides `sdk` itself. This file has the same names, so a bot doesn't
 * notice the difference. The list must match the newest one of SDK_NAMES in ../contract/bot-json.js; a test checks that.
 */

// `env` holds the connections of this program: the bot token (BOT_TOKEN) and the database (DB).
// 'cloudflare:workers' exists only on Cloudflare. All other files of the adapter also run in Node.
import { env } from 'cloudflare:workers';
import { createApi } from './api.js';
import { createKv } from './kv.js';
import { realFetch } from './network.js';

export { BotApiError } from './api.js';
export { InputFile } from './files.js';
export { KvError } from './kv.js';

export const api = createApi(() => env.BOT_TOKEN, realFetch);
export const kv = createKv(() => env.DB);
