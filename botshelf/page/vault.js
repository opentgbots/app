/**
 * The safe place on the phone for the person's Cloudflare access.
 *
 * Telegram offers pages a "SecureStorage", which uses the phone's own protection for passwords (Keychain on an iPhone,
 * Keystore on Android). Only our bot's page can read what we put there.
 * Reference: https://core.telegram.org/bots/webapps#securestorage
 *
 * Not every Telegram has it, for example on a computer. Then we use the browser's storage for this one window, which is
 * emptied when the window closes. The person has to press "Authorize" again next time, but nothing lies around.
 */

/**
 * @param {object} telegram Telegram's helper for pages, `window.Telegram.WebApp`
 * @param {Storage} spare used if Telegram has no safe place
 * @param {number} [patience] how long to wait for Telegram's first answer, in milliseconds; only tests change it
 */
export function createVault(telegram, spare, patience = 3000) {
  /** Telegram's functions report back by calling a function: first an error or null, then the result. */
  const call = (name, ...values) => new Promise((done, fail) => {
    telegram.SecureStorage[name](...values, (error, result) => (error ? fail(new Error(String(error))) : done(result)));
  });

  let safe; // true or false, once we know whether the safe place works

  /**
   * Try it once. Asking for something that isn't there does no harm. A Telegram that promises a safe place but never
   * answers counts as one without it; otherwise the page would wait forever.
   */
  async function isSafe() {
    safe ??= telegram.isVersionAtLeast('9.0') && await Promise.race([
      call('getItem', 'refresh').then(() => true, () => false),
      new Promise((done) => { setTimeout(done, patience, false); }),
    ]);
    return safe;
  }

  return {
    isSafe,
    get: async (name) => (await isSafe() ? call('getItem', name) : spare.getItem(name)) || null,
    set: async (name, value) => { await (await isSafe() ? call('setItem', name, value) : spare.setItem(name, value)); },
    remove: async (name) => { await (await isSafe() ? call('removeItem', name) : spare.removeItem(name)); },
  };
}
