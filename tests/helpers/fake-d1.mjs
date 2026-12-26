/**
 * A stand-in for Cloudflare's database (D1) that runs on this computer.
 *
 * D1 is SQLite with a small layer around it, and Node has SQLite built in. So the SQL in these tests is run
 * for real; only the layer is ours. It has just the functions that the shared code uses.
 */

import { DatabaseSync } from 'node:sqlite';

export function fakeD1() {
  const database = new DatabaseSync(':memory:'); // lives in memory and disappears after the test

  /** One SQL text with its values. */
  const statement = (sql, values = []) => {
    /** Run it and return what D1 returns. */
    const run = () => {
      if (values.includes(undefined)) throw new Error('D1_TYPE_ERROR: undefined is not supported');
      const prepared = database.prepare(sql);
      // Our SQL writes ?1, ?2 …; Node wants an object with those names. Node passes numbers on as decimals,
      // exactly like D1. That matters: it is how the "2.0" problem from docs/FINDINGS.md would show up here.
      const named = Object.fromEntries(values.map((value, i) => [`?${i + 1}`, value]));
      const results = prepared.all(named).map((row) => ({ ...row }));
      // changes() is SQLite's own count of the rows that the last writing statement changed.
      const { changes } = database.prepare('SELECT changes() AS changes').get();
      return { success: true, results, meta: { changes } };
    };
    return {
      bind: (...given) => statement(sql, given),
      run: async () => run(),
      first: async () => run().results[0] ?? null,
      runNow: run, // only for batch below
    };
  };

  return {
    prepare: (sql) => statement(sql),
    /** Run several statements as one: if one fails, none of them happened. */
    async batch(statements) {
      database.exec('BEGIN');
      try {
        const results = statements.map((s) => s.runNow());
        database.exec('COMMIT');
        return results;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },
    /** Run SQL texts without values, as the installer does to make the tables. Not part of the real D1 layer. */
    exec: (sql) => database.exec(sql),
  };
}
