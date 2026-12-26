/**
 * The few Cloudflare calls that install and remove programs ("Workers") and databases ("D1").
 * Every function can be repeated safely: running it twice gives the same result as running it once.
 *
 * References:
 *   https://developers.cloudflare.com/api/workers/methods/create/
 *   https://developers.cloudflare.com/api/workers/versions/methods/create/
 *   https://developers.cloudflare.com/api/d1/methods/create/
 */

import { hide } from './tokens.mjs';

/**
 * Every program and database we make has a name that starts like this. It is how we find our own things
 * again after an interrupted install, and how we avoid touching anything else in the account.
 */
export const PREFIX = 'otb-';

/**
 * The version of Cloudflare's runtime the bots are written for. Cloudflare keeps old behaviour working for
 * programs with an old date, so this must be a fixed date and not "today".
 */
export const RUNTIME_DATE = '2026-12-01';

/** Refuse to act on anything that isn't ours. Called before every change. */
function mustBeOurs(name) {
  if (!name.startsWith(PREFIX)) throw new Error(`"${name}" doesn't start with ${PREFIX}, so it isn't ours`);
}

/**
 * @param {{ call: Function }} cloudflare from cloudflare.mjs
 * @param {string} account the account number
 */
export function workers({ call }, account) {
  const base = `/accounts/${account}`;

  /** Find one of our programs by name. Returns null if it doesn't exist. */
  async function findProgram(name) {
    try {
      return await call('GET', `${base}/workers/workers/${name}`);
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  /**
   * Make an empty program with a public address, or return the one that is already there.
   * Code is added later, as a "version".
   */
  async function ensureProgram(name) {
    mustBeOurs(name);
    const program = (await findProgram(name)) ?? (await call('POST', `${base}/workers/workers`, {
      name,
      subdomain: {
        enabled: true, // give it a public address, so that Telegram can reach it
        // By default Cloudflare also gives every old version its own public address. An old version keeps
        // working with the real database, so those extra addresses are switched off.
        previews_enabled: false,
      },
      // Cloudflare can keep a log of every request. Requests contain people's messages, so it stays off.
      observability: { enabled: false },
    }));
    // The address contains the account's public name, so it isn't printed.
    hide(new URL(program.subdomain.url).host, 'public address');
    return program;
  }

  /**
   * Upload code and connections as a new version, and send all traffic to it.
   *
   * @param {string} name the program
   * @param {string} start the module that runs first
   * @param {Record<string, string>} modules module name -> JavaScript text
   * @param {object[]} bindings connections: the database, secrets, or "inherit" to take over the old ones
   */
  async function uploadVersion(name, start, modules, bindings = []) {
    mustBeOurs(name);
    return call('POST', `${base}/workers/workers/${name}/versions?deploy=true`, {
      main_module: start,
      compatibility_date: RUNTIME_DATE,
      bindings,
      modules: Object.entries(modules).map(([moduleName, text]) => ({
        name: moduleName,
        content_type: 'application/javascript+module',
        // Base64 writes any text using only plain letters and digits, so nothing gets damaged on the way.
        content_base64: Buffer.from(text, 'utf8').toString('base64'),
      })),
    });
  }

  /** Read one version back, including its code. */
  async function readVersion(name, versionId) {
    return call('GET', `${base}/workers/workers/${name}/versions/${versionId}?include=modules`);
  }

  /** Delete a program with all its versions. Fine if it's already gone. */
  async function removeProgram(name) {
    mustBeOurs(name);
    if (await findProgram(name)) await call('DELETE', `${base}/workers/workers/${name}`);
  }

  /** Find one of our databases by its exact name. Returns null if it doesn't exist. */
  async function findDatabase(name) {
    // Cloudflare's `name` filter is a search and may return similar names, so we compare exactly here.
    const found = await call('GET', `${base}/d1/database?name=${encodeURIComponent(name)}`);
    return found.find((database) => database.name === name) ?? null;
  }

  /** Make a database, or return the one that is already there. */
  async function ensureDatabase(name) {
    mustBeOurs(name);
    return (await findDatabase(name)) ?? call('POST', `${base}/d1/database`, { name });
  }

  /** Run SQL in one of our databases. Values go in `params`, never inside the SQL text itself. */
  async function sql(databaseId, statement, params = []) {
    const [answer] = await call('POST', `${base}/d1/database/${databaseId}/query`, {
      sql: statement,
      params: params.map(String), // this call accepts only texts
    });
    return answer;
  }

  /** Delete a database and everything in it. Fine if it's already gone. */
  async function removeDatabase(name) {
    mustBeOurs(name);
    const database = await findDatabase(name);
    if (database) await call('DELETE', `${base}/d1/database/${database.uuid}`);
  }

  /** The names of everything in the account that carries our prefix. */
  async function listOurs() {
    // 100 per page is the maximum; the default of 10 could hide some of our programs.
    const programs = await call('GET', `${base}/workers/workers?per_page=100`);
    const databases = await call('GET', `${base}/d1/database?per_page=1000`);
    return {
      programs: programs.map((p) => p.name).filter((n) => n.startsWith(PREFIX)),
      databases: databases.map((d) => d.name).filter((n) => n.startsWith(PREFIX)),
    };
  }

  return {
    findProgram, ensureProgram, uploadVersion, readVersion, removeProgram,
    findDatabase, ensureDatabase, sql, removeDatabase, listOurs,
  };
}

/** Wait a number of milliseconds. */
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Keep asking a public address until its answer is the expected one. A new address or version needs a
 * moment before it works everywhere.
 *
 * @param {string} url
 * @param {(status: number, body: string) => boolean} isReady
 * @param {number} [limitMs] give up after this long
 * @returns {Promise<{ ready: boolean, ms: number, status: number, body: string }>}
 */
export async function waitFor(url, isReady, limitMs = 120_000) {
  const started = Date.now();
  let status = 0;
  let body = '';
  while (Date.now() - started < limitMs) {
    try {
      // Cloudflare blocks some programs that don't say who they are, so we send a plain name.
      const response = await fetch(url, { headers: { 'User-Agent': 'otb-experiment/1.0' } });
      status = response.status;
      body = await response.text();
      if (isReady(status, body)) return { ready: true, ms: Date.now() - started, status, body };
    } catch (error) {
      // The address may not exist yet, or its certificate isn't ready. Both are normal at first.
      body = String(error.cause?.code ?? error.message);
    }
    await sleep(1000);
  }
  return { ready: false, ms: Date.now() - started, status, body };
}
