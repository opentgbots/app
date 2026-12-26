/**
 * The access check: decides who is writing before any code of the bot runs.
 * This is a test version; the real one is written in phase 1.
 */

/** The fingerprint (SHA-256) of a text. It is easy to compute, but can't be turned back into the text. */
export async function fingerprint(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Find out who sent a message, and make them the owner if they arrive with a valid owner link.
 *
 * @param {D1Database} db the bot's database
 * @param {object} message a Telegram message
 * @returns {Promise<'owner' | 'claimed' | 'expired' | 'stranger' | 'not-private'>}
 */
export async function whoIsWriting(db, message) {
  // The test bot works only in a private chat, where exactly one person can write.
  if (message.chat.type !== 'private') return 'not-private';

  const now = Math.floor(Date.now() / 1000); // the time in seconds, like Telegram's own dates
  // Opening the link https://t.me/<bot>?start=CODE makes Telegram send the text "/start CODE".
  const code = message.text?.match(/^\/start (\S+)$/)?.[1];

  if (code) {
    // This one statement checks everything and uses up the link at the same moment: no owner yet, the right
    // code, not expired. The database runs statements one after the other, so if two people open the same
    // link at once, the second finds the code already gone.
    const claim = await db.prepare(
      `UPDATE otb_access SET owner_id = ?1, code_fingerprint = NULL
       WHERE id = 1 AND owner_id IS NULL AND code_fingerprint = ?2 AND code_expires > ?3`,
    ).bind(message.from.id, await fingerprint(code), now).run();
    // `changes` counts the rows that were really changed: 1 means that this person got the bot.
    if (claim.meta.changes === 1) return 'claimed';
  }

  const row = await db.prepare('SELECT * FROM otb_access WHERE id = 1').first();
  if (row?.owner_id === message.from.id) return 'owner';
  // Someone with the right code who comes too late gets a helpful answer instead of a plain refusal.
  if (code && row?.code_fingerprint === (await fingerprint(code))) return 'expired';
  return 'stranger';
}
