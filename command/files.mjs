/** Reads a bot and the shared code from this computer. The phone app will get the same texts in another way. */

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The top folder of the `app` repo. */
const APP = fileURLToPath(new URL('..', import.meta.url));

/**
 * Read every .js file in a folder and its subfolders.
 *
 * @param {string} folder
 * @param {string} prefix what to write in front of each name
 * @returns {Record<string, string>} for example { 'tgcloud/lib/texts.js': 'the code' }
 */
function readCode(folder, prefix) {
  const files = {};
  const entries = readdirSync(folder, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
    const path = join(entry.parentPath, entry.name);
    // Windows separates folders with \, but the names on Cloudflare always use /.
    files[prefix + relative(folder, path).split(sep).join('/')] = readFileSync(path, 'utf8');
  }
  return files;
}

/** Read a bot's folder in the form that the installer wants. */
export const readBot = (folder) => ({
  description: JSON.parse(readFileSync(join(folder, 'bot.json'), 'utf8')),
  files: readCode(join(folder, 'tgcloud'), 'tgcloud/'),
});

/** Read the shared code that the installer adds to every bot, and the cleanup program. */
export const readShared = () => ({
  modules: {
    ...readCode(join(APP, 'shared', 'access'), 'otb/access/'),
    ...readCode(join(APP, 'shared', 'adapter'), 'otb/adapter/'),
  },
  cleanup: readFileSync(join(APP, 'installer', 'cleanup-program.js'), 'utf8'),
});
