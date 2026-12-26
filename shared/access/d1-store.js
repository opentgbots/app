/**
 * Keeps the owner and the owner code in the bot's Cloudflare database (D1).
 *
 * The bot uses `accessStore`. The installer sends the SQL texts below through Cloudflare's web interface,
 * because it doesn't run inside the bot.
 */

/**
 * The table, with one row. `id = 1` is the only row it can ever hold, because a bot has one owner. Running
 * this again changes nothing, so an interrupted install can simply start over.
 */
export const ACCESS_TABLE = `
  CREATE TABLE IF NOT EXISTS otb_access (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    owner_id INTEGER,       -- the owner's Telegram number, or NULL as long as nobody owns the bot
    code_fingerprint TEXT,  -- the fingerprint of the current owner code
    code_expires INTEGER    -- when the code stops working, in seconds since 1970
  );
  INSERT OR IGNORE INTO otb_access (id) VALUES (1);`;

/**
 * Save a new owner code. Values: ?1 its fingerprint, ?2 when it expires. It replaces the previous code, so
 * an older link stops working. Once the bot has an owner, this changes nothing.
 */
export const SAVE_CODE = `
  UPDATE otb_access SET code_fingerprint = ?1, code_expires = ?2 WHERE id = 1 AND owner_id IS NULL`;

/**
 * The store that access.js asks for.
 * @param {D1Database} database Cloudflare's connection to the bot's database
 */
export const accessStore = (database) => ({
  /**
   * Make someone the owner, if they have the right code.
   *
   * This one statement checks everything and uses up the code at the same moment: no owner yet, the right
   * code, not expired. The database runs statements one after the other, so if two people open the same link
   * at once, the second finds the code already gone.
   */
  async claim(personId, codeFingerprint, now) {
    const result = await database.prepare(`
      UPDATE otb_access SET owner_id = ?1, code_fingerprint = NULL, code_expires = NULL
      WHERE id = 1 AND owner_id IS NULL AND code_fingerprint = ?2 AND code_expires > ?3`)
      .bind(personId, codeFingerprint, now).run();
    // `changes` counts the rows that were really changed: 1 means that this person got the bot.
    return result.meta.changes === 1;
  },

  /** Who owns the bot, and which code is still open? */
  async read() {
    const row = await database.prepare('SELECT owner_id, code_fingerprint FROM otb_access WHERE id = 1').first();
    // Without a row the install isn't finished. Nobody is the owner then.
    return { ownerId: row?.owner_id ?? null, codeFingerprint: row?.code_fingerprint ?? null };
  },
});
