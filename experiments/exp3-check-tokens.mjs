/**
 * Experiment 3, part 2: check what the two tokens made from the links can and can't do.
 *
 * It answers two questions:
 *   1. Can our code find the account number by itself, or must the user look it up?
 *   2. Is the token really small? A call outside its permissions must be refused.
 *
 * It only reads, and it deliberately calls nothing under /workers, because experiment 2 needs an account on
 * which nothing has touched Workers yet.
 *
 * Usage: node experiments/exp3-check-tokens.mjs
 */

import { cloudflare } from './lib/cloudflare.mjs';
import { say, token } from './lib/tokens.mjs';

for (const name of ['CLOUDFLARE_ACCOUNT_TOKEN', 'CLOUDFLARE_USER_TOKEN']) {
  say(`\n== ${name}`);
  if (!token(name, { optional: true })) {
    say('   empty in the secrets file, skipped');
    continue;
  }
  const { call, accountId } = cloudflare(name);

  let account;
  try {
    account = await accountId();
    say('   finds the account number by itself: yes');
  } catch (error) {
    say('   finds the account number by itself: NO.', error.message);
    continue; // every other call needs the account number
  }

  // Each line: a description, the call, and whether a correctly limited token should be allowed to make it.
  const checks = [
    ['list databases (should work)', `/accounts/${account}/d1/database`],
    ['list account members (should be refused)', `/accounts/${account}/members`],
    ['list other tokens (should be refused)', `/accounts/${account}/tokens`],
  ];
  for (const [what, path] of checks) {
    try {
      const result = await call('GET', path);
      say(`   ${what}: allowed, ${result?.length ?? '?'} found`);
    } catch (error) {
      say(`   ${what}: refused, status ${error.status}, codes ${error.codes}`);
    }
  }
}
