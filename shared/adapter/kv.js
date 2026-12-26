/**
 * `kv`: remembers values under a name, as on Telegram Serverless. It keeps them in one table of the bot's
 * Cloudflare database (D1).
 *
 * What it must do: https://core.telegram.org/bots/serverless#cache-and-key-value-storage
 *
 * Every function that changes something does it in one SQL statement. The database runs statements one after
 * the other, so two messages that arrive at the same moment can't undo each other's work.
 */

/** The table. The installer runs this; repeating it changes nothing. */
export const KV_TABLE = `
  CREATE TABLE IF NOT EXISTS otb_kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,  -- the value as JSON text
    expires_at INTEGER    -- when it stops existing, in seconds since 1970, or NULL for never
  );
  CREATE INDEX IF NOT EXISTS otb_kv_expires ON otb_kv (expires_at) WHERE expires_at IS NOT NULL;`;

// Telegram's limits.
const MAX_KEY = 128; // characters
const MAX_VALUE = 64 * 1024; // bytes of JSON text
const MAX_TTL = 30 * 24 * 60 * 60; // 30 days, in seconds
const MAX_MANY = 100; // keys in one getMany

/** The storage refused a call. `type` says why, with the same words as on Telegram Serverless. */
export class KvError extends Error {
  /**
   * @param {'LIMIT_EXCEEDED' | 'INVALID_REQUEST' | 'NOT_A_NUMBER' | 'UNAVAILABLE'} type
   * @param {string} description
   * @param {object} [parameters] details, for example { limit: 'key_length' }
   * @param {unknown} [cause] the error behind this one
   */
  constructor(type, description, parameters = {}, cause = undefined) {
    super(`${type}: ${description}`, { cause });
    this.name = 'KvError';
    this.type = type;
    this.description = description;
    this.parameters = parameters;
  }
}

// --- Checking and translating what the bot passes in ---------------------------------

/** Check a key and return it. `allowEmpty` is for prefixes, where an empty text means "all keys". */
function checkKey(key, allowEmpty = false) {
  if (typeof key !== 'string' || !(allowEmpty ? /^[A-Za-z0-9_.:/-]*$/ : /^[A-Za-z0-9_.:/-]+$/).test(key)) {
    throw new KvError('INVALID_REQUEST', 'a key must be a text made of A-Z a-z 0-9 _ - . : /');
  }
  if (key.length > MAX_KEY) throw new KvError('LIMIT_EXCEEDED', `a key can have ${MAX_KEY} characters`, { limit: 'key_length' });
  return key;
}

/** Turn a lifetime in seconds into the moment it ends, or null if the value should stay. */
function expiry(ttl, now) {
  if (ttl === undefined || ttl === null) return null;
  if (!Number.isInteger(ttl) || ttl < 1) throw new KvError('INVALID_REQUEST', 'ttl must be a whole number of seconds, at least 1');
  if (ttl > MAX_TTL) throw new KvError('LIMIT_EXCEEDED', 'ttl can be 30 days at most', { limit: 'ttl' });
  return now + ttl;
}

/** Refuse anything JSON can't hold. JSON itself would silently turn NaN into null and a Map into {}. */
function checkContent(value) {
  const wrong = (typeof value === 'number' && !Number.isFinite(value))
    || ['bigint', 'function', 'symbol'].includes(typeof value)
    || value instanceof Map || value instanceof Set
    || value instanceof ArrayBuffer || ArrayBuffer.isView(value); // the last two are binary data
  if (wrong) throw new KvError('INVALID_REQUEST', 'the value contains something that JSON can\'t hold');
  if (typeof value === 'object' && value !== null) Object.values(value).forEach(checkContent);
}

/** Turn a value into the JSON text we store. */
function toText(value) {
  if (value === null || value === undefined) throw new KvError('INVALID_REQUEST', 'null and undefined can\'t be stored');
  // A BigInt is a whole number of any size. JSON.stringify refuses it, but its digits are valid JSON.
  // asIntN(64, …) cuts a number down to 64 bits: if that changes it, it was too large.
  if (typeof value === 'bigint' && BigInt.asIntN(64, value) === value) return String(value);
  let text;
  try {
    checkContent(value);
    text = JSON.stringify(value);
  } catch (error) {
    if (error instanceof KvError) throw error;
    // For example an object that contains itself: JSON can't write that down.
    throw new KvError('INVALID_REQUEST', 'the value can\'t be written as JSON', {}, error);
  }
  // Count bytes, not letters: an emoji is one sign, but four bytes.
  if (new TextEncoder().encode(text).length > MAX_VALUE) {
    throw new KvError('LIMIT_EXCEEDED', 'a value can have 64 KB', { limit: 'value_size' });
  }
  return text;
}

/**
 * Turn stored text back into a value.
 * @param {string | null | undefined} text
 * @param {boolean} [bigint] return whole numbers that are too large for a normal number as a BigInt
 */
function toValue(text, bigint = false) {
  if (text === null || text === undefined) return null;
  // Normal numbers are exact only up to 2^53 - 1.
  if (bigint && /^-?\d+$/.test(text) && !Number.isSafeInteger(Number(text))) return BigInt(text);
  return JSON.parse(text);
}

/** The amount for incr and decr, as text, with its sign turned round for decr. */
function toDelta(delta, sign) {
  const whole = typeof delta === 'bigint' ? BigInt.asIntN(64, delta) === delta : Number.isSafeInteger(delta);
  if (!whole) throw new KvError('NOT_A_NUMBER', 'the amount must be a whole number');
  return String(BigInt(delta) * BigInt(sign));
}

// --- Pieces of SQL that several functions share ----------------------------------------
// D1 turns every JavaScript number into a decimal, so 5 would be stored as "5.0". That's why amounts travel as
// text and SQL turns them into whole numbers with CAST. Whole numbers in SQL have 64 bits.

/** True for a row whose time is up. It still exists, but everyone must act as if it didn't. */
const expired = (now) => `(expires_at IS NOT NULL AND expires_at <= ${now})`;

/** True if the stored text is a whole number, and still fits into 64 bits after adding `delta`. */
const canAdd = (delta) => `(value = CAST(CAST(value AS INTEGER) AS TEXT)
  AND typeof(CAST(value AS INTEGER) + CAST(${delta} AS INTEGER)) = 'integer')`;

/** The sum, as text again. */
const sum = (delta) => `CAST(CAST(value AS INTEGER) + CAST(${delta} AS INTEGER) AS TEXT)`;

/**
 * Make a `kv` object.
 *
 * @param {() => D1Database} getDatabase gives Cloudflare's connection to the database. It is a function
 *   because the database may only be used while a request is being handled
 * @param {() => number} [clock] the time in seconds; only tests change it
 */
export function createKv(getDatabase, clock = () => Math.floor(Date.now() / 1000)) {
  /**
   * Run statements and return the rows of each. Several statements run together as one: either all of them
   * happen or none, and nothing else can happen in between.
   *
   * @param {...[string, ...unknown[]]} statements the SQL text, then the values for ?1, ?2 and so on
   */
  async function run(...statements) {
    const database = getDatabase();
    try {
      const results = await database.batch(statements.map(([sql, ...values]) => database.prepare(sql).bind(...values)));
      return results.map((result) => result.results);
    } catch (error) {
      throw new KvError('UNAVAILABLE', 'the database did not answer', {}, error);
    }
  }

  /**
   * Run a statement that writes. If the new value has a lifetime, this also deletes old values whose time is
   * up. Otherwise a bot that uses lifetimes a lot would slowly fill its database.
   */
  async function write(now, expiresAt, ...statement) {
    const cleanup = ['DELETE FROM otb_kv WHERE expires_at IS NOT NULL AND expires_at <= ?1', now];
    const results = await run(...(expiresAt === null ? [] : [cleanup]), statement);
    return results.at(-1);
  }

  /** The stored text of one key, or null. */
  async function readText(key) {
    const [rows] = await run([`SELECT value FROM otb_kv WHERE key = ?1 AND NOT ${expired('?2')}`, key, clock()]);
    return rows[0]?.value ?? null;
  }

  /** Add to a number that is already there. Returns null if the key doesn't exist. */
  async function addToExisting(key, delta, bigint) {
    const [rows] = await run([
      `UPDATE otb_kv SET value = ${sum('?2')} WHERE key = ?1 AND NOT ${expired('?3')} AND ${canAdd('?2')} RETURNING value`,
      key, delta, clock(),
    ]);
    if (rows.length) return toValue(rows[0].value, bigint);
    // Nothing was changed. Find out why.
    const text = await readText(key);
    if (text === null) return null;
    throw cannotAdd(text);
  }

  /** The error for a value that can't be counted up or down. */
  const cannotAdd = (text) => (/^-?\d+$/.test(text)
    ? new KvError('LIMIT_EXCEEDED', 'the number would no longer fit into 64 bits', { limit: 'number_size' })
    : new KvError('NOT_A_NUMBER', 'the stored value isn\'t a whole number'));

  return {
    /**
     * Read a value, or null if there is none. Telegram's `consistent` option isn't needed here: we always
     * read the latest value.
     */
    async get(key, { bigint } = {}) {
      return toValue(await readText(checkKey(key)), bigint);
    },

    /** Read up to 100 values, in the order of the keys, with null for each missing one. */
    async getMany(keys, { bigint } = {}) {
      if (!Array.isArray(keys)) throw new KvError('INVALID_REQUEST', 'getMany needs a list of keys');
      if (keys.length > MAX_MANY) throw new KvError('LIMIT_EXCEEDED', `getMany can read ${MAX_MANY} keys`, { limit: 'keys' });
      keys.forEach((key) => checkKey(key));
      // D1 allows only 100 values in one statement. So the keys travel as one JSON text, and json_each turns
      // that into a list inside the database.
      const [rows] = await run([
        `SELECT key, value FROM otb_kv WHERE key IN (SELECT value FROM json_each(?1)) AND NOT ${expired('?2')}`,
        JSON.stringify(keys), clock(),
      ]);
      const found = new Map(rows.map((row) => [row.key, row.value]));
      return keys.map((key) => toValue(found.get(key), bigint));
    },

    /** Store a value, replacing any earlier one and its lifetime. */
    async set(key, value, { ttl } = {}) {
      const now = clock();
      const expiresAt = expiry(ttl, now);
      // "ON CONFLICT … DO UPDATE" means: if the key is already there, change that row instead.
      await write(now, expiresAt,
        `INSERT INTO otb_kv (key, value, expires_at) VALUES (?1, ?2, ?3)
         ON CONFLICT (key) DO UPDATE SET value = ?2, expires_at = ?3`,
        checkKey(key), toText(value), expiresAt);
    },

    /** Store a value only if the key doesn't exist. Returns true if it was stored. */
    async add(key, value, { ttl } = {}) {
      const now = clock();
      const expiresAt = expiry(ttl, now);
      // RETURNING gives back the rows that were really written: one row or none.
      const rows = await write(now, expiresAt,
        `INSERT INTO otb_kv (key, value, expires_at) VALUES (?1, ?2, ?3)
         ON CONFLICT (key) DO UPDATE SET value = ?2, expires_at = ?3 WHERE ${expired('?4')} RETURNING key`,
        checkKey(key), toText(value), expiresAt, now);
      return rows.length === 1;
    },

    /** Store a value only if the key exists. Returns true if it was stored. */
    async replace(key, value, { ttl } = {}) {
      const now = clock();
      const expiresAt = expiry(ttl, now);
      const rows = await write(now, expiresAt,
        `UPDATE otb_kv SET value = ?2, expires_at = ?3 WHERE key = ?1 AND NOT ${expired('?4')} RETURNING key`,
        checkKey(key), toText(value), expiresAt, now);
      return rows.length === 1;
    },

    /** Delete a key. Returns true if it existed. */
    async delete(key) {
      const [rows] = await run(
        [`DELETE FROM otb_kv WHERE key = ?1 RETURNING ${expired('?2')} AS was_expired`, checkKey(key), clock()]);
      return rows.length === 1 && !rows[0].was_expired;
    },

    /**
     * Add to a number and return the new one. A missing key starts from zero, and `ttl` counts only then.
     * With `create: false`, a missing key stays missing and the result is null.
     */
    async incr(key, delta = 1, { ttl, create = true, bigint } = {}) {
      checkKey(key);
      const amount = toDelta(delta, 1);
      const now = clock();
      const expiresAt = expiry(ttl, now);
      if (!create) return addToExisting(key, amount, bigint);
      // Three cases in one statement: the key is new; its time is up, so it counts as new; or we add to it.
      const rows = await write(now, expiresAt,
        `INSERT INTO otb_kv (key, value, expires_at) VALUES (?1, ?2, ?3)
         ON CONFLICT (key) DO UPDATE SET
           value = CASE WHEN ${expired('?4')} THEN ?2 ELSE ${sum('?2')} END,
           expires_at = CASE WHEN ${expired('?4')} THEN ?3 ELSE expires_at END
         WHERE ${expired('?4')} OR ${canAdd('?2')}
         RETURNING value`,
        key, amount, expiresAt, now);
      if (rows.length) return toValue(rows[0].value, bigint);
      throw cannotAdd(await readText(key));
    },

    /** Subtract from a number and return the new one, or null if there is no such key. */
    async decr(key, delta = 1, { bigint } = {}) {
      return addToExisting(checkKey(key), toDelta(delta, -1), bigint);
    },

    /**
     * Store a value only if the key still holds `expected`. With null as `expected`: only if the key doesn't
     * exist. Returns { ok, value }, where `value` is what the key holds now.
     *
     * Values are compared as JSON text, so the fields of an object must be in the same order. That is always
     * so for a value that came from `get`.
     */
    async compareAndSwap(key, expected, value, { ttl, bigint } = {}) {
      checkKey(key);
      const text = toText(value);
      if (expected === null) {
        if (await this.add(key, value, { ttl })) return { ok: true, value: toValue(text, bigint) };
        return { ok: false, value: await this.get(key, { bigint }) };
      }
      const now = clock();
      const expiresAt = expiry(ttl, now);
      const rows = await write(now, expiresAt,
        `UPDATE otb_kv SET value = ?2, expires_at = ?3
         WHERE key = ?1 AND value = ?5 AND NOT ${expired('?4')} RETURNING key`,
        key, text, expiresAt, now, toText(expected));
      if (rows.length) return { ok: true, value: toValue(text, bigint) };
      return { ok: false, value: await this.get(key, { bigint }) };
    },

    /** List keys in alphabetical order, a page at a time. `cursor` is null on the last page. */
    async list({ prefix = '', limit = 100, cursor = null } = {}) {
      const { rows, next } = await readPage('key', prefix, Math.min(limit, 1000), cursor);
      return { keys: rows.map((row) => row.key), cursor: next };
    },

    /** List keys together with their values, up to 100 at a time. */
    async entries({ prefix = '', limit = 100, cursor = null, bigint } = {}) {
      const { rows, next } = await readPage('key, value', prefix, Math.min(limit, 100), cursor);
      return { entries: rows.map((row) => [row.key, toValue(row.value, bigint)]), cursor: next };
    },
  };

  /** Read one page of rows. The cursor is simply the last key of the previous page. */
  async function readPage(columns, prefix, limit, cursor) {
    if (!Number.isInteger(limit) || limit < 1) throw new KvError('INVALID_REQUEST', 'limit must be a whole number, at least 1');
    // "~" comes after every character a key can have. So all keys with this prefix lie between the prefix
    // itself and the prefix followed by "~". The database can look up such a range quickly.
    const [rows] = await run([
      `SELECT ${columns} FROM otb_kv
       WHERE key >= ?1 AND key < ?2 AND key > ?3 AND NOT ${expired('?4')} ORDER BY key LIMIT CAST(?5 AS INTEGER)`,
      checkKey(prefix, true), `${prefix}~`, checkKey(cursor ?? '', true), clock(),
      String(limit + 1), // one more than asked for, to see whether another page follows
    ]);
    const page = rows.slice(0, limit);
    return { rows: page, next: rows.length > limit ? page.at(-1).key : null };
  }
}
