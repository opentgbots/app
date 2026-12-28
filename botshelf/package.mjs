/** Puts BotShelf together: the server's modules, and the files that the page loads from it. */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readBot, readFolder, readShared } from '../command/files.mjs';

/** The name of the module that Cloudflare runs first. */
export const START = 'start.js';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

/**
 * @param {string} [helloWorld] the folder with the bot on the shelf. In this test version, it is packed in. Later, the
 *   page will read bots from GitHub
 */
export function packBotShelf(helloWorld = here('../../hello-world')) {
  const script = (text) => ({ type: 'text/javascript', text });
  /** Turn { name: text } into { address: script }. */
  const scripts = (files) => Object.fromEntries(Object.entries(files).map(([name, text]) => [`/${name}`, script(text)]));

  // The page uses the installer's own files, with the same folders. So the lines that import them work unchanged.
  const files = {
    ...scripts(readFolder(here('page'), 'page/')),
    ...scripts(readFolder(here('../installer'), 'installer/')),
    ...scripts(readFolder(here('../shared'), 'shared/')),
    '/page/index.html': { type: 'text/html', text: readFileSync(here('page/index.html'), 'utf8') },
    '/page/page.css': { type: 'text/css', text: readFileSync(here('page/page.css'), 'utf8') },
    '/files/hello-world.json': { type: 'application/json', text: JSON.stringify(readBot(helloWorld)) },
    '/files/shared.json': { type: 'application/json', text: JSON.stringify(readShared()) },
  };

  const modules = {
    [START]: 'import { createServer } from \'./server.js\';\nimport files from \'./files.js\';\nexport { Mailbox } from \'./mailbox.js\';\nexport default createServer(files);\n',
    'files.js': `export default ${JSON.stringify(files)};\n`,
    ...Object.fromEntries(['server.js', 'mailbox.js', 'proof.js', 'relay.js', 'page/privacy.js', 'page/stored.js'].map((name) => [name, readFileSync(here(name), 'utf8')])),
  };
  return { files, modules };
}
