/**
 * Experiment 3, part 1: make links that open Cloudflare's "create token" form with the permissions already
 * filled in. This part needs no token and calls nothing; it only builds two addresses.
 *
 * Reference: https://developers.cloudflare.com/fundamentals/api/how-to/account-owned-token-template/
 *
 * Usage: node experiments/exp3-token-link.mjs
 */

/**
 * The smallest set of permissions an installer needs. In these links, "edit" means create, read, change
 * and delete.
 */
const permissions = [
  { key: 'workers_scripts', type: 'edit' }, // the bot's program, its secrets and the public address
  { key: 'd1', type: 'edit' }, // the bot's database
];

// An address may not contain characters such as { or ", so the list is written as JSON and then encoded.
const encoded = encodeURIComponent(JSON.stringify(permissions));

// An ACCOUNT token belongs to one Cloudflare account. Cloudflare replaces ":account" itself after sign-in.
console.log('\nFirst link (account token):');
console.log(
  `https://dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=${encoded}` +
    `&name=${encodeURIComponent('OpenTgBots test, account token')}`,
);

// A USER token belongs to a person and can cover every account that person can use. The star means "all
// accounts". The zoneId part (a zone is a website) is required in the address, although we ask for no
// website permission.
console.log('\nSecond link (user token):');
console.log(
  `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${encoded}&accountId=*&zoneId=all` +
    `&name=${encodeURIComponent('OpenTgBots test, user token')}\n`,
);
