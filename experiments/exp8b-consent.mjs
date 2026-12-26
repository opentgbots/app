/**
 * Experiment 8, part 2: get access through Cloudflare's consent page, and install a bot with it.
 *
 * How it works (the technique is called OAuth, "authorization code with PKCE"):
 *   1. We register an app at Cloudflare. It gets a public number, the client id, but no password: an app on a phone
 *      couldn't keep one secret.
 *   2. The app makes up a random text and keeps it. It opens Cloudflare's page with only a fingerprint of that text.
 *   3. The person chooses an account and presses "Authorize". Cloudflare sends the browser back to an address of the app,
 *      with a short code in it.
 *   4. The app exchanges the code and the random text for an access token. Somebody who only saw the code can't do that.
 *
 * Usage, in this order:
 *   node experiments/exp8b-consent.mjs register    try several return addresses, then register the test app
 *   node experiments/exp8b-consent.mjs authorize   print the link, wait for the person, then test the access
 *   node experiments/exp8b-consent.mjs remove      delete the test app again
 *
 * "register" and "remove" need a token with the permission "OAuth Client Write", in the line CLOUDFLARE_OAUTH_TOKEN= of the
 * secrets file. "authorize" uses only what the person allows on the page. The app stays private: only members of the test
 * account can use it. The access token is never saved, only kept in memory until the script ends.
 *
 * References:
 *   https://developers.cloudflare.com/fundamentals/oauth/create-an-oauth-client/
 *   https://developers.cloudflare.com/api/resources/iam/subresources/oauth_clients/methods/create/
 *   https://dash.cloudflare.com/.well-known/openid-configuration   (the addresses AUTHORIZE, TOKEN and REVOKE)
 */

import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { readBot, readShared } from '../command/files.mjs';
import { createInstaller } from '../installer/installer.js';
import { cloudflare } from './lib/cloudflare.mjs';
import { hide, say } from './lib/tokens.mjs';

const AUTHORIZE = 'https://dash.cloudflare.com/oauth2/auth';
const TOKEN = 'https://dash.cloudflare.com/oauth2/token';
const REVOKE = 'https://dash.cloudflare.com/oauth2/revoke';

/** The two permissions that the copied token has as well: programs and databases. */
const SCOPES = ['workers-scripts.write', 'd1.write'];
/** All our test apps have this name. "remove" deletes only apps with exactly this name. */
const NAME = 'otb-oauth-test';
/** Where Cloudflare sends the browser afterwards. For this test, that is a tiny web server on this computer. */
const RETURN_TO = 'http://localhost:8788/callback';
/** The client id is not a secret, but it belongs to one test account, so it stays out of the repo. */
const STATE_FILE = fileURLToPath(new URL('./.state/oauth.json', import.meta.url));

/** The description of the test app that Cloudflare wants. */
const app = (returnTo) => ({
  client_name: NAME,
  redirect_uris: [returnTo],
  response_types: ['code'],
  // "refresh_token" lets the app ask for a new access token later, without the person.
  grant_types: ['authorization_code', 'refresh_token'],
  scopes: SCOPES,
  token_endpoint_auth_method: 'none', // an app without a password
});

/** Print one line of the result. */
const result = (what, answer) => say(`${`${what}:`.padEnd(62)} ${answer}`);

// --- register and remove -------------------------------------------------------------------------------------

/** Delete every test app, and nothing else. */
async function removeApps(call, base) {
  const ours = (await call('GET', base)).filter((one) => one.client_name === NAME);
  for (const one of ours) await call('DELETE', `${base}/${one.client_id}`);
  return ours.length;
}

async function register() {
  const { call, accountId } = cloudflare('CLOUDFLARE_OAUTH_TOKEN');
  const base = `/accounts/${await accountId()}/oauth_clients`;
  await removeApps(call, base); // something may be left of an earlier try

  // Which return addresses does Cloudflare accept? The documentation doesn't say. The second and third could lead
  // straight back into an Android app. The fourth can as well, but only with a web domain that we own.
  for (const [what, address] of [
    ['this computer, by number', 'http://127.0.0.1:8788/callback'],
    ['an app, short form', 'opentgbots://callback'],
    ['an app, long form', 'org.opentgbots.app:/callback'],
    ['a web page', 'https://opentgbots.org/callback'],
  ]) {
    try {
      const { client_id: id } = await call('POST', base, app(address));
      await call('DELETE', `${base}/${id}`);
      result(`return address, ${what} (${address})`, 'accepted');
    } catch (error) {
      result(`return address, ${what} (${address})`, `REFUSED. ${error.message}`);
    }
  }

  const made = await call('POST', base, app(RETURN_TO));
  result(`return address, this computer (${RETURN_TO})`, 'accepted');
  result('the test app is', `${made.visibility}, with ${made.client_secret ? 'a password, although we asked for none' : 'no password'}`);
  result('its permissions', (made.scopes ?? []).join(' '));
  mkdirSync(new URL('./.state/', import.meta.url), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify({ clientId: made.client_id }));
}

async function remove() {
  const { call, accountId } = cloudflare('CLOUDFLARE_OAUTH_TOKEN');
  const base = `/accounts/${await accountId()}/oauth_clients`;
  result('test apps deleted', await removeApps(call, base));
  result('test apps left', (await call('GET', base)).filter((one) => one.client_name === NAME).length);
}

// --- authorize -----------------------------------------------------------------------------------------------

/** Send a form to one of the sign-in addresses, and return the status and the answer. Its tokens are hidden at once. */
async function post(address, fields) {
  const response = await fetch(address, { method: 'POST', body: new URLSearchParams(fields) });
  const answer = await response.json().catch(() => ({}));
  hide(answer.access_token, 'access token');
  hide(answer.refresh_token, 'refresh token');
  return { status: response.status, ...answer };
}

/**
 * Wait until Cloudflare sends the browser back to this computer.
 * @param {string} state a random text that must come back unchanged. Otherwise the answer belongs to somebody else's link
 * @returns {Promise<URLSearchParams>} what Cloudflare added to the address
 */
const waitForPerson = (state) => new Promise((done, fail) => {
  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url, RETURN_TO);
    if (pathname !== '/callback' || searchParams.get('state') !== state) {
      response.writeHead(404).end();
      return;
    }
    response.end('Thank you. You can close this page.');
    clearTimeout(timer);
    server.close();
    done(searchParams);
  });
  // "localhost" means that only programs on this computer can reach the server.
  server.on('error', fail).listen(8788, 'localhost');
  const timer = setTimeout(() => {
    server.close();
    fail(new Error('Nobody finished the page within 30 minutes. Run "authorize" again.'));
  }, 30 * 60_000);
});

/** Can this access token be used? Ask for something that both permissions allow. */
async function works(accessToken) {
  const response = await fetch('https://api.cloudflare.com/client/v4/accounts', { headers: { Authorization: `Bearer ${accessToken}` } });
  return response.ok;
}

/** Install, check, update and remove a bot with the new access. Telegram is played by this script. */
async function installBot(accessToken) {
  let webhook = '';
  const send = async (url, options) => {
    if (!url.startsWith('https://api.telegram.org/')) return fetch(url, options);
    const method = url.split('/').at(-1);
    if (method === 'setWebhook') webhook = JSON.parse(options.body).url;
    return Response.json({ ok: true, result: { getMe: { id: 1, username: 'invented_bot' }, getWebhookInfo: { url: webhook } }[method] ?? true });
  };
  const installer = createInstaller({ cloudflareToken: accessToken, shared: readShared(), send });
  // The code of Hello World under another name, so that a Hello World in this account is left alone.
  const bot = readBot(fileURLToPath(new URL('../../hello-world', import.meta.url)));
  bot.description = { ...bot.description, id: 'oauth-test' };
  try {
    const { link } = await installer.install(bot, { botToken: '1:invented' });
    result('install a bot (program, database, secrets, public address)', link ? 'works' : 'NO LINK');
    result('the installed code is identical', (await installer.check(bot)).same);
    await installer.update(bot);
    result('update it', 'works');
  } catch (error) {
    // Go on: the questions about the refresh token don't depend on this one.
    result('INSTALLING FAILED', error.message);
  } finally {
    // Whatever happened: leave nothing behind.
    await installer.remove('oauth-test').then(
      () => result('remove it', 'works'),
      (error) => result('remove it', error.code === 'not-installed' ? 'nothing to remove' : `FAILED. ${error.message}`),
    );
  }
}

async function authorize() {
  const { clientId } = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  const state = randomBytes(16).toString('base64url');
  const verifier = randomBytes(32).toString('base64url'); // the random text from step 2 above
  hide(verifier, 'random text');
  const link = `${AUTHORIZE}?${new URLSearchParams({
    client_id: clientId,
    redirect_uri: RETURN_TO,
    response_type: 'code',
    scope: [...SCOPES, 'offline_access'].join(' '), // "offline_access" asks for the refresh token
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  })}`;
  say(`Open this link in the browser that is signed in to the test account:\n\n${link}\n\nWaiting…\n`);

  const back = await waitForPerson(state);
  if (back.get('error')) throw new Error(`Cloudflare sent back: ${back.get('error')}. ${back.get('error_description') ?? ''}`);
  hide(back.get('code'), 'code');
  const first = await post(TOKEN, {
    grant_type: 'authorization_code', client_id: clientId, redirect_uri: RETURN_TO, code: back.get('code'), code_verifier: verifier,
  });
  if (!first.access_token) throw new Error(`No access: status ${first.status}, ${first.error}. ${first.error_description ?? ''}`);
  result('the person pressed "Authorize"', 'we have access');
  result('the access token works for', `${first.expires_in} seconds`);
  result('there is a refresh token', Boolean(first.refresh_token));
  result('allowed', first.scope);

  let latest = first;
  try {
    // The app must find the account by itself, and must not see more than the person chose.
    const { result: accounts = [] } = await (await fetch('https://api.cloudflare.com/client/v4/accounts', {
      headers: { Authorization: `Bearer ${first.access_token}` },
    })).json();
    result('accounts that it can see', accounts?.length ?? 0);
    for (const { id, name } of accounts ?? []) { hide(id, 'account number'); hide(name, 'account name'); }
    if (accounts?.length === 1) {
      for (const [what, path] of [['the account\'s members', 'members'], ['its tokens', 'tokens']]) {
        const { status } = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accounts[0].id}/${path}`, {
          headers: { Authorization: `Bearer ${first.access_token}` },
        });
        result(`reading ${what} is refused`, [401, 403].includes(status) ? 'yes' : `NO, status ${status}`);
      }
    }
    await installBot(first.access_token);

    // An app is closed for weeks, then the person wants an update. Then it needs the refresh token.
    if (first.refresh_token) {
      const second = await post(TOKEN, { grant_type: 'refresh_token', client_id: clientId, refresh_token: first.refresh_token });
      result('a new access token without the person', second.access_token ? 'works' : `REFUSED. ${second.error}`);
      if (second.access_token) {
        latest = { ...latest, ...second };
        result('the refresh token changes each time', second.refresh_token !== undefined && second.refresh_token !== first.refresh_token);
        result('the new access token works', await works(second.access_token));
      }
    }
  } finally {
    // "Forget" in the app: give the access back. Then nothing may work any more.
    const { status } = await post(REVOKE, { client_id: clientId, token: latest.refresh_token ?? latest.access_token });
    result('giving the access back', status === 200 ? 'works' : `status ${status}`);
    result('the access token still works afterwards', await works(latest.access_token));
  }
}

// --- start ---------------------------------------------------------------------------------------------------

const action = { register, authorize, remove }[process.argv[2]];
if (!action) throw new Error('Say what to do: register, authorize or remove.');
await action();
