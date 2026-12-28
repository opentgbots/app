/**
 * Files that a bot sends to Telegram. How it receives them is in api.js.
 *
 * What it must do: https://core.telegram.org/bots/serverless#files
 * How Telegram wants to receive files: https://core.telegram.org/bots/api#sending-files
 */

/**
 * A file that a bot wants to send: its content, its name and its type. It only holds these three things; `api` does the work.
 *
 *   await api.sendDocument({ chat_id, document: new InputFile(bytes, 'report.pdf', { type: 'application/pdf' }) });
 */
export class InputFile {
  /**
   * @param {Uint8Array} bytes the content
   * @param {string} name the name that the person sees, for example "report.pdf"
   * @param {{ type?: string }} [options] what kind of file it is, for example "image/png"
   */
  constructor(bytes, name, { type } = {}) {
    // Mistakes are named here, in the line of the bot that makes them. Otherwise, for example, a list of numbers would
    // arrive as a text file full of digits, without any error.
    if (!(bytes instanceof Uint8Array)) throw new TypeError('InputFile needs the content of the file as a Uint8Array');
    if (typeof name !== 'string' || name === '') throw new TypeError('InputFile needs a file name, such as "report.pdf"');
    this.bytes = bytes;
    this.name = name;
    this.type = type;
  }
}

/** File names stand between quotes. These three characters would end the name too early, so they are written as browsers do it. */
const quoted = (name) => name.replace(/["\r\n]/g, (character) => ({ '"': '%22', '\r': '%0D', '\n': '%0A' })[character]);

/**
 * Write the parameters of a call to Telegram in the form in which they travel.
 *
 * Without a file, that is JSON. JSON can't carry files, so as soon as there is one, the parameters become a form with several
 * parts, like the one that a browser sends when somebody uploads a file on a website ("multipart/form-data").
 *
 * JavaScript has a tool for such forms, FormData. We don't use it, because it changes texts: it turns every line break into two
 * characters. A bot that marks words as bold tells Telegram their position by counting characters, and would then be wrong.
 *
 * @param {object} parameters what the bot gave to `api`
 * @returns {{ body: string | Blob, headers: Record<string, string> }} what `fetch` needs
 */
export function toBody(parameters) {
  let hasFile = false;
  // JSON.stringify shows every value to this function, however deep it is, before it writes it. So looking for files and
  // writing the JSON are one single step.
  const json = JSON.stringify(parameters, (_, value) => {
    if (!(value instanceof InputFile)) return value;
    hasFile = true;
    return null; // this JSON won't be used
  });
  if (!hasFile) return { body: json, headers: { 'Content-Type': 'application/json' } };

  // A line that separates the parts. It must not appear in any of them, so it is random.
  const mark = `otb-${crypto.randomUUID()}`;
  const pieces = []; // texts and bytes in the order in which they are sent
  /** Add one part: a line with its name, an empty line, and the content. */
  const add = (about, content) => pieces.push(`--${mark}\r\nContent-Disposition: form-data; ${about}\r\n\r\n`, content, '\r\n');
  const addFile = (part, { bytes, name, type }) => add(
    `name="${part}"; filename="${quoted(name)}"\r\nContent-Type: ${type ?? 'application/octet-stream'}`, bytes,
  );

  let inside = 0;
  /** A file inside a list or an object travels as a part of its own, and "attach://…" stands in its place. */
  const replace = (_, value) => {
    if (!(value instanceof InputFile)) return value;
    inside += 1;
    addFile(`file${inside}`, value);
    return `attach://file${inside}`;
  };
  for (const [name, value] of Object.entries(parameters)) {
    if (value instanceof InputFile) addFile(name, value);
    // A text goes in as it is. Everything else, such as numbers, yes/no values, lists and buttons, is written as JSON.
    else if (typeof value === 'string') add(`name="${name}"`, value);
    // JSON leaves out what is undefined, and to Telegram, null means the same. A form would turn both into words.
    else if (value !== undefined && value !== null) add(`name="${name}"`, JSON.stringify(value, replace));
  }
  pieces.push(`--${mark}--\r\n`);
  // A Blob is a chain of texts and bytes. It isn't changed on the way, and `fetch` can send it as it is.
  return { body: new Blob(pieces), headers: { 'Content-Type': `multipart/form-data; boundary=${mark}` } };
}
