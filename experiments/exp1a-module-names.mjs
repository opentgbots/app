/**
 * Experiment 1, first part: may a module on Cloudflare be called `sdk`, as on Telegram Serverless?
 *
 * Bots import Telegram's functions by a bare name: `import { api } from 'sdk'`, or 'sdk/db'. If Cloudflare
 * accepts that name, a bot's files can be uploaded exactly as they are. If not, the installer must rewrite
 * those import lines. The import is tested from the top folder and from a nested one, because bots keep
 * their code in tgcloud/handlers/.
 *
 * Every way gets its own small test program. All are tried at the same time and deleted at the end.
 *
 * Usage: node experiments/exp1a-module-names.mjs
 */

import { cloudflare } from './lib/cloudflare.mjs';
import { say } from './lib/tokens.mjs';
import { waitFor, workers } from './lib/workers.mjs';

const NAME = 'otb-exp-names';
const cf = cloudflare();
const w = workers(cf, await cf.accountId());

/** A start module that answers every request with a text put together from the other modules. */
const start = (importLine) => `${importLine}\nexport default { fetch: () => new Response(text) };`;

/** Each way to try: the modules to upload, and the answer the program gives if the imports really work. */
const ways = {
  'module "sdk", imported from the top folder': {
    expected: 'A:sdk',
    modules: { 'start.js': start(`import { name } from 'sdk'; const text = 'A:' + name;`), sdk: `export const name = 'sdk';` },
  },
  'module "sdk", imported from tgcloud/handlers/': {
    expected: 'B:sdk',
    modules: {
      'start.js': start(`import { text } from './tgcloud/handlers/message.js';`),
      'tgcloud/handlers/message.js': `import { name } from 'sdk'; export const text = 'B:' + name;`,
      sdk: `export const name = 'sdk';`,
    },
  },
  'module "sdk/db", imported from tgcloud/handlers/': {
    expected: 'C:sdk/db',
    modules: {
      'start.js': start(`import { text } from './tgcloud/handlers/message.js';`),
      'tgcloud/handlers/message.js': `import { name } from 'sdk/db'; export const text = 'C:' + name;`,
      'sdk/db': `export const name = 'sdk/db';`,
    },
  },
  'both "sdk" and "sdk/db", with a relative import of a neighbour': {
    expected: 'D:sdk+sdk/db+lib',
    modules: {
      'start.js': start(`import { text } from './tgcloud/handlers/message.js';`),
      'tgcloud/handlers/message.js':
        `import { a } from 'sdk'; import { b } from 'sdk/db'; import { c } from '../lib/words.js';\n` +
        `export const text = 'D:' + [a, b, c].join('+');`,
      'tgcloud/lib/words.js': `export const c = 'lib';`,
      sdk: `export const a = 'sdk';`,
      'sdk/db': `export const b = 'sdk/db';`,
    },
  },
  'import rewritten to a relative path (the fallback)': {
    expected: 'E:sdk',
    modules: {
      'start.js': start(`import { text } from './tgcloud/handlers/message.js';`),
      'tgcloud/handlers/message.js': `import { name } from '../../shared/sdk.js'; export const text = 'E:' + name;`,
      'shared/sdk.js': `export const name = 'sdk';`,
    },
  },
  'bot file untouched, plus small forwarding modules in its folder': {
    expected: 'F:sdk+sdk/db',
    modules: {
      'start.js': start(`import { text } from './tgcloud/handlers/message.js';`),
      'tgcloud/handlers/message.js':
        `import { a } from 'sdk'; import { b } from 'sdk/db'; export const text = 'F:' + [a, b].join('+');`,
      // Cloudflare looks for 'sdk' next to the importing file, so we put a module there that passes
      // everything on from the real one.
      'tgcloud/handlers/sdk': `export * from '../../shared/sdk.js';`,
      'tgcloud/handlers/sdk/db': `export * from '../../../shared/db.js';`,
      'shared/sdk.js': `export const a = 'sdk';`,
      'shared/db.js': `export const b = 'sdk/db';`,
    },
  },
};

/** Try one way in a test program of its own, and return the lines to print. */
async function attempt([what, { expected, modules }], number) {
  const name = `${NAME}-${number}`;
  const lines = [`\n${what}`];
  try {
    const program = await w.ensureProgram(name);
    await w.uploadVersion(name, 'start.js', modules);
    lines.push('   upload: accepted');
    const answer = await waitFor(program.subdomain.url, (status, body) => body === expected, 60_000);
    lines.push(
      answer.ready
        ? `   works: yes, after ${answer.ms} ms`
        : `   works: NO after ${answer.ms} ms, last answer ${answer.status} ${answer.body.slice(0, 200)}`,
    );
  } catch (error) {
    lines.push(`   REFUSED. ${error.message.trim()}`);
  } finally {
    // `finally` runs even if something above failed, so no test program stays behind.
    await w.removeProgram(name);
  }
  return lines;
}

// Promise.all runs every attempt at the same time. Each has its own program, so they can't disturb each
// other, and the whole experiment takes as long as the slowest attempt instead of the sum of all.
const reports = await Promise.all(Object.entries(ways).map(attempt));
for (const lines of reports) say(lines.join('\n'));
say('\nTest programs deleted. Still in the account:', await w.listOurs());
