/**
 * Reads the test tokens and makes sure they are never printed.
 *
 * The tokens live in one file outside every repo: ~/.config/opentgbots/secrets.env. Every experiment gets
 * them through this module, and prints only through `say()`, which blacks out anything secret first.
 */

import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Where the secrets file is. `homedir()` gives the user's home folder, such as /home/ann. */
const SECRETS_FILE = join(homedir(), '.config', 'opentgbots', 'secrets.env');

/** Every text that must never appear on screen, mapped to the label that is printed in its place. */
const hidden = new Map();

/**
 * Remember a value that must not be printed. Experiments also use this for account numbers and for the
 * random codes they make up themselves.
 *
 * @param {string} value the secret text
 * @param {string} label what to show instead, for example "bot token"
 */
export function hide(value, label) {
  // Very short texts are skipped: blacking out "a" everywhere would make the output unreadable.
  if (typeof value === 'string' && value.length >= 6) hidden.set(value, `[${label}]`);
}

/**
 * Replace every known secret in a text by its label.
 *
 * @param {unknown} thing any value; objects are turned into readable JSON first
 * @returns {string}
 */
export function redact(thing) {
  let text = typeof thing === 'string' ? thing : JSON.stringify(thing, null, 2) ?? String(thing);
  for (const [value, label] of hidden) text = text.replaceAll(value, label);
  return text;
}

/** Print something, without its secrets. The experiments never call console.log directly. */
export function say(...things) {
  console.log(things.map(redact).join(' '));
}

/** Read the file once and turn its NAME=value lines into an object. */
function readSecretsFile() {
  // The last three octal digits of `mode` say who may read the file. 0o077 selects "group" and "others":
  // if any of those bits is set, someone else on this computer could read the tokens, so we refuse.
  if (statSync(SECRETS_FILE).mode & 0o077) {
    throw new Error(`Other users can read ${SECRETS_FILE}. Run: chmod 600 ${SECRETS_FILE}`);
  }
  const values = {};
  for (const line of readFileSync(SECRETS_FILE, 'utf8').split('\n')) {
    // A name, an equals sign, then the value. Comments and empty lines don't match and are skipped.
    const match = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (!match) continue;
    // Forgive quotes around the value: people often add them out of habit.
    values[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  return values;
}

const secrets = readSecretsFile();
// Hide every value straight away, before any other code has a chance to print one.
for (const [name, value] of Object.entries(secrets)) hide(value, name);

/**
 * Get one secret by name.
 *
 * @param {string} name for example "TELEGRAM_BOT_TOKEN"
 * @param {{ optional?: boolean }} [options] with `optional`, a missing value gives '' instead of an error
 * @returns {string}
 */
export function token(name, { optional = false } = {}) {
  const value = secrets[name] ?? '';
  if (!value && !optional) throw new Error(`${name} is still empty in ${SECRETS_FILE}`);
  return value;
}

// If a script crashes, Node prints the whole error. That text could contain an address with a token in it,
// so this catches every crash and prints a cleaned version instead.
process.on('uncaughtException', (error) => {
  say('\nSTOPPED:', error?.stack ?? String(error));
  process.exit(1);
});
