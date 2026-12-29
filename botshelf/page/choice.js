/**
 * Remembers which bot a new person has picked while they connect their Cloudflare account.
 *
 * Connecting can take a while: the person signs up in the browser, reads an e-mail and copies a key. Meanwhile, the phone may
 * close our page. When it opens again, it must still know which bot the person wanted. So we write it down on the phone, in the
 * same place as the access to Cloudflare (see vault.js), and never on our server.
 */

/**
 * How long a choice counts, in milliseconds: one hour. Without a limit, somebody who gave up and comes back days later would be
 * asked for Cloudflare at once, instead of seeing all bots first.
 */
const KEEP_MS = 60 * 60 * 1000;

/** @param {{ get: (name: string) => Promise<string | null>, set: Function, remove: Function }} vault see vault.js */
export function createChoice(vault) {
  const forget = () => vault.remove('picked');

  return {
    /**
     * Write down the bot that the person wants.
     * @param {string} id for example "qr-code"
     * @param {number} [now] the time in milliseconds; only tests set it
     */
    remember: (id, now = Date.now()) => vault.set('picked', JSON.stringify({ id, until: now + KEEP_MS })),

    /**
     * Which bot does the person want?
     * @param {number} [now] the time in milliseconds; only tests set it
     * @returns {Promise<string | null>} the bot's id, or null if there is none, or if it was too long ago. Then it is deleted too
     */
    async recall(now = Date.now()) {
      const text = await vault.get('picked');
      if (!text) return null;
      let saved = null;
      try {
        saved = JSON.parse(text);
      } catch { /* something unreadable counts as nothing: the person simply picks again */ }
      if (saved?.until > now) return saved.id;
      await forget();
      return null;
    },

    /** The person has connected their account, or has changed their mind. */
    forget,
  };
}
