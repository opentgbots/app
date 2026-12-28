/**
 * How BotShelf's server knows who it is talking to, without a database.
 *
 * There are two kinds of proof:
 *
 *   1. "Init data". When Telegram opens our page, it hands the page a text that says which person is looking at it. The
 *      text is signed with a key that only Telegram and our server can compute. The page sends it along with every call.
 *      Reference: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 *
 *   2. "Notes". Our server writes these for itself, for example "bot 123 belongs to person 456". It signs the note and
 *      gives it to the person. When the note comes back, the signature proves that nobody changed it. So the server can
 *      remember something without storing anything.
 *
 * Both use the same technique, called HMAC: a fingerprint of a text that can only be computed with a secret key.
 */

const encoder = new TextEncoder();

/** How old Telegram's proof may be, in seconds: one day. After that, the person has to open the page again. */
const INIT_DATA_SECONDS = 24 * 60 * 60;

/** Compute the signature of a text. `key` and the result are bytes, `text` is a text. */
async function hmac(key, text) {
  // The web's own cryptography wants the key in a special wrapper first. "false" means: it can't be read out again.
  const wrapped = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', wrapped, encoder.encode(text)));
}

/** Write bytes as a text with the characters 0-9 and a-f. */
const toHex = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/**
 * Are two signatures the same? This always looks at every character. Stopping at the first difference would take a
 * little longer the more characters are right, and somebody could use that to guess a signature piece by piece.
 */
function same(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i += 1) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

/** The current time as Telegram writes it: seconds since 1970. */
const now = () => Math.floor(Date.now() / 1000);

/**
 * Check Telegram's proof.
 *
 * @param {string | null} initData the text that Telegram gave to the page
 * @param {string} botToken BotShelf's own token
 * @returns {Promise<{ id: number, first_name: string } | null>} the person, or null if the proof is wrong or too old
 */
export async function readInitData(initData, botToken) {
  const fields = new URLSearchParams(initData ?? '');
  const given = fields.get('hash') ?? '';
  fields.delete('hash');
  // Telegram signs all other fields, sorted by name, one per line.
  const text = [...fields].map(([name, value]) => `${name}=${value}`).sort().join('\n');
  // The key is itself a signature: of the bot token, made with the fixed word "WebAppData".
  const key = await hmac(encoder.encode('WebAppData'), botToken);
  if (!same(toHex(await hmac(key, text)), given)) return null;
  // From here on, the fields really come from Telegram.
  if (Number(fields.get('auth_date')) < now() - INIT_DATA_SECONDS) return null;
  const user = JSON.parse(fields.get('user') ?? 'null');
  return user?.id ? user : null;
}

/** The key for our own notes. It is derived from the bot token, so there is no second secret to look after. */
const noteKey = (botToken) => hmac(encoder.encode('BotShelfNote'), botToken);

/**
 * Write a signed note.
 *
 * @param {string} kind what the note is for. A note of one kind is never accepted as another kind
 * @param {number[]} numbers what it says, for example [the bot's number, the person's number]
 * @param {number} seconds how long it is valid
 * @param {string} botToken BotShelf's own token
 * @returns {Promise<string>} only letters, digits, dots and dashes, so it fits into a web address
 */
export async function writeNote(kind, numbers, seconds, botToken) {
  const text = [kind, ...numbers, now() + seconds].join('.');
  return `${text}.${toHex(await hmac(await noteKey(botToken), text))}`;
}

/**
 * Read a note back.
 * @returns {Promise<number[] | null>} the numbers, or null if the note is of another kind, was changed or has expired
 */
export async function readNote(kind, note, botToken) {
  const parts = String(note ?? '').split('.');
  const given = parts.pop();
  if (!same(toHex(await hmac(await noteKey(botToken), parts.join('.'))), given)) return null;
  const [writtenKind, ...numbers] = parts;
  const expires = Number(numbers.pop());
  return writtenKind === kind && expires >= now() ? numbers.map(Number) : null;
}
