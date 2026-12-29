/**
 * Keeps the owner, the owner code and the open groups in the bot's Cloudflare database (D1).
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
 * The tables for groups. Every bot gets them, but they stay empty if it doesn't work in groups. So a later version of the bot can start
 * with groups without any special step.
 */
export const GROUPS_TABLE = `
  CREATE TABLE IF NOT EXISTS otb_groups (
    id INTEGER PRIMARY KEY,           -- our number for the group: Telegram's first one. It never changes
    chat_id INTEGER NOT NULL UNIQUE,  -- Telegram's number now. It changes when the group becomes a supergroup
    chat_instance TEXT,               -- Telegram's other name for the group, which comes with button presses. NULL if not known yet
    open INTEGER NOT NULL             -- 1 if the owner added the bot, 0 after the bot has left
  );
  CREATE TABLE IF NOT EXISTS otb_people (
    person_id INTEGER NOT NULL,       -- the Telegram number of somebody who has used the bot in a group that is open
    group_id INTEGER NOT NULL,        -- otb_groups.id
    PRIMARY KEY (person_id, group_id)
  );`;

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

  // --- Groups, see groups.js -----------------------------------------------------------------------

  /** The open group with this Telegram number, as { id, chat_id, chat_instance }, or null. */
  findGroup: (chatId) => database.prepare('SELECT id, chat_id, chat_instance FROM otb_groups WHERE chat_id = ?1 AND open = 1')
    .bind(chatId).first(),

  /** The open group that Telegram means by this `chat_instance`, or null. */
  findInstance: (instance) => database.prepare('SELECT id, chat_id, chat_instance FROM otb_groups WHERE chat_instance = ?1 AND open = 1')
    .bind(instance).first(),

  /** Write down which `chat_instance` stands for a group. */
  async learnInstance(groupId, instance) {
    await database.prepare('UPDATE otb_groups SET chat_instance = ?2 WHERE id = ?1').bind(groupId, instance).run();
  },

  /**
   * Open a group, and return it. If the bot was there before, the group keeps our number, so the bot finds what it had stored for it.
   */
  openGroup: (chatId) => database.prepare(`
    INSERT INTO otb_groups (id, chat_id, open) VALUES (?1, ?1, 1)
    ON CONFLICT (chat_id) DO UPDATE SET open = 1 RETURNING id, chat_id, chat_instance`).bind(chatId).first(),

  /** Close a group, and forget who used the bot there. A group that we don't know stays unknown. */
  async closeGroup(chatId) {
    await database.batch([
      database.prepare('DELETE FROM otb_people WHERE group_id IN (SELECT id FROM otb_groups WHERE chat_id = ?1)').bind(chatId),
      database.prepare('UPDATE otb_groups SET open = 0 WHERE chat_id = ?1').bind(chatId),
    ]);
  },

  /**
   * A group has a new number at Telegram. Its `chat_instance` changes as well. "OR IGNORE" leaves everything as it is if the new number is
   * already there.
   */
  async moveGroup(from, to) {
    await database.prepare('UPDATE OR IGNORE otb_groups SET chat_id = ?2, chat_instance = NULL WHERE chat_id = ?1').bind(from, to).run();
  },

  /** Remember that this person uses the bot in this group. */
  async remember(groupId, personId) {
    await database.prepare('INSERT OR IGNORE INTO otb_people (person_id, group_id) VALUES (?1, ?2)').bind(personId, groupId).run();
  },

  /** This person has left the group. */
  async forget(groupId, personId) {
    await database.prepare('DELETE FROM otb_people WHERE person_id = ?1 AND group_id = ?2').bind(personId, groupId).run();
  },

  /** Has this person used the bot in any group that is open? */
  async knows(personId) {
    return await database.prepare('SELECT 1 FROM otb_people WHERE person_id = ?1 LIMIT 1').bind(personId).first() !== null;
  },
});
