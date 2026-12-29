/** Tests for the contract: the description check (bot-json.js) and the bot checker (check.mjs). */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createKv } from '../shared/adapter/kv.js';
import { CONTRACT, SDK_NAMES, UPDATE_TYPES, checkDescription } from '../shared/contract/bot-json.js';
import { checkBot } from '../shared/contract/check.mjs';

/** A correct description. Each test changes one thing in a copy of it. */
const good = {
  contract: 1, id: 'test-bot', name: 'Test Bot', description: 'Says hello.', version: '1.0.0', access: ['owner'],
  setup: [], websites: [], stores: ['How many messages you sent.'], schedules: {}, reads_all_messages: false,
};
const question = { id: 'currency', label: 'Which currency?', type: 'choice', options: ['EUR', 'USD'], default: 'EUR', secret: false };

/** Check that there is exactly one problem and that its text matches. */
function oneProblem(problems, pattern) {
  assert.equal(problems.length, 1, `expected one problem, got: ${JSON.stringify(problems)}`);
  assert.match(problems[0], pattern);
}

test('a correct description has no problems', () => {
  assert.deepEqual(checkDescription(good), []);
  const setup = [question, { id: 'limit', label: 'Limit?', type: 'number', default: null, secret: false },
    { id: 'loud', label: 'Loud?', type: 'yes_no', default: false, secret: false },
    { id: 'title', label: 'Title?', type: 'text', default: '', secret: false }];
  assert.deepEqual(checkDescription({ ...good, setup }), []);
});

test('every field is required, and unknown fields are refused', () => {
  for (const field of Object.keys(good)) {
    const { [field]: _, ...rest } = good; // a copy without this one field
    oneProblem(checkDescription(rest), new RegExp(`"${field}" is missing`));
  }
  oneProblem(checkDescription({ ...good, web_sites: [] }), /unknown field "web_sites"/);
});

test('wrong values are refused', () => {
  const wrong = {
    contract: [0, '1', '2', 1.5, null], id: ['ab', 'Test', '1bot', 'bot-', 'a'.repeat(33), 'a_b', 7, null],
    name: ['', ' ', 'x'.repeat(65), 5], description: ['', 'two\nlines', 'x'.repeat(201), null],
    version: ['1.0', '01.0.0', 'v1.0.0', '1.0.0-beta', 1], access: [[], ['people'], ['owner', 'group'], 'owner'],
    websites: [['example.com'], {}, null], stores: ['text', [''], [5]], schedules: [[], { daily: {} }, null],
    reads_all_messages: [true, 'false', null], setup: [{}, null],
  };
  for (const [field, values] of Object.entries(wrong)) {
    for (const value of values) oneProblem(checkDescription({ ...good, [field]: value }), new RegExp(`"${field}"`));
  }
  for (const value of [null, [], 'text', 1]) oneProblem(checkDescription(value), /one object/);
});

test('a bot for a newer contract gets only the advice to update', () => {
  oneProblem(checkDescription({ contract: 4, something: 'new' }), /needs contract 4.*Update OpenTgBots/);
});

test('bots for all versions of the contract are accepted', () => {
  assert.equal(CONTRACT, 3);
  for (const contract of [1, 2, 3]) assert.deepEqual(checkDescription({ ...good, contract }), []);
});

test('groups need contract 3, and never everything that is written there', () => {
  const groups = { ...good, contract: 3, access: ['owner', 'group'] };
  assert.deepEqual(checkDescription(groups), []);
  for (const contract of [1, 2]) oneProblem(checkDescription({ ...groups, contract }), /"access" must be \["owner"\]. For groups, write "contract": 3/);
  for (const access of [['group'], ['group', 'owner'], ['owner', 'group', 'group'], ['owner', 'people'], [], 'group', null]) {
    oneProblem(checkDescription({ ...groups, access }), /"access" must be \["owner"\] or \["owner","group"\]/);
  }
  oneProblem(checkDescription({ ...groups, reads_all_messages: true }), /"reads_all_messages" must be false/);
});

test('only a bot for groups may handle what people type behind its name', async () => {
  const files = (change) => ({ 'tgcloud/handlers/inline_query.js': 'export default () => {};', 'bot.json': JSON.stringify({ ...good, ...change }) });
  assert.deepEqual(await checkFiles(files({ contract: 3, access: ['owner', 'group'] })), { errors: [], warnings: [], contract: 3 });
  for (const change of [{}, { contract: 2 }, { contract: 3 }]) oneProblem((await checkFiles(files(change))).errors, /inline_query.js: only for bots with "contract": 3/);
});

test('wrong setup questions are refused', () => {
  const wrong = [
    [{ id: 'Currency' }, /"id"/], [{ label: '' }, /"label"/], [{ secret: true }, /"secret"/], [{ default: 'GBP' }, /"default"/],
    [{ type: 'toString', options: undefined }, /"type"/], [{ colour: 1 }, /unknown field "colour"/],
  ];
  for (const [change, pattern] of wrong) {
    const changed = { ...question, ...change };
    if (changed.options === undefined) delete changed.options;
    oneProblem(checkDescription({ ...good, setup: [changed] }), pattern);
  }
  for (const options of [['EUR'], ['EUR', 'EUR'], 'EUR']) {
    assert.match(checkDescription({ ...good, setup: [{ ...question, options }] }).join(), /at least two different/);
  }
  oneProblem(checkDescription({ ...good, setup: [{ ...question, type: 'text' }] }), /"options" belongs only/);
  oneProblem(checkDescription({ ...good, setup: [{ id: 'n', label: 'N?', type: 'number', default: '5', secret: false }] }), /"default"/);
  oneProblem(checkDescription({ ...good, setup: [question, question] }), /two setup questions/);
  oneProblem(checkDescription({ ...good, setup: ['currency'] }), /question 1/);
});

/** Write a bot into a temporary folder, check it, and delete the folder again. `files` adds or replaces files. */
async function checkFiles(files = {}, prepare = () => {}) {
  const folder = mkdtempSync(join(tmpdir(), 'otb-test-'));
  const all = {
    'bot.json': JSON.stringify(good), 'README.md': 'x', LICENSE: 'x', 'tests/bot.test.mjs': 'x',
    'tgcloud/handlers/message.js': 'export default async () => {};',
    ...files,
  };
  try {
    for (const [path, text] of Object.entries(all)) {
      if (text === null) continue; // null means: leave this file out
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), text);
    }
    prepare(folder);
    return await checkBot(folder);
  } finally {
    rmSync(folder, { recursive: true });
  }
}
const handler = (code) => ({ 'tgcloud/handlers/message.js': code });

test('a correct bot is accepted without warnings', async () => {
  const result = await checkFiles({
    ...handler(`import { api, kv, BotApiError, KvError } from 'sdk';
      import { a } from '../lib/deep/a.js';
      // A comment about fetch( is fine, and so is an import in it: import x from 'zod';
      export default async function (message) { await api.sendMessage({ chat_id: a, text: "import y from 'zod'" }); }`),
    // Two files that import each other are allowed in JavaScript.
    'tgcloud/lib/deep/a.js': `import { b } from '../b.js'; export const a = 1; export const c = () => b;`,
    'tgcloud/lib/b.js': `import { a } from './deep/a.js'; export const b = () => a;`,
  });
  assert.deepEqual(result, { errors: [], warnings: [], contract: 1 });
});

test('sending files needs contract 2', async () => {
  const code = handler(`import { api, InputFile } from 'sdk';
    export default (message) => api.sendPhoto({ chat_id: message.chat.id, photo: new InputFile(new Uint8Array(1), 'a.png') });`);
  const two = { 'bot.json': JSON.stringify({ ...good, contract: 2 }) };
  assert.deepEqual(await checkFiles({ ...code, ...two }), { errors: [], warnings: [], contract: 2 });
  oneProblem((await checkFiles(code)).errors, /message.js: "InputFile" from 'sdk' needs contract 2. Write "contract": 2 in bot.json/);
  // A bot that names no version is judged by the newest one, so that only the real mistake is reported.
  oneProblem((await checkFiles({ ...code, 'bot.json': JSON.stringify({ ...good, contract: 'two' }) })).errors, /"contract" must be one of/);
});

test('receiving files is fine, but only as a whole', async () => {
  const two = { 'bot.json': JSON.stringify({ ...good, contract: 2 }) };
  const receive = (method) => checkFiles({ ...two, ...handler(`import { api } from 'sdk'; export default () => api.${method}('x');`) });
  assert.deepEqual(await receive('getFileContent'), { errors: [], warnings: [], contract: 2 });
  // Telegram has this one, but the contract doesn't. The author should hear of that before a person does.
  const { errors, warnings } = await receive('getFileStream');
  assert.deepEqual(errors, []);
  oneProblem(warnings, /getFileStream/);
});

test('missing files are reported', async () => {
  for (const name of ['README.md', 'LICENSE', 'bot.json', 'tgcloud/handlers/message.js', 'tests/bot.test.mjs']) {
    const { errors } = await checkFiles({ [name]: null });
    oneProblem(errors, name.startsWith('tests/') ? /at least one test/ : new RegExp(`${name}.*missing`));
  }
  oneProblem((await checkFiles({ 'bot.json': '{ "contract": 1, }' })).errors, /isn't valid JSON/);
});

test('code in the wrong place is reported', async () => {
  const wrong = {
    'tgcloud/util.js': /handlers\/ or lib\//, 'tgcloud/schema.js': /doesn't have schema.js yet/,
    'tgcloud/tasks/a.js': /doesn't have tasks yet/, 'tgcloud/handlers/channel_post.js': /can't handle "channel_post"/,
    'tgcloud/handlers/more/message.js': /can't have folders/, 'tgcloud/lib/data.json': /only .js files/,
  };
  for (const [path, pattern] of Object.entries(wrong)) {
    oneProblem((await checkFiles({ [path]: 'export default 1;' })).errors, pattern);
  }
  const linked = await checkFiles({}, (folder) => {
    mkdirSync(join(folder, 'tgcloud/lib'));
    symlinkSync('/etc/hostname', join(folder, 'tgcloud/lib/link.js'));
  });
  oneProblem(linked.errors, /links to other files/);
});

test('imports that would fail after the install are reported, with their place', async () => {
  const wrong = [
    [`import { z } from 'zod';`, /import from 'zod': only 'sdk'/],
    [`import { x } from 'cloudflare:workers';`, /only 'sdk'/],
    [`import { x } from 'sdk/db';`, /only 'sdk'/],
    [`import { x } from '../../bot.js';`, /leads outside tgcloud/],
    [`import { x } from '../lib/a';`, /must end in .js/],
    [`import { x } from '../lib/a.js';`, /no file tgcloud\/lib\/a.js/],
    [`import { fetch } from 'sdk';`, /message.js: "fetch" from 'sdk' isn't in contract 3 yet/],
    [`import { apy } from 'sdk';`, /'sdk' has no "apy"/],
  ];
  for (const [line, pattern] of wrong) {
    oneProblem((await checkFiles(handler(`${line}\nexport default () => {};`))).errors, pattern);
  }
  oneProblem((await checkFiles(handler('\nexport default async () => { await ; };'))).errors, /message.js, line 2: Unexpected token/);
  // Two files import the broken one, and it is still reported only once.
  oneProblem((await checkFiles({
    ...handler(`import '../lib/a.js'; import '../lib/b.js'; export default () => {};`),
    'tgcloud/lib/a.js': `import './b.js';`, 'tgcloud/lib/b.js': 'const = 1;',
  })).errors, /^tgcloud\/lib\/b.js, line 1/);
  // Several bad imports in one file are all reported.
  const several = await checkFiles(handler(`import 'zod'; import '../lib/a.js'; import { db } from 'sdk'; export default () => {};`));
  assert.equal(several.errors.length, 2);
  oneProblem((await checkFiles(handler('export const message = 1;'))).errors, /must have "export default"/);
  oneProblem((await checkFiles({
    ...handler(`import { b } from '../lib/a.js'; export default () => b;`), 'tgcloud/lib/a.js': 'export const a = 1;',
  })).errors, /message.js: .*does not provide an export named 'b'/);
  // The message names the file with the mistake, and not the files that import it, even in a circle.
  oneProblem((await checkFiles({
    ...handler(`import '../lib/a.js'; export default () => {};`),
    'tgcloud/lib/a.js': `import './b.js';`, 'tgcloud/lib/b.js': `import { cache } from 'sdk';`,
  })).errors, /^tgcloud\/lib\/b.js: "cache"/);
  assert.equal((await checkFiles({
    'tgcloud/lib/a.js': `import './b.js'; import { db } from 'sdk';`, 'tgcloud/lib/b.js': `import './a.js';`,
  })).errors.length, 1);
});

test('suspicious code causes a warning, not an error', async () => {
  for (const code of [`fetch('https://x.example')`, 'setTimeout(f, 5)', 'process.env', `import('./a.js')`, `eval('1')`, 'globalThis.x']) {
    const { errors, warnings } = await checkFiles(handler(`export default () => { ${code}; };`));
    assert.deepEqual(errors, []);
    assert.equal(warnings.length, 1, code);
  }
});

test('checking a bot never runs its code', async () => {
  const { errors } = await checkFiles(handler('globalThis.botCodeRan = true; export default () => {};'));
  assert.deepEqual(errors, []);
  assert.equal(globalThis.botCodeRan, undefined);
});

test('the command prints the problems and ends with an error status', () => {
  const command = fileURLToPath(new URL('../shared/contract/check.mjs', import.meta.url));
  const folder = mkdtempSync(join(tmpdir(), 'otb-test-'));
  try {
    const run = spawnSync(process.execPath, [command, folder], { encoding: 'utf8' });
    assert.equal(run.status, 1);
    assert.match(run.stdout, /ERROR {4}bot.json: this file is missing/);
    assert.equal(spawnSync(process.execPath, [command, '/does/not/exist']).status, 2);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test('CONTRACT.md says the same as the code', () => {
  const text = readFileSync(new URL('../shared/contract/CONTRACT.md', import.meta.url), 'utf8');
  /** The table row that starts with this name, or undefined. */
  const row = (name) => text.split('\n').find((line) => line.startsWith(`| \`${name}\``));
  for (const name of [...Object.keys(good), ...Object.keys(question), ...SDK_NAMES[CONTRACT]]) assert.ok(row(name), `no table row for ${name}`);
  for (const type of UPDATE_TYPES) assert.ok(text.includes(`tgcloud/handlers/${type}.js`), type);
  // The list of kv functions in the document is exactly the list of functions that exist.
  const documented = [...row('kv').matchAll(/`(\w+)`/g)].map((match) => match[1]).slice(1);
  assert.deepEqual(documented, Object.keys(createKv(() => {})));
  // The example question must be a valid one.
  const example = JSON.parse(text.match(/```json\n([\s\S]*?)```/)[1]);
  assert.deepEqual(checkDescription({ ...good, setup: [example] }), []);
});
