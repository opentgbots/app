/**
 * A letter box that keeps something for one person for three minutes, only in memory.
 *
 * It is needed because two things happen outside our page: the person presses "Authorize" in the browser, and Telegram
 * creates a bot. Our server hears of both, but it can't call the page. So it puts a letter into the box, and the page,
 * which is still open inside Telegram, looks into the box until the letter is there.
 *
 * Cloudflare calls this a "Durable Object": a small thing with a name that exists only once in the world, so two requests
 * for the same name always meet the same box. Cloudflare would also offer it a permanent storage. We never use that. The
 * letters are gone after three minutes, or earlier if Cloudflare restarts the box. Nothing is lost then, because the same
 * thing is waiting behind a button in the chat.
 *
 * Reference: https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/
 */

/** How long a letter is kept, in milliseconds. */
const KEEP_MS = 3 * 60 * 1000;

export class Mailbox {
  letters = new Map(); // the kind of letter ("sign-in" or "bot") -> the letter
  later = (work, ms) => setTimeout(work, ms); // does something later; only tests change it

  /** The address says which kind of letter is meant. PUT stores one, GET shows it, and DELETE takes it out. */
  async fetch(request) {
    const kind = new URL(request.url).pathname;
    if (request.method === 'PUT') {
      const letter = await request.json();
      this.letters.set(kind, letter);
      // This clock has a second use: Cloudflare forgets a box that has nothing to do after about ten seconds, but not while
      // a clock is running. A newer letter of the same kind has its own clock, so the old one must leave it alone.
      this.later(() => { if (this.letters.get(kind) === letter) this.letters.delete(kind); }, KEEP_MS);
    }
    const letter = this.letters.get(kind) ?? null;
    if (request.method === 'DELETE') this.letters.delete(kind);
    return Response.json(letter);
  }
}

/**
 * Use a person's box from the server.
 *
 * @param {{ MAILBOX: object }} env MAILBOX finds or makes the box with a certain name
 * @param {number} person the person's Telegram number, which is the name of the box
 * @param {'sign-in' | 'bot'} kind
 * @param {'GET' | 'PUT' | 'DELETE'} method
 * @param {object} [letter] only for PUT
 * @returns {Promise<any>} the letter, or null if there is none. A broken box counts as an empty one
 */
export async function mailbox(env, person, kind, method, letter) {
  try {
    const box = env.MAILBOX.get(env.MAILBOX.idFromName(String(person)));
    // The box isn't on the internet. The address only has to look like one.
    const response = await box.fetch(new Request(`https://mailbox/${kind}`, { method, body: letter && JSON.stringify(letter) }));
    return await response.json();
  } catch {
    return null; // the button in the chat still works
  }
}
