/**
 * Experiment 8, part 1: could Cloudflare's consent page replace the token that people copy by hand?
 *
 * On that page, a person presses "Authorize" and an app gets access. (The technique is called OAuth.) An app can only ask
 * for permissions from Cloudflare's own list, which calls each of them a "scope". This part prints the ones that have to
 * do with programs (Workers), databases (D1) and accounts, because without the first two the idea is useless to us.
 *
 * It only reads, and changes nothing.
 *
 * Reference: https://developers.cloudflare.com/api/resources/iam/subresources/oauth_scopes/methods/list/
 *
 * Usage: node experiments/exp8a-permissions.mjs
 */

import { cloudflare } from './lib/cloudflare.mjs';
import { say } from './lib/tokens.mjs';

const { call } = cloudflare();

// Long lists come in pages. Ask for the next page until one is empty or brings nothing new.
const scopes = new Map();
for (let page = 1; page <= 50; page += 1) {
  const before = scopes.size;
  for (const scope of await call('GET', `/oauth/scopes?page=${page}&per_page=100`)) scopes.set(scope.id, scope);
  if (scopes.size === before) break;
}
say(`Cloudflare lists ${scopes.size} permissions for apps. The ones that could matter to us:\n`);
for (const { id, name, category } of scopes.values()) {
  if (/worker|d1|database|account\.|user|offline|openid/i.test(`${id} ${name}`)) say(`${id.padEnd(40)} ${name}  (${category})`);
}
