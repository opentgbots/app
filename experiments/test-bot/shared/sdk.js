/**
 * A tiny stand-in for Telegram Serverless' `sdk`, running on Cloudflare. It has only what the test bot
 * needs; the real adapter is written in phase 1.
 *
 * What the functions must do: https://core.telegram.org/bots/serverless
 */

// `env` holds this program's connections: the secret bot token (BOT_TOKEN) and the database (DB).
import { env } from 'cloudflare:workers';

/**
 * Call any Telegram function: api.sendMessage({...}), api.getMe(), and so on.
 *
 * A Proxy is an object that makes up its properties on request. Asking it for `sendMessage` gives a function
 * that calls Telegram's method of that name, so we don't have to list Telegram's 100+ methods.
 */
export const api = new Proxy({}, {
  get: (_, method) => async (parameters = {}) => {
    // Telegram's address contains the bot token, so it must never end up in an error message or a log.
    const response = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parameters),
    });
    const answer = await response.json();
    if (!answer.ok) throw new Error(`Telegram refused ${method}: ${answer.error_code} ${answer.description}`);
    return answer.result;
  },
});

/** Key-value storage: remembers a value under a name. It uses one table in the bot's database. */
export const kv = {
  /** Read a value, or null if there is none. */
  async get(key) {
    const row = await env.DB.prepare('SELECT value FROM otb_kv WHERE key = ?').bind(key).first();
    return row ? JSON.parse(row.value) : null;
  },

  /** Store a value, replacing any earlier one. */
  async set(key, value) {
    await env.DB.prepare(
      'INSERT INTO otb_kv (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2',
    ).bind(key, JSON.stringify(value)).run();
  },

  /**
   * Add to a number and return the new one. It is a single SQL statement on purpose: if two messages arrive
   * at once, the database handles them one after the other and no count is lost.
   */
  async incr(key, delta = 1) {
    const row = await env.DB.prepare(
      `INSERT INTO otb_kv (key, value) VALUES (?1, ?2)
       ON CONFLICT (key) DO UPDATE SET value = CAST(value AS INTEGER) + ?2 RETURNING value`,
    ).bind(key, delta).first();
    return Number(row.value);
  },
};
