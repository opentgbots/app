/**
 * The steps of an install, an update and a removal, shared by the experiment with the real bot (exp1b) and
 * the automatic tests (exp1c). They follow "Install, update and removal rules" in the plan.
 */

import { createHash, randomBytes } from 'node:crypto';
import { packageBot, packageCleanup } from './package.mjs';
import { hide } from './tokens.mjs';
import { sleep, waitFor } from './workers.mjs';

/** A random text of 43 letters, digits, - and _. Too long to guess, and allowed in links and headers. */
function randomCode(label) {
  const code = randomBytes(32).toString('base64url');
  hide(code, label);
  return code;
}

/** Make the bot's database and its two tables. Repeating this changes nothing. */
export async function prepareDatabase(w, name) {
  const database = await w.ensureDatabase(name);
  // `id = 1` is the only row this table can ever hold: a bot has one owner.
  await w.sql(database.uuid, `
    CREATE TABLE IF NOT EXISTS otb_access (
      id INTEGER PRIMARY KEY CHECK (id = 1), owner_id INTEGER, code_fingerprint TEXT, code_expires INTEGER);
    CREATE TABLE IF NOT EXISTS otb_kv (key TEXT PRIMARY KEY, value TEXT);
    INSERT OR IGNORE INTO otb_access (id) VALUES (1);`);
  return database;
}

/**
 * Upload the first version with everything it needs.
 * @returns {Promise<{ version: object, webhookSecret: string }>}
 */
export async function installFirstVersion(w, name, databaseId, botToken) {
  // Telegram will send this secret with every message, so the bot can tell Telegram from anyone else.
  const webhookSecret = randomCode('webhook secret');
  const version = await w.uploadVersion(name, 'start.js', packageBot('v1'), [
    { type: 'd1', name: 'DB', id: databaseId },
    // "secret_text" is stored encrypted. Nobody can read it back, not even with the Cloudflare token.
    { type: 'secret_text', name: 'BOT_TOKEN', text: botToken },
    { type: 'secret_text', name: 'WEBHOOK_SECRET', text: webhookSecret },
  ]);
  return { version, webhookSecret };
}

/** Upload a new version that takes over the secrets and the database of the previous one. */
export function updateTo(w, name, botVersion) {
  return w.uploadVersion(name, 'start.js', packageBot(botVersion),
    ['DB', 'BOT_TOKEN', 'WEBHOOK_SECRET'].map((binding) => ({ type: 'inherit', name: binding })));
}

/** Wait until the public address answers with this version of the bot. */
export const waitForVersion = (url, botVersion, limitMs) =>
  waitFor(url, (status, body) => body === `OpenTgBots test bot ${botVersion}`, limitMs);

/**
 * Make a new owner link code. Only its fingerprint goes to the database; the code itself stays here.
 *
 * @param {number} seconds how long the link works
 */
export async function newOwnerCode(w, databaseId, seconds) {
  const code = randomCode('owner code');
  const fingerprint = createHash('sha256').update(code).digest('hex');
  await w.sql(databaseId, 'UPDATE otb_access SET code_fingerprint = ?, code_expires = ? WHERE id = 1',
    [fingerprint, Math.floor(Date.now() / 1000) + seconds]);
  return code;
}

/**
 * Replace the bot by the cleanup program, and let that disconnect the bot from Telegram.
 * @returns {Promise<{ disconnected: boolean, reason?: string, seconds: number }>}
 */
export async function disconnect(w, name, url) {
  const cleanupCode = randomCode('cleanup code');
  await w.uploadVersion(name, 'cleanup.js', packageCleanup(), [
    { type: 'inherit', name: 'BOT_TOKEN' },
    { type: 'secret_text', name: 'CLEANUP_CODE', text: cleanupCode },
  ]);
  const started = Date.now();
  let last = 'no answer';
  // For a moment, the old bot may still answer at this address. It refuses our call, so we ask again.
  while (Date.now() - started < 60_000) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'X-Cleanup-Code': cleanupCode, 'User-Agent': 'otb-experiment/1.0' },
    });
    const text = await response.text();
    if (response.ok && text.startsWith('{')) {
      return { ...JSON.parse(text), seconds: Math.round((Date.now() - started) / 1000) };
    }
    last = `${response.status} ${text.slice(0, 100)}`;
    await sleep(1000);
  }
  return { disconnected: false, reason: `the cleanup program didn't answer (${last})`, seconds: 60 };
}
