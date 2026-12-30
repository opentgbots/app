/**
 * Finds the words for people whose Telegram isn't in English. The page and the server both use this file.
 *
 * In the code, every text stands in English, in the place where it is used, and goes through `t`: t('Add a bot'). Every other language has
 * one file with two lists "English text: translated text", such as it.js. To add a language, write such a file and add it to the list below.
 * tests/language.test.mjs then says which texts are missing.
 *
 * The English text itself is the key. So whoever changes an English text can't forget the translations: the old key is no longer found, and
 * the test fails. A text without a translation appears in English.
 */

// `* as` collects everything that a file exports in one object.
import * as italian from './it.js';

/**
 * The languages apart from English, by their short international names.
 * @type {Map<string, { TEXTS: Record<string, string>, MESSAGES: Record<string, string> }>}
 */
const OTHERS = new Map([['it', italian]]);
/** For English, both lists are empty: it needs no translation. */
const NONE = { TEXTS: {}, MESSAGES: {} };

/** All languages that we have. English comes first, because everybody without a language of their own gets it. */
export const LANGUAGES = ['en', ...OTHERS.keys()];

/** Put values into the gaps of a text: "{n} bots" with { n: 3 } becomes "3 bots". */
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (gap, name) => (Object.hasOwn(values, name) ? String(values[name]) : gap));

/**
 * Turn a text with gaps into a pattern that recognises the finished text again: "Version {a} is old." finds "Version 1.0.0 is old."
 * @returns {RegExp} what stood in each gap comes back under the name of the gap
 */
function patternOf(text) {
  // split() with a pattern in brackets keeps what it finds, so every second piece is the name of a gap.
  const pieces = text.split(/\{(\w+)\}/).map((piece, i) => (i % 2 ? `(?<${piece}>.+?)` : piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  return new RegExp(`^${pieces.join('')}$`, 's');
}

/**
 * The words for one person.
 *
 * @param {string | undefined} code the language of the person's Telegram, for example "it", or "pt-br" for the Portuguese of Brazil. We only
 *   look at the part before the "-". Telegram doesn't always tell it
 */
export function wordsFor(code) {
  const short = code?.split('-')[0].toLowerCase();
  const { TEXTS, MESSAGES } = OTHERS.get(short) ?? NONE;
  // Object.hasOwn, because a list also "has" some words that JavaScript itself puts into it, such as "constructor".
  const find = (list, text) => (Object.hasOwn(list, text) ? list[text] : null);

  return {
    /** The language that the person really gets. */
    language: OTHERS.has(short) ? short : 'en',

    /**
     * Translate a text.
     * @param {string} text in English, with gaps in curly brackets, for example "You have {n} bots."
     * @param {Record<string, string | number>} [values] what belongs into the gaps
     */
    t: (text, values = {}) => fill(find(TEXTS, text) ?? text, values),

    /**
     * Translate a finished message that comes from elsewhere, such as an error of the installer. The command for computers uses the installer
     * too and speaks only English, so its messages aren't translated where they are made. Here we recognise them, also those with a name or a
     * number inside.
     */
    told(message) {
      const whole = find(MESSAGES, message);
      if (whole) return whole;
      for (const [english, translated] of Object.entries(MESSAGES)) {
        const found = english.includes('{') && patternOf(english).exec(message);
        if (found) return fill(translated, found.groups);
      }
      return message; // for example something that Cloudflare says. English is better than nothing
    },
  };
}
