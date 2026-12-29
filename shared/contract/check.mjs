/**
 * Checks a whole bot folder against the contract and says in plain words what is wrong.
 *
 * Usage: node shared/contract/check.mjs path/to/the/bot
 *
 * It never runs the bot's code, so it is safe to use on a stranger's bot. It finds mistakes; it can't tell
 * whether a bot is honest. That still needs a person who reads the code.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { CONTRACT, SDK_NAMES, UPDATE_TYPES, checkDescription, isKnownContract, worksInGroups } from './bot-json.js';

/** Things Telegram's `sdk` has and the contract doesn't have yet. They deserve a clearer message. */
const LATER_NAMES = ['db', 'fetch', 'cache', 'tasks', 'FormData', 'EndpointError', 'TaskError', 'CacheError'];

/**
 * Words that point to something a bot shouldn't use. This is a simple text search, so it can be wrong in
 * both directions. That is why it gives warnings and not errors.
 */
const SUSPICIOUS = [
  [/\bfetch\s*\(/, `fetch: contract ${CONTRACT} has no web requests`],
  [/\b(XMLHttpRequest|WebSocket|EventSource)\b/, `a web connection: contract ${CONTRACT} has no web requests`],
  [/\bgetFileStream\b/, 'getFileStream: the contract has only getFileContent'],
  [/\bset(Timeout|Interval)\s*\(/, 'a timer: Telegram Serverless has none'],
  [/\b(process|Buffer|crypto|caches)\s*\./, 'something that Telegram Serverless doesn\'t promise to have'],
  [/\brequire\s*\(/, 'require: use import instead'],
  [/\bimport\s*\(/, 'import(…) inside the code: use import lines at the top of the file'],
  [/\beval\s*\(|\bnew\s+Function\b/, 'code made from text: Cloudflare forbids it, and nobody can review it'],
  [/\bglobalThis\b/, 'globalThis: a bot should need only what it imports'],
];

/** List every file below a folder, with / between the names on every operating system. */
function listFiles(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => ({
      path: relative(folder, join(entry.parentPath, entry.name)).split(sep).join('/'),
      // A symbolic link only points to a file somewhere else, maybe outside the bot.
      isLink: entry.isSymbolicLink(),
    }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** Is this path, relative to tgcloud/, a place where the contract allows code? Returns the problem, or null. */
function checkPlace(path) {
  const parts = path.split('/');
  if (!path.endsWith('.js')) return 'only .js files belong here';
  if (parts[0] === 'lib' && parts.length > 1) return null;
  if (parts[0] === 'handlers') {
    if (parts.length !== 2) return 'handlers/ can\'t have folders inside';
    const type = parts[1].slice(0, -'.js'.length);
    return UPDATE_TYPES.includes(type) ? null
      : `contract ${CONTRACT} can't handle "${type}". It knows: ${UPDATE_TYPES.join(', ')}`;
  }
  if (['endpoints', 'tasks', 'schema.js'].includes(parts[0])) return `contract ${CONTRACT} doesn't have ${parts[0]} yet`;
  return 'code belongs in handlers/ or lib/';
}

/**
 * Check the code itself: does every file make sense to JavaScript, and does every import lead somewhere?
 *
 * Node's `vm` can read a module and connect its imports without running it. We use that instead of our own
 * search for import lines, because JavaScript itself doesn't get confused by comments or texts.
 *
 * @param {Record<string, string>} files path relative to tgcloud/ -> code
 * @param {number} contract the version that the bot was written for. It decides what 'sdk' has
 * @returns {Promise<string[]>} the problems in words
 */
async function checkCode(files, contract) {
  // A Set keeps every message only once, although several files may lead to the same problem.
  const problems = new Set();
  const wrongNames = []; // imports of something that the other file doesn't export; see below

  for (const start of Object.keys(files)) {
    const modules = {}; // every file read so far, so that files importing each other don't go on forever
    let allFound = true;

    /** Write down a problem and give Node an empty module instead, so that the check can go on. */
    const giveUp = (message) => {
      problems.add(message);
      allFound = false;
      return new vm.SyntheticModule([], () => {}, { identifier: 'nothing' });
    };

    /** Turn one file into a module. That works only if it is valid JavaScript. */
    const load = (path) => {
      const identifier = `tgcloud/${path}`;
      try {
        modules[path] ??= new vm.SourceTextModule(files[path], { identifier });
      } catch (error) {
        modules[path] = giveUp(`${identifier}${lineOfSyntaxError(files[path])}: ${error.message}`);
      }
      return modules[path];
    };

    /** Called by Node for every import: find the module that `name` means, seen from the file `from`. */
    const find = (name, from) => {
      if (name === 'sdk') {
        // A stand-in that has the right names and no content. That is enough to check the import lines.
        return new vm.SyntheticModule(SDK_NAMES[contract], () => {}, { identifier: 'sdk' });
      }
      const where = `${from.identifier}: import from '${name}'`;
      if (!/^\.\.?\//.test(name)) {
        return giveUp(`${where}: only 'sdk' and your own files (starting with ./ or ../) can be imported`);
      }
      const path = posix.join(posix.dirname(from.identifier), name);
      if (!path.startsWith('tgcloud/')) return giveUp(`${where}: this leads outside tgcloud/`);
      if (!name.endsWith('.js')) return giveUp(`${where}: the name must end in .js`);
      const inside = path.slice('tgcloud/'.length);
      if (!Object.hasOwn(files, inside)) return giveUp(`${where}: there is no file ${path}`);
      return load(inside);
    };

    try {
      const module = load(start);
      await module.link(find); // connects all imports, and fails if a file doesn't export what is asked of it
      // The namespace is the list of everything a module exports. Looking at the names runs nothing.
      if (allFound && start.startsWith('handlers/') && !Reflect.ownKeys(module.namespace).includes('default')) {
        problems.add(`tgcloud/${start}: must have "export default" followed by the function that handles the event`);
      }
    } catch (error) {
      // If something wasn't found, that is already written down, and this error is only a consequence of it.
      if (allFound) wrongNames.push({ start, reached: Object.keys(modules), message: explain(error, contract) });
    }
  }

  // For a wrong name, Node doesn't say in which file it is, and every file that imports the bad one fails as
  // well. We want to name only the bad one. So we begin with the files that reach the fewest others, and
  // skip a file if the same message was already given for a file it reaches.
  wrongNames.sort((a, b) => a.reached.length - b.reached.length);
  const reported = [];
  for (const one of wrongNames) {
    if (reported.some((r) => r.message === one.message && one.reached.includes(r.start))) continue;
    reported.push(one);
    problems.add(`tgcloud/${one.start}: ${one.message}`);
  }
  return [...problems];
}

/**
 * Find the line of a syntax error. `vm` doesn't tell, but Node's own syntax check does: it prints
 * "[stdin]:12" for line 12. It only reads the code and doesn't run it.
 *
 * @returns {string} for example ", line 12", or nothing if the code is fine
 */
function lineOfSyntaxError(code) {
  // The code goes in through "standard input", as if someone typed it, so no temporary file is needed.
  const check = spawnSync(process.execPath, ['--input-type=module', '--check', '-'], { input: code, encoding: 'utf8' });
  const line = check.stderr.match(/^\[stdin\]:(\d+)/)?.[1];
  return line ? `, line ${line}` : '';
}

/** Turn an error from JavaScript into one plain sentence. */
function explain(error, contract) {
  const missing = error.message.match(/module 'sdk' does not provide an export named '(\w+)'/)?.[1];
  if (!missing) return error.message;
  // The bot names an older version than the first one that has this. Raising the number is all it takes.
  const since = Object.keys(SDK_NAMES).find((version) => SDK_NAMES[version].includes(missing));
  if (since) return `"${missing}" from 'sdk' needs contract ${since}. Write "contract": ${since} in bot.json`;
  return LATER_NAMES.includes(missing)
    ? `"${missing}" from 'sdk' isn't in contract ${CONTRACT} yet`
    : `'sdk' has no "${missing}". Contract ${contract} has: ${SDK_NAMES[contract].join(', ')}`;
}

/** Remove comments, roughly, so that a comment about `fetch` doesn't cause a warning. */
const withoutComments = (code) => code.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/.*$/gm, ' ');

/**
 * Check a bot folder.
 *
 * @param {string} folder
 * @returns {Promise<{ errors: string[], warnings: string[], contract: number }>} errors must be fixed; warnings must be
 *   looked at. `contract` is the version that the bot was checked against
 */
export async function checkBot(folder) {
  const errors = [];
  const warnings = [];
  // If bot.json doesn't name a version that we know, the code is judged by the newest one.
  let contract = CONTRACT;
  let inGroups = false; // does the bot work in groups?

  // --- The files every repo needs ------------------------------------------------
  for (const name of ['README.md', 'LICENSE']) {
    if (!existsSync(join(folder, name))) errors.push(`${name}: this file is missing`);
  }
  if (!existsSync(join(folder, 'tests')) || listFiles(join(folder, 'tests')).length === 0) {
    errors.push('tests/: the bot needs at least one test');
  }

  // --- The description -------------------------------------------------------------
  if (!existsSync(join(folder, 'bot.json'))) errors.push('bot.json: this file is missing');
  else {
    try {
      const description = JSON.parse(readFileSync(join(folder, 'bot.json'), 'utf8'));
      errors.push(...checkDescription(description));
      if (isKnownContract(description?.contract)) contract = description.contract;
      inGroups = worksInGroups(description);
    } catch (error) {
      errors.push(`bot.json: this isn't valid JSON (${error.message})`);
    }
  }

  // --- The code ----------------------------------------------------------------------
  const code = {};
  const root = join(folder, 'tgcloud');
  for (const { path, isLink } of existsSync(root) ? listFiles(root) : []) {
    const problem = isLink ? 'links to other files aren\'t allowed' : checkPlace(path);
    if (problem) errors.push(`tgcloud/${path}: ${problem}`);
    else code[path] = readFileSync(join(root, path), 'utf8');
  }
  // The owner link arrives as a message, so a bot that can't receive messages could never greet its owner.
  if (!code['handlers/message.js']) errors.push('tgcloud/handlers/message.js: this file is missing or empty');
  if (code['handlers/inline_query.js'] && !inGroups) {
    errors.push('tgcloud/handlers/inline_query.js: only for bots with "contract": 3 and "access": ["owner", "group"]');
  }
  errors.push(...await checkCode(code, contract));
  for (const [path, text] of Object.entries(code)) {
    for (const [pattern, what] of SUSPICIOUS) {
      if (pattern.test(withoutComments(text))) warnings.push(`tgcloud/${path}: seems to use ${what}`);
    }
  }
  return { errors, warnings, contract };
}

/** The command: check the folder given on the command line and print the result. */
async function main() {
  const folder = process.argv[2];
  if (!folder || !existsSync(folder)) {
    console.error('Usage: node shared/contract/check.mjs path/to/the/bot');
    process.exitCode = 2;
    return;
  }
  const { errors, warnings, contract } = await checkBot(resolve(folder));
  for (const error of errors) console.log(`ERROR    ${error}`);
  for (const warning of warnings) console.log(`WARNING  ${warning}`);
  console.log(errors.length
    ? `\nThis bot doesn't follow contract ${contract} yet: ${errors.length} to fix.`
    : `\nThis bot follows contract ${contract}.${warnings.length ? ' Please look at the warnings.' : ''}`);
  process.exitCode = errors.length ? 1 : 0;
}

// True only when this file was started as a command, and not when a test imports it.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (vm.SourceTextModule) await main();
  else {
    // Node hides the module reader behind a switch, so we start ourselves again with the switch on.
    const again = spawnSync(process.execPath, ['--experimental-vm-modules', '--disable-warning=ExperimentalWarning',
      ...process.argv.slice(1)], { stdio: 'inherit' });
    process.exitCode = again.status ?? 1;
  }
}
