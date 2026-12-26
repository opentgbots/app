/**
 * Experiment 1, third part: automatic tests of the rules that are hard to try by hand.
 *
 * It installs the same test bot under another name, with an invented bot token, and plays Telegram itself:
 * it sends the bot made-up messages from made-up people. No real person or bot is involved. Telegram
 * refuses the invented token, so the bot can't really answer, but it still says who it thinks is writing.
 *
 * Usage: node experiments/exp1c-rules.mjs
 */

import { cloudflare } from './lib/cloudflare.mjs';
import * as steps from './lib/steps.mjs';
import { say } from './lib/tokens.mjs';
import { workers } from './lib/workers.mjs';

const NAME = 'otb-exp-rules';
const cf = cloudflare();
const w = workers(cf, await cf.accountId());

let failures = 0;
/** Print one result and remember whether anything failed. */
function check(what, passed, detail = '') {
  if (!passed) failures += 1;
  say(`${passed ? 'ok  ' : 'FAIL'}  ${what}${passed ? '' : `  -> ${detail}`}`);
}

try {
  // --- An interrupted install, started again -----------------------------------
  const database = await steps.prepareDatabase(w, NAME);
  const program = await w.ensureProgram(NAME);
  // Imagine the phone lost its connection here. The install simply starts again from the beginning.
  const [databaseAgain, programAgain] = await Promise.all([steps.prepareDatabase(w, NAME), w.ensureProgram(NAME)]);
  check('starting again finds the same database', databaseAgain.uuid === database.uuid);
  check('starting again finds the same program', programAgain.id === program.id);

  const { version, webhookSecret } = await steps.installFirstVersion(w, NAME, database.uuid, '1:invented');
  const url = program.subdomain.url;
  const live = await steps.waitForVersion(url, 'v1', 60_000);
  check('version 1 is live', live.ready, `${live.status} ${live.body.slice(0, 100)}`);

  /** Send the bot a message as Telegram would. Returns the bot's verdict, such as "owner". */
  async function write(person, text, { secret = webhookSecret, chat = 'private' } = {}) {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Telegram-Bot-Api-Secret-Token': secret,
        'User-Agent': 'otb-experiment/1.0',
      },
      body: JSON.stringify({ update_id: 1, message: { text, from: { id: person }, chat: { id: person, type: chat } } }),
    });
    return (await response.text()).split(' ')[0];
  }
  const count = async () =>
    (await w.sql(database.uuid, 'SELECT value FROM otb_kv')).results.map((row) => Number(row.value));

  // --- Who may use the bot -------------------------------------------------------
  let seen = await write(1, 'hello', { secret: 'wrong' });
  check('a request without the right secret is refused', seen === 'refused', seen);
  seen = await write(1, 'hello');
  check('before anyone claimed the bot, everybody is a stranger', seen === 'stranger', seen);
  seen = await write(1, '/start wrongcode');
  check('a wrong code does not work', seen === 'stranger', seen);

  const expired = await steps.newOwnerCode(w, database.uuid, -10); // it ran out ten seconds ago
  seen = await write(1, `/start ${expired}`);
  check('an expired link does not work', seen === 'expired', seen);

  const code = await steps.newOwnerCode(w, database.uuid, 600);
  seen = await write(1, `/start ${expired}`);
  check('making a new link switches the old one off', seen === 'stranger', seen);
  seen = await write(1, `/start ${code}`, { chat: 'group' });
  check('a link opened in a group does not work', seen === 'not-private', seen);

  // Ten people open the same valid link at the same moment.
  const people = Array.from({ length: 10 }, (_, i) => 101 + i);
  const verdicts = await Promise.all(people.map((person) => write(person, `/start ${code}`)));
  const winners = people.filter((_, i) => verdicts[i] === 'claimed');
  check('of ten people opening one link at once, exactly one gets the bot', winners.length === 1, verdicts.join());

  // Is the winner also the owner in the database?
  seen = await write(winners[0], 'hello');
  check('the winner is now the owner', seen === 'owner', seen);
  const loser = people.find((person) => person !== winners[0]);
  seen = await write(loser, `/start ${code}`);
  check('the used link does not work for anyone else', seen === 'stranger', seen);
  check('only the owner reached the bot\'s own code', String(await count()) === '1', String(await count()));

  // --- Update ----------------------------------------------------------------------
  await steps.updateTo(w, NAME, 'v2');
  const updated = await steps.waitForVersion(url, 'v2', 60_000);
  check('version 2 is live', updated.ready, `${updated.status} ${updated.body.slice(0, 100)}`);
  seen = await write(winners[0], 'hello');
  check('after the update the webhook secret and the owner are kept', seen === 'owner', seen);
  check('after the update the data is kept and counting goes on', String(await count()) === '2', String(await count()));

  // Old versions must not be reachable at an address of their own.
  const oldUrl = url.replace('https://', `https://${version.id.split('-')[0]}-`);
  const old = await fetch(oldUrl, { headers: { 'User-Agent': 'otb-experiment/1.0' } })
    .then(async (r) => `${r.status} ${(await r.text()).slice(0, 60)}`)
    .catch((error) => `no connection (${error.cause?.code})`);
  check('version 1 has no public address of its own', !old.includes('OpenTgBots'), old);

  // --- Removal when the bot token no longer works --------------------------------------
  const result = await steps.disconnect(w, NAME, url);
  check('with a dead bot token, cleanup reports that it could not disconnect', result.disconnected === false && Boolean(result.reason));
  say(`      Telegram's reason: ${result.reason}`);
} finally {
  await w.removeProgram(NAME);
  await w.removeDatabase(NAME);
}
const left = await w.listOurs();
check('removal leaves nothing of this test behind', ![...left.programs, ...left.databases].includes(NAME));
say(failures ? `\n${failures} FAILED` : '\nAll passed');
process.exitCode = failures ? 1 : 0;
