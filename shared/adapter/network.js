/**
 * Takes the direct way to the internet away from the bot, and keeps it for the adapter.
 *
 * On Cloudflare, every piece of code can call `fetch`. A bot that did so would contact websites that its
 * label doesn't mention, and it wouldn't work on Telegram Serverless, where `fetch` must be imported. So we
 * keep the real one here and put a function in its place that only explains the problem.
 *
 * This catches mistakes. It isn't a wall against a dishonest bot; for that, a person reads the code of every
 * bot in the catalog.
 *
 * It works because start.js imports this file before the bot's own files are loaded.
 */

/** The real fetch. `bind` keeps it connected to the global object, which it needs to work. */
export const realFetch = globalThis.fetch.bind(globalThis);

globalThis.fetch = async () => {
  throw new Error('This bot tried to contact a website. Contract 1 allows only calls to Telegram, through `api`.');
};
