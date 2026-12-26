/**
 * Experiment 2: can a brand-new Cloudflare account get its public address without opening the dashboard?
 *
 * Every bot needs an address where Telegram can deliver messages. Cloudflare gives each account one name
 * under workers.dev, and every program then lives at <program>.<name>.workers.dev. In the dashboard, that
 * name appears when someone first opens the Workers pages. Here we ask for it from code instead.
 *
 * Run this BEFORE any other experiment that touches Workers, on an account whose Workers pages were never
 * opened. Otherwise it proves nothing.
 *
 * References:
 *   https://developers.cloudflare.com/api/workers/subdomains/methods/get/
 *   https://developers.cloudflare.com/api/workers/subdomains/methods/update/
 *
 * Usage: node experiments/exp2-public-address.mjs
 */

import { randomBytes } from 'node:crypto';
import { cloudflare } from './lib/cloudflare.mjs';
import { hide, say } from './lib/tokens.mjs';

const { call, accountId } = cloudflare();
const path = `/accounts/${await accountId()}/workers/subdomain`;

/** Ask which name the account has. Returns null when it has none, and prints how Cloudflare says so. */
async function currentName() {
  try {
    const result = await call('GET', path);
    return result?.subdomain ?? null;
  } catch (error) {
    // The exact error matters here: the installer must recognise it, so it is printed in full.
    say('   the answer was:', error.message);
    // Only "not found" means "this account has no name yet". Code 10007 is what Cloudflare's own tool looks
    // for in this case. Anything else, such as a missing permission, is a real problem: stop there rather
    // than mistake it for an untouched account.
    if (error.status === 404 || error.codes?.includes(10007)) return null;
    throw error;
  }
}

say('1. Which public name does the untouched account have?');
const before = await currentName();
say(before ? '   it already has one' : '   none yet');

if (before) {
  say('\nThe account was not untouched, or Cloudflare now creates the name at sign-up. Nothing was changed.');
} else {
  // The name is visible to anyone who sees the bot's address, so it is random and says nothing about the
  // owner. randomBytes(4).toString('hex') gives eight characters from 0-9 and a-f.
  const name = `otb-${randomBytes(4).toString('hex')}`;
  hide(name, 'public name');

  say('\n2. Ask for one from code');
  const started = Date.now();
  const result = await call('PUT', path, { subdomain: name });
  say(`   accepted after ${Date.now() - started} ms, and it is the name we asked for: ${result.subdomain === name}`);

  say('\n3. Read it back');
  say('   the account now has our name:', String((await currentName()) === name));
}
