/**
 * Reads the tokens from a file, and keeps them out of everything that is printed.
 *
 * The file is outside every repo, so that a token can't be published by accident. The usual place is
 * ~/.config/opentgbots/secrets.env.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const USUAL_FILE = join(homedir(), '.config', 'opentgbots', 'secrets.env');

/** The names in the file. */
export const CLOUDFLARE = 'CLOUDFLARE_ACCOUNT_TOKEN';
export const TELEGRAM = 'TELEGRAM_BOT_TOKEN';
/** The bot that people open to get their own bots ("master bot"). Only botshelf/deploy.mjs and its live test use this line. */
export const MASTER = 'MASTER_BOT_TOKEN';
/**
 * The line of a test bot: any bot in the token file that isn't the master bot. Only the live tests need one.
 * @param {string[]} names the lines that are filled in, see readTokenFile
 */
export const testBotLine = (names) => names.find((name) => name.endsWith('BOT_TOKEN') && name !== MASTER) ?? TELEGRAM;

/** An empty token file, with one line for each token. */
const EMPTY = `# Tokens for the OpenTgBots command. Never put this file in a repo and never send it to anyone.
# Paste each token directly after the = sign, without spaces.
${CLOUDFLARE}=
${TELEGRAM}=
`;

/**
 * Make an empty token file that only this user can read. An existing file is left alone.
 * @returns {boolean} true if the file is new
 */
export function createTokenFile(file) {
  if (existsSync(file)) return false;
  // Mode 0o700 and 0o600 mean: the owner may use the folder and the file, and nobody else.
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, EMPTY, { mode: 0o600 });
  return true;
}

/**
 * Decide which token file to use when the person didn't say.
 *
 * Each file usually belongs to another Cloudflare account and another bot. With several files, picking one silently
 * could install the wrong bot in the wrong account, so the person has to choose.
 *
 * @param {string} [usual] the usual file; only tests change it
 * @returns {string} the usual file, if it has no neighbours
 */
export function onlyTokenFile(usual = USUAL_FILE) {
  const folder = dirname(usual);
  const files = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.env')).sort() : [];
  if (files.length > 1) {
    throw new Error(`You have ${files.length} token files. Say which one to use, by adding one of these to the command:\n`
      + files.map((name) => `  --tokens ${join(folder, name)}`).join('\n'));
  }
  return usual;
}

/**
 * Read a token file.
 *
 * @param {string} file
 * @returns {{ get: (name: string) => string, names: () => string[], redact: (text: string) => string }} `get` returns
 *   one token, or stops if its line is empty. `names` lists the lines that are filled in. `redact` replaces every token in a text by
 *   its name
 */
export function readTokenFile(file) {
  if (!existsSync(file)) throw new Error(`There is no token file at ${file}. Make one with: node command/otb.mjs prepare --tokens ${file}`);
  // The last digits of `mode` say who may read the file. If anyone else can, we stop. Windows has no such digits.
  if (process.platform !== 'win32' && statSync(file).mode & 0o077) {
    throw new Error(`Other people on this computer can read ${file}. Run: chmod 600 ${file}`);
  }
  const values = new Map();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    // A name, an equals sign, then the value. Comments and empty lines don't match and are skipped.
    const [, name, value] = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/) ?? [];
    // Forgive quotes around the value: people often add them out of habit.
    if (value) values.set(name, value.replace(/^(["'])(.*)\1$/, '$2'));
  }
  return {
    names: () => [...values.keys()],
    get(name) {
      if (!values.has(name)) throw new Error(`The line ${name}= is missing or empty in ${file}. Paste the token after the = sign.`);
      return values.get(name);
    },
    redact(text) {
      let clean = text;
      for (const [name, value] of values) clean = clean.replaceAll(value, `[${name}]`);
      return clean;
    },
  };
}
