/** Puts BotShelf together: the server's modules, and the files that the page loads from it. */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readBot, readFolder, readShared } from '../command/files.mjs';

/** The name of the module that Cloudflare runs first. */
export const START = 'start.js';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

/**
 * The bots that people can pick, in the order in which the page shows them. Each is a folder beside this repo. In this test
 * version, they are packed in. Later, the page will read bots from GitHub.
 */
export const BOTS = ['qr-code', 'message-info', 'pictures-to-pdf', 'hello-world'].map((name) => here(`../../${name}`));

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
    ...Object.fromEntries(['server.js', 'mailbox.js', 'proof.js', 'relay.js', 'page/privacy.js', 'page/stored.js'].map((name) => [name, readFileSync(here(name), 'utf8')])),
  };
  return { files, modules };
}
