/**
 * All calls to Cloudflare. They live in this one file, so that a change on their side is fixed in one place.
 *
 * Cloudflare calls a program a "Worker" and its database "D1". Each upload of a program's code is a "version",
 * and a "deployment" says which version runs.
 *
 * References:
 *   https://developers.cloudflare.com/api/resources/workers/subresources/beta/subresources/workers/
 *   https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/deployments/
 *   https://developers.cloudflare.com/api/resources/workers/subresources/subdomains/
 *   https://developers.cloudflare.com/api/resources/d1/subresources/database/
 */

import { InstallerError } from './errors.js';
import { toBase64 } from './package.js';

const API = 'https://api.cloudflare.com/client/v4';

/**
 * Every program and database we make has a name that starts like this. It is how we find our own things again
 * after an interrupted install, and how we avoid touching anything else in the account.
 */
export const PREFIX = 'otb-';

/**
 * The version of Cloudflare's runtime that the bots are written for. Cloudflare keeps old behaviour working for
 * programs with an old date, so this must be a fixed date and not "today".
 */
const RUNTIME_DATE = '2026-12-01';

/** Cloudflare's error numbers for "this token is wrong", which don't always come with status 401 or 403. */
const TOKEN_ERRORS = [6003, 9109, 10000];
/** Status 403 also means "you have too many programs". That has nothing to do with the token. */
const TOO_MANY_PROGRAMS = 10037;

/**
 * The page on Cloudflare where people create a token, with the permissions already filled in.
 * https://developers.cloudflare.com/fundamentals/api/how-to/account-owned-token-template/
 * @param {string} name how the token is called in Cloudflare's list, so that people find it again. Without spaces
 */
export function tokenLink(name) {
  const permissions = [
    { key: 'workers_scripts', type: 'edit' }, // programs, their secrets and their public addresses
    { key: 'd1', type: 'edit' }, // databases
  ];
  // An address may not contain characters such as { or ", so the list has to be encoded.
  return `https://dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=${
    encodeURIComponent(JSON.stringify(permissions))}&name=${encodeURIComponent(name)}`;
}

/**
 * If Cloudflare itself has a problem (status 500 and higher), we wait this long and ask again, in milliseconds. Such problems
 * are usually over after a moment. After the last try, the person is told.
 */
const RETRY_PAUSES = [1000, 3000];

/** An error answer from Cloudflare. It keeps the status and the error numbers, so callers can react to them. */
export class CloudflareError extends InstallerError {
  /**
   * @param {string} call which call failed, for example "PUT /workers/subdomain". Never with the account number
   * @param {number} status the HTTP status, for example 403
   * @param {{ code: number, message: string }[]} errors Cloudflare's own list of errors
   */
  constructor(call, status, errors) {
    const numbers = errors.map((error) => error.code);
    const badToken = !numbers.includes(TOO_MANY_PROGRAMS)
      && ([401, 403].includes(status) || numbers.some((number) => TOKEN_ERRORS.includes(number)));
    const details = errors.map((error) => `${error.message} (${error.code})`).join('; ') || 'no details given';
    let message = `Cloudflare refused ${call} with status ${status}: ${details}`;
    if (badToken) message = 'Cloudflare doesn\'t accept this token, or the token lacks a permission. Create a new one with the link.';
    // The details stay at the end. The person can ignore them, but whoever helps them needs them.
    else if (status >= 500) {
      message = `Cloudflare has a problem at the moment. It isn't your fault. Wait a few minutes, then try again. (${call}, status ${status}: ${details})`;
    }
    super(badToken ? 'cloudflare-token' : 'cloudflare', message);
    this.status = status;
    this.numbers = numbers;
  }
}

/** Refuse to change anything that isn't ours. Called before every change. */
function mustBeOurs(name) {
  if (!name.startsWith(PREFIX)) throw new Error(`"${name}" doesn't start with ${PREFIX}, so it isn't ours`);
}

/** Return the result of some work, or null if Cloudflare answers "not found". */
async function orNull(work) {
  try {
    return await work;
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

/**
 * @param {string} token the Cloudflare token
 * @param {typeof fetch} send makes web requests
 * @param {(ms: number) => Promise<void>} [pause] waits; tests change it
 */
export function createCloudflare(token, send, pause = (ms) => new Promise((done) => { setTimeout(done, ms); })) {
  // The token travels in a header, where a line break or an accented letter would cause a confusing error.
  if (!/^[\x21-\x7e]+$/.test(token)) {
    throw new InstallerError('cloudflare-token', 'This doesn\'t look like a Cloudflare token. Copy it again.');
  }

  /** Make one call and return the `result` part of the answer. */
  async function request(method, path, body, shownPath = path) {
    let response;
    try {
      response = await send(API + path, {
        method,
        // "Bearer" means: whoever carries this token may act. That's why it must stay secret.
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new InstallerError('offline', 'Cloudflare could not be reached. Check your internet connection and try again.');
    }
    // Every answer has the same shape: { success, result, errors, messages }. If something in between answers
    // with a web page instead, reading it as JSON fails, and we go on with an empty answer.
    const answer = await response.json().catch(() => ({}));
    if (!response.ok || answer.success !== true) {
      throw new CloudflareError(`${method} ${shownPath}`, response.status, answer.errors ?? []);
    }
    return answer.result;
  }

  let account; // the search for the account number. Calls that run at the same time share it

  /** Find the account number, so that nobody has to look it up. Our token link makes a token for one account. */
  async function findAccount() {
    const accounts = await request('GET', '/accounts');
    if (accounts.length !== 1) {
      throw new InstallerError('cloudflare-token', `This token should open exactly one Cloudflare account, but it `
        + `opens ${accounts.length}. Create a new one with the link.`);
    }
    return accounts[0].id;
  }

  /**
   * Do some work, and repeat it if Cloudflare itself has a problem. A refusal isn't repeated: the answer would be the same.
   *
   * Cloudflare may have done its work before the problem. So only work that can be repeated without harm belongs in here.
   */
  async function patiently(work) {
    for (const ms of RETRY_PAUSES) {
      try {
        return await work();
      } catch (error) {
        if (!(error.status >= 500)) throw error;
      }
      await pause(ms);
    }
    return work();
  }

  /** Make a call inside the account, exactly once. */
  async function callOnce(method, path, body) {
    // If the search fails, for example without internet, the next call may try again.
    account ??= patiently(findAccount).catch((error) => { account = undefined; throw error; });
    return request(method, `/accounts/${await account}${path}`, body, path);
  }

  /**
   * Make a call inside the account. If Cloudflare has a problem, it is repeated.
   *
   * That does no harm: the installer is made so that each of its steps can be repeated. Only making something new is
   * different, see `findOrMake`.
   */
  const call = (method, path, body) => patiently(() => callOnce(method, path, body));

  /**
   * Find something, or make it. After a problem, we look for it again first, because it may have been made nevertheless.
   * @param {() => Promise<object | null>} find
   * @param {() => Promise<object>} make must use `callOnce`
   */
  const findOrMake = (find, make) => patiently(async () => (await find()) ?? make());

  // --- The account's public name ---------------------------------------------------------

  /** Read the account's public name. A new account has none; Cloudflare then answers "not found". */
  const publicName = async () => (await orNull(call('GET', '/workers/subdomain')))?.subdomain ?? null;

  /**
   * The public address that a program has, or would have if it existed. Null if the account has no name yet.
   * Changes nothing.
   */
  async function addressOf(name) {
    const accountName = await publicName();
    return accountName && `https://${name}.${accountName}.workers.dev`;
  }

  /**
   * Make sure that the account has a name for its public addresses. Every program then lives at
   * <program>.<name>.workers.dev. The name stays when a bot is removed.
   */
  async function ensurePublicName() {
    if (await publicName()) return;
    for (let attempt = 1; ; attempt += 1) {
      // Anyone who sees a bot's address sees this name, so it is random and says nothing about the person.
      const random = [...crypto.getRandomValues(new Uint8Array(4))].map((byte) => byte.toString(16).padStart(2, '0'));
      try {
        await call('PUT', '/workers/subdomain', { subdomain: PREFIX + random.join('') });
        return;
      } catch (error) {
        // The name may already belong to somebody else. That is very unlikely, and three times in a row it
        // must be something else.
        if (error.code !== 'cloudflare' || attempt === 3) throw error;
      }
    }
  }

  /**
   * Try the token out: does it open one account, and may it work with databases and programs there? Fails with the code
   * "cloudflare-token" if not. It only reads, so a token that may look but not change anything is noticed later.
   */
  async function tryToken() {
    await Promise.all([call('GET', '/d1/database?per_page=1000'), publicName()]);
  }

  // --- Programs ----------------------------------------------------------------------------

  /** Find a program by name, or return null. */
  const findProgram = (name) => orNull(call('GET', `/workers/workers/${name}`));

  /** Make an empty program with a public address, or return the one that is already there. */
  async function ensureProgram(name) {
    mustBeOurs(name);
    return findOrMake(() => findProgram(name), () => callOnce('POST', '/workers/workers', {
      name,
      subdomain: {
        enabled: true, // a public address, so that Telegram can reach the bot
        // Without this, every old version would get its own public address, connected to the real database.
        previews_enabled: false,
      },
      // Cloudflare can keep a log of every request. Requests contain people's messages, so it stays off.
      observability: { enabled: false },
    }));
  }

  /**
   * Upload code as a new version and send all traffic to it.
   *
   * @param {string} name the program
   * @param {{ start: string, modules: Record<string, string>, bindings: object[], tag: string }} version
   *   `start` is the module that runs first. `bindings` are the connections: the database, the secrets, or
   *   "inherit" to take over the ones of the version before. `tag` is a note for ourselves, up to 100 bytes.
   *   `flags` switches on special behaviour of Cloudflare's runtime, and `memory` names the classes that Cloudflare keeps
   *   in memory between requests ("Durable Objects"). Bots need neither; BotShelf's own server does
   */
  async function uploadVersion(name, { start, modules, bindings, tag, flags = [], memory = [] }) {
    mustBeOurs(name);
    return call('POST', `/workers/workers/${name}/versions?deploy=true`, {
      main_module: start,
      compatibility_date: RUNTIME_DATE,
      ...(flags.length ? { compatibility_flags: flags } : {}),
      // Must be repeated with every upload; otherwise Cloudflare refuses it. "sqlite" is the only kind in the free plan.
      ...(memory.length ? { exports: Object.fromEntries(memory.map((one) => [one, { type: 'durable-object', storage: 'sqlite' }])) } : {}),
      bindings,
      annotations: { 'workers/tag': tag },
      modules: Object.entries(modules).map(([moduleName, text]) => ({
        name: moduleName,
        content_type: 'application/javascript+module',
        content_base64: toBase64(text),
      })),
    });
  }

  /**
   * Read the version that is running, or return null if the program has never had one.
   * @param {boolean} [withCode] also return the code
   */
  async function runningVersion(name, withCode = false) {
    // The version uploaded last isn't always the running one, so we ask which one gets the traffic. The newest
    // deployment comes first in the list, and only that one counts.
    const answer = await orNull(call('GET', `/workers/scripts/${name}/deployments`));
    const versions = answer?.deployments?.[0]?.versions ?? [];
    if (versions.length === 0) return null;
    if (versions.length > 1) {
      throw new InstallerError('cloudflare', 'Two versions of this program are running at once. OpenTgBots never does '
        + 'that, so somebody changed it by hand.');
    }
    return call('GET', `/workers/workers/${name}/versions/${versions[0].version_id}${withCode ? '?include=modules' : ''}`);
  }

  /** Delete a program with all its versions. Fine if it's already gone. */
  async function removeProgram(name) {
    mustBeOurs(name);
    await orNull(call('DELETE', `/workers/workers/${name}`));
  }

  // --- Databases -----------------------------------------------------------------------------

  /** Find a database by its exact name, or return null. */
  async function findDatabase(name) {
    // Cloudflare's `name` filter is a search and may return similar names, so we compare exactly.
    const found = await call('GET', `/d1/database?per_page=1000&name=${encodeURIComponent(name)}`);
    return found.find((database) => database.name === name) ?? null;
  }

  /** Make a database, or return the one that is already there. */
  async function ensureDatabase(name) {
    mustBeOurs(name);
    return findOrMake(() => findDatabase(name), () => callOnce('POST', '/d1/database', { name }));
  }

  /**
   * Run SQL in a database. Values go in `values`, never inside the SQL text, so that a value can't be mistaken
   * for a command. It may run twice if Cloudflare has a problem, so a statement must do no harm the second time.
   *
   * @returns {Promise<{ results: object[], meta: { changes: number } }>}
   */
  async function sql(database, statement, values = []) {
    const [answer] = await call('POST', `/d1/database/${database.uuid}/query`, {
      sql: statement,
      params: values.map(String), // this call accepts only texts
    });
    return answer;
  }

  /** Delete a database and everything in it. Fine if it's already gone. */
  async function removeDatabase(name) {
    mustBeOurs(name);
    const database = await findDatabase(name);
    if (database) await orNull(call('DELETE', `/d1/database/${database.uuid}`));
  }

  // --- Everything that is ours -----------------------------------------------------------------

  /** The names of all databases that carry our prefix. */
  const listDatabases = async () => (await call('GET', '/d1/database?per_page=1000'))
    .map((database) => database.name).filter((name) => name.startsWith(PREFIX));

  return {
    tryToken, addressOf, ensurePublicName, findProgram, ensureProgram, uploadVersion, runningVersion, removeProgram,
    findDatabase, ensureDatabase, sql, removeDatabase, listDatabases,
  };
}
