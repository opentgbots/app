/**
 * Checks a bot's description file, bot.json, against the contract (see CONTRACT.md).
 *
 * There are three versions. A bot says in the field "contract" which one it was written for, and all are accepted. Version 2 adds files to
 * what a bot can do, and version 3 adds groups. In bot.json, only the field "access" has a new possible value in version 3.
 *
 * This file uses nothing but plain JavaScript, so it runs in Node, on a phone and on Cloudflare. The app
 * uses it before installing a bot; the checker (check.mjs) uses it to help bot authors.
 */

/** The newest contract version this code understands. */
export const CONTRACT = 3;

/**
 * The kinds of Telegram events a bot may handle. Each is a file in tgcloud/handlers/. The last one is only for bots that work in groups:
 * it brings what somebody types behind the bot's name, see `worksInGroups`.
 */
export const UPDATE_TYPES = ['message', 'edited_message', 'callback_query', 'inline_query'];

/** The kinds of access that a bot may have, for each version of the contract. */
const ACCESS = { 1: [['owner']], 2: [['owner']], 3: [['owner'], ['owner', 'group']] };

/** Does this bot work in groups? Takes the content of bot.json, which may still have mistakes. */
export const worksInGroups = (description) =>
  description?.contract >= 3 && Array.isArray(description.access) && description.access.includes('group');

/**
 * The names a bot may import from 'sdk', for each version of the contract. A later version only ever adds names, so the same
 * shared code serves the bots of all versions.
 * @type {Record<number, string[]>}
 */
export const SDK_NAMES = {
  1: ['api', 'BotApiError', 'kv', 'KvError'],
  2: ['api', 'BotApiError', 'kv', 'KvError', 'InputFile'],
  3: ['api', 'BotApiError', 'kv', 'KvError', 'InputFile'],
};

/** Do we know this version? `Object.hasOwn` alone would also accept the text "1", so we ask for a number first. */
export const isKnownContract = (version) => Number.isInteger(version) && Object.hasOwn(SDK_NAMES, version);

/** True for a text that has something in it and is no longer than `max` characters. */
const isText = (value, max) => typeof value === 'string' && value.trim() !== '' && value.length <= max;

/** True for a text that fits a pattern. Without the first check, JavaScript would turn null into "null" and accept it. */
const fits = (value, pattern) => typeof value === 'string' && pattern.test(value);

/** True for an object written with { }, but not for a list or null, which JavaScript also calls objects. */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * For each type of question: does this answer fit? The app can use the same rules for what people type.
 * @type {Record<string, (answer: unknown, question: object) => boolean>}
 */
export const ANSWER_FITS = {
  text: (answer) => typeof answer === 'string',
  // isFinite is false for "not a number" and for infinity, which can't be stored.
  number: (answer) => Number.isFinite(answer),
  yes_no: (answer) => typeof answer === 'boolean',
  choice: (answer, question) => Array.isArray(question.options) && question.options.includes(answer),
};

/** Say which fields are missing from an object, and which don't belong there. */
function compareFields(object, required, optional, where) {
  const known = [...required, ...optional];
  return [
    ...required.filter((name) => !(name in object)).map((name) => `${where}: the field "${name}" is missing`),
    ...Object.keys(object).filter((name) => !known.includes(name))
      .map((name) => `${where}: unknown field "${name}". Is it a typing mistake?`),
  ];
}

/** Check one question of `setup`. Returns the problems in words. */
function checkQuestion(question, number) {
  const where = `bot.json, setup question ${number}`;
  if (!isObject(question)) return [`${where}: must be an object written with { }`];
  const problems = compareFields(question, ['id', 'label', 'type', 'default', 'secret'], ['options'], where);
  /** Report a field that is there but wrong. A missing field has already been reported above. */
  const need = (field, correct, rule) => {
    if (field in question && !correct) problems.push(`${where}: "${field}" ${rule}`);
  };

  need('id', fits(question.id, /^[a-z][a-z0-9_]{0,31}$/), 'must be small letters, digits and _, starting with a letter');
  need('label', isText(question.label, 200), 'must be the question as people read it, up to 200 characters');
  // Object.hasOwn looks only at our own four types; plain `in` would also accept words like "toString".
  const knownType = typeof question.type === 'string' && Object.hasOwn(ANSWER_FITS, question.type);
  need('type', knownType, `must be one of: ${Object.keys(ANSWER_FITS).join(', ')}`);
  need('secret', question.secret === false, `must be false: contract ${CONTRACT} has no secret answers yet`);

  if (question.type === 'choice') {
    const { options } = question;
    // A Set drops duplicates, so a smaller Set means that an option appears twice.
    const good = Array.isArray(options) && options.length >= 2 && options.every((option) => isText(option, 100))
      && new Set(options).size === options.length;
    if (!good) problems.push(`${where}: "options" must list at least two different texts`);
  } else if ('options' in question) {
    problems.push(`${where}: "options" belongs only to the type "choice"`);
  }
  if (knownType) {
    need('default', question.default === null || ANSWER_FITS[question.type](question.default, question),
      `must be a valid answer for the type "${question.type}", or null if the person must answer`);
  }
  return problems;
}

/**
 * Check a whole description.
 *
 * @param {unknown} bot the content of bot.json, already turned from text into an object
 * @returns {string[]} the problems in words; an empty list means that the description is fine
 */
export function checkDescription(bot) {
  if (!isObject(bot)) return ['bot.json: must contain one object written with { }'];
  // A newer contract may have other rules, so nothing else can be judged.
  if (Number.isInteger(bot.contract) && bot.contract > CONTRACT) {
    return [`bot.json: this bot needs contract ${bot.contract}, but this version of OpenTgBots knows only ${CONTRACT}. Update OpenTgBots`];
  }

  const problems = compareFields(bot, ['contract', 'id', 'name', 'description', 'version', 'access', 'setup',
    'websites', 'stores', 'schedules', 'reads_all_messages'], [], 'bot.json');
  const need = (field, correct, rule) => {
    if (field in bot && !correct) problems.push(`bot.json: "${field}" ${rule}`);
  };

  need('contract', isKnownContract(bot.contract), `must be one of these numbers: ${Object.keys(SDK_NAMES).join(', ')}`);
  // The id becomes part of a web address, where only these characters are allowed.
  need('id', fits(bot.id, /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/),
    'must have 3 to 32 small letters, digits and -, start with a letter and not end with -');
  need('name', isText(bot.name, 64), 'must be a text of up to 64 characters');
  need('description', isText(bot.description, 200) && !bot.description.includes('\n'),
    'must be one line of up to 200 characters');
  // 1.0.0 is fine; 01.0.0 and 1.0 are not. This keeps "which version is newer?" easy to answer.
  need('version', fits(bot.version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/), 'must look like "1.0.0"');
  // Written as JSON, two lists are easy to compare. With an unknown contract number, which is reported above, the newest rules count.
  const allowed = ACCESS[isKnownContract(bot.contract) ? bot.contract : CONTRACT].map((list) => JSON.stringify(list));
  need('access', allowed.includes(JSON.stringify(bot.access)),
    `must be ${allowed.join(' or ')}${allowed.length === 1 ? '. For groups, write "contract": 3' : ''}`);
  need('websites', Array.isArray(bot.websites) && bot.websites.length === 0,
    `must be []: contract ${CONTRACT} has no web requests yet`);
  need('stores', Array.isArray(bot.stores) && bot.stores.every((line) => isText(line, 200)),
    'must be a list of plain sentences, each up to 200 characters');
  need('schedules', isObject(bot.schedules) && Object.keys(bot.schedules).length === 0,
    `must be {}: contract ${CONTRACT} has no schedules yet`);
  need('reads_all_messages', bot.reads_all_messages === false, `must be false: contract ${CONTRACT} lets no bot read everything in a group`);

  need('setup', Array.isArray(bot.setup), 'must be a list, or [] if there are no questions');
  if (Array.isArray(bot.setup)) {
    bot.setup.forEach((question, index) => problems.push(...checkQuestion(question, index + 1)));
    const ids = bot.setup.map((question) => question?.id);
    for (const id of new Set(ids.filter((id, index) => id !== undefined && ids.indexOf(id) !== index))) {
      problems.push(`bot.json: two setup questions have the id "${id}"`);
    }
  }
  return problems;
}
