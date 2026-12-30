/** Tests for the languages of the page and of the chat. The most important ones find every text that has no translation. */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { BOTS } from '../botshelf/package.mjs';
import { CATALOG, TAGS, chatIn, sourceOf } from '../botshelf/page/catalog.js';
import * as italian from '../botshelf/page/it.js';
import { LANGUAGES, wordsFor } from '../botshelf/page/language.js';
import { textsOf } from '../botshelf/page/look.js';
import { POLICY, VERSION } from '../botshelf/page/privacy.js';
import { RECORD } from '../botshelf/page/stored.js';
import { readBot } from '../command/files.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** One text in the code, or several that are put together with "+". It may stand between ' or `. */
const TEXT = String.raw`(?:'(?:[^'\\]|\\.)*'|\`(?:[^\`\\]|\\.)*\`)`;
const TEXTS = `${TEXT}(?:\\s*\\+\\s*${TEXT})*`;
/** Turn a text from the code into what it says. `values` in it, such as \${name}, become a word of their own. */
function said(code) {
  let count = 0;
  // Only our own source code gets here, so it may be run.
  return Function(`return ${code.replace(/\$\{[^}]*\}/g, () => `Value${count += 1}`)}`)();
}

/** Everything that people can read in our own files, as [where it stands, English text]. */
function* ourTexts() {
  for (const file of ['botshelf/page/page.js', 'botshelf/page/chat.js', 'botshelf/page/look.js', 'botshelf/server.js']) {
    // t('…') translates a text. \b keeps words that only end in "t" out, such as part('…').
    for (const [, code] of read(file).matchAll(new RegExp(`(?<![\\w.])t\\(\\s*(${TEXTS})`, 'g'))) yield [file, said(code)];
  }
  const html = read('botshelf/page/index.html').replace(/<!--.*?-->/gs, '').match(/<body>.*<\/body>/s)[0];
  // Between two tags, or in one of the two attributes that people see or hear.
  for (const [, text] of html.matchAll(/>([^<]+)</g)) if (text.trim()) yield ['index.html', text.trim().replace(/\s+/g, ' ')];
  for (const [, text] of html.matchAll(/(?:aria-label|placeholder)="([^"]+)"/g)) yield ['index.html', text];

  yield ['privacy.js', VERSION];
  for (const { title, lines } of [...RECORD, ...POLICY]) for (const text of [title, ...lines]) yield ['stored.js or privacy.js', text];

  for (const tag of TAGS) yield ['catalog.js', tag];
  for (const { id, beta, chat, onlyEnglish } of CATALOG) {
    if (beta) yield ['catalog.js', beta];
    // `chatIn` asks for the translation of each text, so we only have to listen.
    const asked = [];
    if (!onlyEnglish) chatIn(chat, (text) => { asked.push(text); return text; });
    for (const text of asked) yield [`the example of ${id}`, text];
  }
  for (const problem of ['missing', 'changed', 'extra']) yield ['installer/package.js', problem];
}

/** Everything that comes from the bots' own bot.json. The bots live in repos of their own, next to this one. */
function* botTexts() {
  for (const folder of BOTS.filter((one) => existsSync(one))) {
    const { name, description, stores, setup } = readBot(folder).description;
    for (const text of [name, description, ...stores, ...setup.map(({ label }) => label)]) yield [`${basename(folder)}/bot.json`, text];
  }
}

/** Finished messages from files that don't translate: the installer, and the parts of the page and the server that only pass things on. */
function* foreignMessages() {
  for (const file of ['installer/installer.js', 'installer/telegram.js', 'installer/cloudflare.js', 'botshelf/page/access.js', 'botshelf/page/send.js',
    'botshelf/server.js', 'botshelf/relay.js']) {
    const errors = new RegExp(`(?:new (?:Installer)?Error|refuse)\\((?:'[\\w-]+', )?(${TEXTS})`, 'g');
    for (const [, code] of read(file).matchAll(errors)) if (said(code).includes(' ')) yield [file, said(code)]; // a single word is only the kind of error
  }
  // These two are put together in several steps, see CloudflareError in installer/cloudflare.js.
  yield ['installer/cloudflare.js', 'Cloudflare refused GET /accounts with status 400: nothing (7)'];
  yield ['installer/cloudflare.js', 'Cloudflare has a problem at the moment. It isn\'t your fault. Wait a few minutes, then try again. (GET /accounts, status 500: nothing (7))'];
  yield ['installer/cloudflare.js', 'Cloudflare doesn\'t accept this token, or the token lacks a permission. Create a new one with the link.'];
}

/** Messages that no person can ever get to see: they are only for developers, or our own bots never cause them. */
const NEVER_SEEN = [/doesn't start with/, /doesn't fit the question/, /has no setup question/];

for (const [language, list] of [['it', italian]]) {
  test(`nothing is missing in the language "${language}"`, () => {
    const missing = new Map([...ourTexts(), ...botTexts()].filter(([, text]) => /\p{L}/u.test(text) && !Object.hasOwn(list.TEXTS, text)).map(([where, text]) => [text, where]));
    assert.deepEqual([...missing].map(([text, where]) => `${where}: ${text}`), [], 'add these to botshelf/page/it.js');
  });

  test(`messages from elsewhere are recognised in the language "${language}"`, () => {
    const { told } = wordsFor(language);
    const missing = [...foreignMessages()].filter(([, text]) => told(text) === text && !NEVER_SEEN.some((one) => one.test(text)));
    assert.deepEqual(missing.map(([where, text]) => `${where}: ${text}`), []);
  });
}

test('the translations fit the English texts', () => {
  const gapsOf = (text) => [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name).sort().join();
  const used = new Set([...ourTexts(), ...botTexts()].map(([, text]) => text));
  for (const list of [italian.TEXTS, italian.MESSAGES]) {
    for (const [english, translated] of Object.entries(list)) {
      assert.equal(gapsOf(translated), gapsOf(english), `the gaps of: ${english}`);
      for (const [, address] of english.matchAll(/(https:\/\/[^\s]+[^\s.])/g)) assert.ok(translated.includes(address), `the address in: ${english}`);
    }
  }
  // An English text that nobody uses any more should leave the list. Without all bots next to this repo, we can't tell.
  if (BOTS.every((one) => existsSync(one))) assert.deepEqual(Object.keys(italian.TEXTS).filter((text) => !used.has(text)), []);
});

test('the language of Telegram decides, and English is for all others', () => {
  assert.deepEqual(LANGUAGES, ['en', 'it']);
  for (const code of ['it', 'it-CH', 'IT']) assert.equal(wordsFor(code).t('Add a bot'), 'Aggiungi un bot', code);
  for (const code of ['en', 'de', 'pt-br', 'constructor', '', undefined]) {
    assert.equal(wordsFor(code).t('Add a bot'), 'Add a bot', String(code));
    assert.equal(wordsFor(code).language, 'en', String(code));
  }
});

test('gaps are filled, and nothing else happens to what is put into them', () => {
  const { t, told } = wordsFor('it');
  assert.equal(t('You have {n} bots. Tap one to see more.', { n: 3 }), 'Hai 3 bot. Toccane uno per saperne di più.');
  assert.equal(t('Updated from {from} to {to}.', { from: '$&', to: '{from}' }), 'Aggiornato da $& a {from}.');
  assert.equal(t('constructor'), 'constructor', 'a word that every list in JavaScript seems to have');
  assert.equal(told('@a_bot already works for another program. Create a new bot in BotFather, so that the other one keeps working.'),
    '@a_bot lavora già per un altro programma. Crea un nuovo bot in BotFather, così l\'altro continua a funzionare.');
  assert.equal(told('Something that only Cloudflare says'), 'Something that only Cloudflare says');
  assert.equal(wordsFor('en').told('There is nothing here.'), 'There is nothing here.');
});

test('Telegram\'s question windows have room for the texts', () => {
  // https://core.telegram.org/bots/webapps#popupparams: 64 letters for the title and the buttons, 256 for the message.
  const windows = [...read('botshelf/page/page.js').matchAll(new RegExp(`isSure\\(t\\((${TEXTS})\\), t\\((${TEXTS})\\), t\\((${TEXTS})\\)\\)`, 'g'))];
  assert.equal(windows.length, 2, 'removing a bot, and forgetting the access');
  for (const language of LANGUAGES) {
    for (const [, ...codes] of windows) {
      const [title, message, yes] = codes.map((code) => wordsFor(language).t(said(code)));
      assert.ok(title.length <= 64 && message.length <= 256 && yes.length <= 64, `${language}: ${message}`);
    }
  }
});

test('nothing on the page is said without asking for its translation', () => {
  const code = read('botshelf/page/page.js');
  for (const [line] of code.matchAll(/^.*(?:\bsay\(|new Error\(|textContent = |make\('\w+', )(['`])(?!\1).*$/gm)) {
    // Names and signs are the same in every language: @name, + and the empty text.
    assert.match(line, /`@\$\{|'\+'/, line.trim());
  }
});

// --- The profile of a new bot ---------------------------------------------------------------------------------------------------------------

test('a new bot says what it does, who helped to create it, and where its code is, in every language', () => {
  const { texts, mark } = textsOf({ id: 'qr-code', description: 'Turns a link into a QR code that any phone can scan.' }, 'a_master_bot');
  assert.deepEqual(texts.map(({ language }) => language), ['', 'it']);
  assert.equal(texts[0].description, 'Turns a link into a QR code that any phone can scan.\n\nCreated with the help of @a_master_bot\n'
    + 'The code of this bot: https://github.com/opentgbots/qr-code');
  assert.equal(texts[1].description, 'Trasforma un link in un codice QR che ogni telefono può leggere.\n\nCreato con l\'aiuto di @a_master_bot\n'
    + 'Il codice di questo bot: https://github.com/opentgbots/qr-code');
  assert.equal(texts[0].short, 'Created with the help of @a_master_bot\nCode: https://github.com/opentgbots/qr-code');
  assert.ok(texts.every(({ description }) => description.includes(mark)));

  // Telegram allows 512 and 120 letters. The longest that can happen: 200 letters of description and 32 of id, see the contract, and a
  // username of 32 letters.
  const longest = textsOf({ id: 'a'.repeat(32), description: 'a'.repeat(200) }, 'a'.repeat(32));
  for (const { description, short } of longest.texts) assert.ok(description.length <= 512 && short.length <= 120, `${description.length}, ${short.length}`);
  assert.equal(sourceOf('qr-code'), 'https://github.com/opentgbots/qr-code');
});
