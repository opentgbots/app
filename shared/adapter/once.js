/**
 * Makes sure that the bot handles every message only once.
 *
 * Telegram waits for an "OK" after each message and sends the message again if none comes. Usually that is
 * good. But if Cloudflare stops the bot halfway, for example because it computed for too long, the bot may
 * already have saved something. Handling the message again would save it twice.
 *
 * So we write down the number of each message before the bot starts on it.
 */

/** The table. The installer runs this; repeating it changes nothing. */
export const UPDATES_TABLE = `
  CREATE TABLE IF NOT EXISTS otb_updates (
    update_id INTEGER PRIMARY KEY,  -- Telegram's number for the message or button press
    seen_at INTEGER NOT NULL        -- when the bot started on it, in seconds since 1970
  );
  CREATE INDEX IF NOT EXISTS otb_updates_seen ON otb_updates (seen_at);`;

/** Telegram keeps an undelivered message for 24 hours. We remember the numbers for twice as long. */
const REMEMBER = 2 * 24 * 60 * 60; // seconds

/**
 * Write down that the bot is about to start on this update.
 *
 * @param {D1Database} database Cloudflare's connection to the bot's database
 * @param {number} updateId Telegram's number
 * @param {number} [now] the time in seconds; only tests set it
 * @returns {Promise<boolean>} true the first time, false if the number was already there
 */
export async function isFirstTime(database, updateId, now = Math.floor(Date.now() / 1000)) {
  const [, inserted] = await database.batch([
    // Forget old numbers, so that the table stays small.
    database.prepare('DELETE FROM otb_updates WHERE seen_at < ?1').bind(now - REMEMBER),
    // "OR IGNORE" does nothing if the number exists, and RETURNING gives back only rows that were written.
    // It is one statement, so even if the same message arrives twice at once, only one of them is the first.
    database.prepare('INSERT OR IGNORE INTO otb_updates (update_id, seen_at) VALUES (?1, ?2) RETURNING update_id')
      .bind(updateId, now),
  ]);
  return inserted.results.length === 1;
}
