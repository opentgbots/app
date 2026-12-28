/**
 * The developer command: installs, updates, checks and removes bots from a computer.
 *
 * It is a thin layer around installer/, which BotShelf's page uses as well. The steps for people are in
 * docs/INSTALL.md.
 *
 * Usage, in the folder of this repo: node command/otb.mjs <what to do>     (without anything, it shows the list)
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createInstaller } from '../installer/installer.js';
import { readBot, readShared } from './files.mjs';
import { CLOUDFLARE, TELEGRAM, USUAL_FILE, createTokenFile, onlyTokenFile, readTokenFile } from './tokens.mjs';

const HELP = `Usage: node command/otb.mjs <what to do>

What to do:
  prepare            make an empty token file and show where the tokens come from
  install FOLDER     install the bot in this folder, or finish an interrupted install
  update FOLDER      replace the installed bot by the version in this folder
  check FOLDER       compare the installed code with the code in this folder
  link BOT           make a new owner link, if nobody owns the bot yet
  list               show all installed bots
  remove BOT         disconnect a bot and delete it with all its data

FOLDER is a bot's folder, such as ../hello-world. BOT is a folder or the bot's id, such as hello-world.

Options:
  --tokens FILE       the token file. Needed only if you have more than ${USUAL_FILE}
  --answer ID=VALUE   answer a setup question. Repeat it for more questions
  --take-over         install: use a Telegram bot that already works for another program
  --yes               remove: don't ask before deleting`;

/** What to print when a step is done. The words on the left come from the installer. */
const STEPS = {
  'telegram-checked': 'Both tokens work',
  database: 'The database is ready',
  program: 'The program has a public address',
  uploaded: 'The code is uploaded. Now waiting until the bot answers, which can take two minutes the first time',
  address: 'The bot answers',
  connected: 'Telegram is connected',
  disconnected: 'Finished with Telegram',
  deleted: 'The program and its database are deleted',
};

/**
 * The page on Cloudflare where people create a token, with the permissions already filled in.
 * https://developers.cloudflare.com/fundamentals/api/how-to/account-owned-token-template/
 */
export function tokenLink() {
  const permissions = [
    { key: 'workers_scripts', type: 'edit' }, // programs, their secrets and their public addresses
    { key: 'd1', type: 'edit' }, // databases
  ];
  // An address may not contain characters such as { or ", so the list has to be encoded.
  return `https://dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=${
    encodeURIComponent(JSON.stringify(permissions))}&name=OpenTgBots`;
}

/** Turn a typed answer into the type that its question wants. The installer then checks whether it fits. */
export function toAnswer(question, text) {
  if (question?.type === 'number') return text.trim() === '' ? NaN : Number(text);
  if (question?.type === 'yes_no') return { yes: true, true: true, no: false, false: false }[text.toLowerCase()];
  return text;
}

/** Everything the command can do. Each function gets the installer, the tokens and what was typed. */
const actions = {
  async install({ installer, tokens, target, options }) {
    const bot = checkedBot(target);
    const answers = await collectAnswers(installer, bot, options.answer);
    const { username, link } = await installer.install(bot, {
      botToken: tokens.get(TELEGRAM), answers, takeOver: options['take-over'],
    });
    console.log(`\n${bot.description.name} is installed as @${username}.`);
    if (link) printLink(link);
    else console.log('It already has an owner, who can go on using it.');
    console.log(`\nThe bot token is no longer needed here. You can empty the line ${TELEGRAM}= in the token file.`);
  },

  async update({ installer, target, options }) {
    const bot = checkedBot(target);
    const answers = await collectAnswers(installer, bot, options.answer);
    const { from, to } = await installer.update(bot, { answers });
    console.log(from === to ? `\nVersion ${to} is installed again, with the current shared code.` : `\nUpdated from ${from} to ${to}.`);
  },

  async check({ installer, target }) {
    const bot = checkedBot(target);
    const result = await installer.check(bot);
    if (result.same) {
      console.log(`The installed code, version ${result.version}, is exactly the code in this folder.`);
      return;
    }
    process.exitCode = 1;
    console.log(`The installed code, version ${result.version}, is NOT the same as version ${bot.description.version} here:`);
    for (const { file, problem } of result.differences) console.log(`  ${problem.padEnd(8)} ${file}`);
    if (result.otherShared) {
      console.log('The bot was installed with another edition of OpenTgBots, so differences below otb/ are expected.\n'
        + 'Run "update", then check again.');
    }
  },

  async link({ installer, target }) {
    const link = await installer.newLink(botId(target));
    if (link) printLink(link);
    else console.log('This bot already has an owner, so it needs no link.');
  },

  async list({ installer }) {
    const bots = await installer.list();
    if (!bots.length) console.log('No bots are installed in this account.');
    for (const { place, version, username } of bots) {
      console.log(`${place}  ${version ? `${version}  @${username}` : 'incomplete: install it again, or remove it'}`);
    }
  },

  async remove({ installer, target, options }) {
    const id = botId(target);
    if (!options.yes) {
      // `question` prints a text and waits until the person has typed a line.
      const ask = createInterface({ input: process.stdin, output: process.stdout });
      const typed = await ask.question(`This deletes the bot and everything it remembers, for good. Type ${id} to go on: `);
      ask.close();
      if (typed.trim() !== id) throw new Error('Nothing was deleted.');
    }
    const { telegram, reason } = await installer.remove(id);
    console.log(`\n${id} is removed. The empty bot stays in BotFather until you delete it there.`);
    if (telegram === 'failed') {
      console.log(`Telegram could not be told (${reason}). That does no harm: the bot simply doesn't answer any more.`);
    }
  },
};

/** Check a bot's folder with the same checker that bot authors use, and read it. */
function checkedBot(folder) {
  if (!folder || !existsSync(join(folder, 'bot.json'))) throw new Error('Give the folder of a bot, such as ../hello-world.');
  // The checker runs as its own program, because it needs a special switch of Node.
  const checker = fileURLToPath(new URL('../shared/contract/check.mjs', import.meta.url));
  const { status, stdout, stderr } = spawnSync(process.execPath, [checker, resolve(folder)], { encoding: 'utf8' });
  if (status !== 0) throw new Error(stdout || stderr);
  return readBot(folder);
}

/** `link` and `remove` need only the bot's id. Accept a folder as well, because people will type it. */
function botId(target) {
  if (!target) throw new Error('Say which bot, for example hello-world. "list" shows all of them.');
  return existsSync(join(target, 'bot.json')) ? readBot(target).description.id : target;
}

/**
 * Put the answers to the setup questions together: what was typed after --answer, and otherwise the default.
 * The defaults are printed, so that nothing is decided silently.
 */
async function collectAnswers(installer, { description }, typed) {
  const answers = {};
  for (const one of typed) {
    const [, id, text] = one.match(/^([^=]+)=(.*)$/s) ?? [];
    if (!id) throw new Error(`Write answers like this: --answer currency=EUR (and not "${one}")`);
    answers[id] = toAnswer(description.setup.find((question) => question.id === id), text);
  }
  for (const question of await installer.openQuestions(description)) {
    if (question.id in answers) continue;
    if (question.default === null) throw new Error(`Please answer: ${question.label}\nAdd: --answer ${question.id}=…`);
    console.log(`${question.label} Using the default: ${question.default}`);
    answers[question.id] = question.default;
  }
  return answers;
}

const printLink = (link) => console.log(`\nOpen this link to become the owner. It works once, for one hour:\n${link}`);

/** Make the token file and explain what goes in it. This is the only action that needs no tokens. */
function prepare(file) {
  console.log(`${createTokenFile(file) ? 'Made an empty token file' : 'There is already a token file, which stays as it is'}: ${file}

1. Cloudflare token. Open this link, check the two permissions, create the token and copy it:
   ${tokenLink()}
2. Bot token. Write /newbot to @BotFather in Telegram and copy the token it gives you.

Paste both into the file, each after its = sign. Its folder is hidden, so open the file from the terminal with a text
editor, for example: nano ${file}`);
}

/** Read what was typed, and do it. */
async function main() {
  const { values: options, positionals: [action, target] } = parseArgs({
    allowPositionals: true,
    options: {
      tokens: { type: 'string' },
      answer: { type: 'string', multiple: true, default: [] },
      'take-over': { type: 'boolean', default: false },
      yes: { type: 'boolean', default: false },
    },
  });
  if (action === 'prepare') return prepare(resolve(options.tokens ?? USUAL_FILE));
  // Object.hasOwn, because plain `in` would also accept words such as "toString".
  if (!action || !Object.hasOwn(actions, action)) {
    console.log(HELP);
    process.exitCode = action ? 1 : 0;
    return undefined;
  }
  const file = resolve(options.tokens ?? onlyTokenFile());
  // Always say which file is used, because the file decides which account and which bot are changed.
  console.log(`Tokens from ${file}\n`);
  const tokens = readTokenFile(file);
  try {
    const installer = createInstaller({
      cloudflareToken: tokens.get(CLOUDFLARE), shared: readShared(), onStep: (step) => console.log(`- ${STEPS[step]}`),
    });
    await actions[action]({ installer, tokens, target, options });
  } catch (error) {
    // The installer never puts a token in an error. This is a second safety net.
    throw new Error(tokens.redact(error.message));
  }
  return undefined;
}

// True only when this file was started as a command, and not when a test imports it.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    // Only the message: a list of code lines helps nobody here.
    console.error(`\nSTOPPED: ${error.message}`);
    process.exitCode = 1;
  }
}
