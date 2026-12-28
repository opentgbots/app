/**
 * Waits for something that happens outside the page: the person's yes on Cloudflare's page, or the new bot from Telegram.
 *
 * Our server puts it into a letter box (see ../mailbox.js), and this file looks into the box again and again. While the
 * person is in the browser, the phone puts our page to sleep. When they come back, it wakes up, and the next look finds
 * the letter. That is why the page goes on by itself.
 */

/** How long to wait between two looks, in milliseconds. */
const PAUSE = 1500;
/** How long one look may take. A request that was under way when the phone put the page to sleep may never end. */
const PATIENCE = 8000;

/**
 * @param {(name: string, question?: object) => Promise<any>} ask asks our server, see send.js
 * @param {(ms: number) => Promise<void>} [pause] waits; tests change it
 */
export function createLetters(ask, pause = (ms) => new Promise((done) => { setTimeout(done, ms); })) {
  /** Look once. No letter and no internet are the same here: we simply look again later. */
  const look = (kind) => Promise.race([
    ask('letter', { kind }).then(({ letter }) => letter, () => null),
    pause(PATIENCE).then(() => null),
  ]);

  return {
    look,

    /**
     * Wait until the right letter is there.
     *
     * @param {'sign-in' | 'bot'} kind
     * @param {object} options
     * @param {(letter: object) => boolean} [options.isRight] ignores letters that belong to something older
     * @param {() => boolean} options.goOn is asked before every look; false ends the waiting
     * @returns {Promise<object | null>} null if the waiting was ended
     */
    async wait(kind, { isRight = () => true, goOn }) {
      while (goOn()) {
        const letter = await look(kind);
        if (letter && isRight(letter) && goOn()) return letter;
        await pause(PAUSE);
      }
      return null;
    },

    /** The letter has been used. The server forgets it and takes its button out of the chat. Nobody has to wait for that. */
    done: (kind) => { ask('letter-done', { kind }).catch(() => {}); },
  };
}
