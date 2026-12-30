/** Puts BotShelf together: the server's modules, and the files that the page loads from it. */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readBot, readFolder, readShared } from '../command/files.mjs';
import { CATALOG } from './page/catalog.js';

/** The name of the module that Cloudflare runs first. */
export const START = 'start.js';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

/**
 * The folders of the bots in our catalog, in the same order. Each is beside this repo and is called like its bot. In this test
 * version, the bots are packed in. Later, the page will read them from GitHub.
 */
export const BOTS = CATALOG.map(({ id }) => here(`../../${id}`));

/** @param {string[]} [folders] the folders of the bots; only tests change it */
export function packBotShelf(folders = BOTS) {
  const script = (text) => ({ type: 'text/javascript', text });
  /** Turn { name: text } into { address: script }. */
  const scripts = (files) => Object.fromEntries(Object.entries(files).map(([name, text]) => [`/${name}`, script(text)]));

  const bots = folders.map(readBot);
  const data = (value) => ({ type: 'application/json', text: JSON.stringify(value) });

  // The page uses the installer's own files, with the same folders. So the lines that import them work unchanged.
  const files = {
    ...scripts(readFolder(here('page'), 'page/')),
    ...scripts(readFolder(here('../installer'), 'installer/')),
    ...scripts(readFolder(here('../shared'), 'shared/')),
    '/page/index.html': { type: 'text/html', text: readFileSync(here('page/index.html'), 'utf8') },
    '/page/page.css': { type: 'text/css', text: readFileSync(here('page/page.css'), 'utf8') },
    // The page loads the list at once, and the code of a bot only when somebody installs, updates or checks it.
    '/files/bots.json': data(bots.map(({ description }) => description)),
    ...Object.fromEntries(bots.map((bot) => [`/files/bots/${bot.description.id}.json`, data(bot)])),
    '/files/shared.json': data(readShared()),
  };

  const modules = {
    [START]: 'import { createServer } from \'./server.js\';\nimport files from \'./files.js\';\nexport { Mailbox } from \'./mailbox.js\';\nexport default createServer(files);\n',
    'files.js': `export default ${JSON.stringify(files)};\n`,
    ...Object.fromEntries(['server.js', 'mailbox.js', 'proof.js', 'relay.js', 'page/privacy.js', 'page/stored.js', 'page/language.js', 'page/it.js'].map((name) => [name, readFileSync(here(name), 'utf8')])),
  };
  return { files, modules };
}
