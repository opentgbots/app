/**
 * Experiment 1, second part: install, update and remove the real test bot.
 *
 * Usage: node experiments/exp1b-bot.mjs <command>
 *   install    install version 1, connect it to Telegram and make an owner link
 *   new-link   make a new owner link (the old one stops working)
 *   status     show what Telegram and the database say
 *   update     replace version 1 by version 2, keeping the token, the owner and the data
 *   remove     disconnect the bot and delete everything, without using the bot token from this computer
 */

import { cloudflare } from './lib/cloudflare.mjs';
import * as steps from './lib/steps.mjs';
import { telegram } from './lib/telegram.mjs';
import { say, token } from './lib/tokens.mjs';
import { workers } from './lib/workers.mjs';

/** The program and its database share one name. */
const NAME = 'otb-exp-hello';
/** How long an owner link works in this test: one day, because a person has to be there to open it. */
const LINK_SECONDS = 24 * 60 * 60;

const cf = cloudflare();
const w = workers(cf, await cf.accountId());

/** Print a new owner link. The link is used up by the first person who opens it. */
async function printOwnerLink(databaseId) {
  const { username } = await telegram('getMe');
  const code = await steps.newOwnerCode(w, databaseId, LINK_SECONDS);
  // `say` would black out the code, but this one has to be shown: it is what the owner opens.
  console.log(`\nOwner link (works once, for one day):\nhttps://t.me/${username}?start=${code}\n`);
}

/** The installed program and database, or a clear message if there are none. */
async function installed() {
  const program = await w.findProgram(NAME);
  const database = await w.findDatabase(NAME);
  if (!program || !database) throw new Error('The test bot is not installed.');
  return { url: (await w.ensureProgram(NAME)).subdomain.url, database };
}

const commands = {
  async install() {
    const started = Date.now();
    const step = (text) => say(`${String(Math.round((Date.now() - started) / 1000)).padStart(3)} s  ${text}`);

    const database = await steps.prepareDatabase(w, NAME);
    step('database ready');
    const program = await w.ensureProgram(NAME);
    step('program created, still empty');
    const { webhookSecret } = await steps.installFirstVersion(w, NAME, database.uuid, token('TELEGRAM_BOT_TOKEN'));
    step('version 1 uploaded with its database and secrets');

    // Telegram gives up for a while on an address that fails, so it is told only once the address works.
    const live = await steps.waitForVersion(program.subdomain.url, 'v1');
    if (!live.ready) throw new Error(`The address doesn't answer yet: ${live.status} ${live.body.slice(0, 200)}`);
    step('the public address answers');

    // https://core.telegram.org/bots/api#setwebhook
    await telegram('setWebhook', {
      url: program.subdomain.url,
      secret_token: webhookSecret,
      allowed_updates: ['message'], // the test bot handles nothing else
      drop_pending_updates: true, // forget messages sent before the bot existed
    });
    // Ask Telegram instead of assuming: only after this may the phone forget the bot token.
    const info = await telegram('getWebhookInfo');
    if (info.url !== program.subdomain.url) throw new Error('Telegram did not store our address.');
    step('Telegram confirms the connection');
    await printOwnerLink(database.uuid);
  },

  async 'new-link'() {
    await printOwnerLink((await installed()).database.uuid);
  },

  async status() {
    const { database } = await installed();
    const info = await telegram('getWebhookInfo');
    say('Telegram: connected', Boolean(info.url), '| waiting messages', info.pending_update_count,
      '| last error', info.last_error_message ?? 'none');
    // Only whether there is an owner, never who: that is a person's Telegram number.
    const access = await w.sql(database.uuid,
      'SELECT owner_id IS NOT NULL AS has_owner, code_fingerprint IS NOT NULL AS open_link FROM otb_access');
    const counts = await w.sql(database.uuid, 'SELECT value FROM otb_kv');
    say('Database:', JSON.stringify(access.results), '| message counts', JSON.stringify(counts.results.map((r) => r.value)));
  },

  async update() {
    const { url } = await installed();
    await steps.updateTo(w, NAME, 'v2');
    say('Version 2 uploaded. The bot token was not needed.');
    const live = await steps.waitForVersion(url, 'v2');
    say(live.ready ? `It is live after ${live.ms} ms.` : `NOT live: ${live.status} ${live.body.slice(0, 200)}`);
    await commands.status();
  },

  async remove() {
    const { url } = await installed();
    const result = await steps.disconnect(w, NAME, url);
    say(`Cleanup program: disconnected ${result.disconnected}, after ${result.seconds} s ${result.reason ?? ''}`);
    // The rest is deleted even if disconnecting failed; the user would then be told.
    await w.removeProgram(NAME);
    await w.removeDatabase(NAME);
    // Only this check uses the token on this computer. The removal itself didn't need it.
    const info = await telegram('getWebhookInfo');
    say('Telegram still has an address for the bot:', Boolean(info.url));
    say('Left on Cloudflare with our prefix:', await w.listOurs());
  },
};

const command = commands[process.argv[2]];
if (!command) {
  say(`Choose one of: ${Object.keys(commands).join(', ')}`);
  process.exit(1);
}
await command();
