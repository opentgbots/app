/**
 * Checks the BotShelf that runs on the test account, from the outside. Run it after `node botshelf/deploy.mjs`:
 *
 *   node tests/live/botshelf.mjs
 *
 * It leaves nothing behind, and it prints no address and no token. What it can't check are Telegram's own windows, such as
 * the one that creates a bot. Those need a real person with a phone.
 */

import { createHmac } from 'node:crypto';
import { packBotShelf } from '../../botshelf/package.mjs';
import { CLOUDFLARE, TELEGRAM, USUAL_FILE, readTokenFile } from '../../command/tokens.mjs';

const { get, redact } = readTokenFile(USUAL_FILE);

/** Ask Telegram something as the test bot. */
const telegram = async (method) => (await (await fetch(`https://api.telegram.org/bot${get(TELEGRAM)}/${method}`)).json()).result;

let failed = false;
/** Print one result, and remember whether anything went wrong. */
function check(what, good, detail = '') {
  if (!good) failed = true;
  console.log(redact(`${good ? 'ok    ' : 'FAILED'}  ${what}${good ? '' : `  ${detail}`}`));
}

/**
 * Make the proof that Telegram gives to our page, for an invented person. This works only because we have the bot's
 * token. The recipe is explained in botshelf/proof.js.
 */
function proofFor(id) {
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id, first_name: 'Test' }) };
  const text = Object.entries(fields).map(([name, value]) => `${name}=${value}`).sort().join('\n');
  const key = createHmac('sha256', 'WebAppData').update(get(TELEGRAM)).digest();
  return new URLSearchParams({ ...fields, hash: createHmac('sha256', key).update(text).digest('hex') }).toString();
}

const hook = await telegram('getWebhookInfo');
if (!hook.url.endsWith('/telegram')) throw new Error('The test bot isn\'t connected to BotShelf. Run: node botshelf/deploy.mjs');
const { origin } = new URL(hook.url);

/** Ask our own server something as the invented person 1. */
const ask = (path, options = {}) => fetch(origin + path, { ...options, headers: { 'X-Telegram-Init-Data': proofFor(1), ...options.headers } });

// The groups don't depend on each other, so they run at the same time.
await Promise.all([
  async function files() {
    const wrong = [];
    await Promise.all(Object.entries(packBotShelf().files).map(async ([path, { text }]) => {
      if (await (await fetch(origin + path)).text() !== text) wrong.push(path);
    }));
    check('every file of the page is online, exactly as on this computer', !wrong.length, wrong.join(', '));
  },

  async function bot() {
    const [me, menu] = await Promise.all([telegram('getMe'), telegram('getChatMenuButton')]);
    check('it may create bots, and Telegram tells it about them', me.can_manage_bots && hook.allowed_updates?.includes('managed_bot'));
    check('the button "Open" leads to the page', menu.web_app?.url === `${origin}/`);
    check('Telegram had no trouble reaching it', !hook.last_error_message, hook.last_error_message);
  },

  async function strangers() {
    const [message, page, elsewhere] = await Promise.all([
      fetch(`${origin}/telegram`, { method: 'POST', body: '{}' }),
      fetch(`${origin}/api/sign-in`, { method: 'POST', body: '{}' }),
      ask('/api/bot?at=https://example.com/'),
    ]);
    check('a message that isn\'t from Telegram is refused', message.status === 403, message.status);
    check('a visitor without Telegram\'s proof is refused', page.status === 400, page.status);
    check('it doesn\'t pass calls on to other websites', elsewhere.status === 400, elsewhere.status);
  },

  async function relay() {
    const response = await ask('/api/cloudflare/accounts', { headers: { Authorization: `Bearer ${get(CLOUDFLARE)}` } });
    const { success, result } = await response.json();
    check('it passes calls on to Cloudflare', success && result.length === 1, response.status);
  },

  async function signIn() {
    const post = async (path, question = {}) => (await ask(path, { method: 'POST', body: JSON.stringify(question) })).json();
    const { clientId, state } = await post('/api/sign-in');
    check('it hands out the start of a sign-in', clientId && state);

    // Play the browser that comes back from Cloudflare, and then the page that waits for it inside Telegram. The button in
    // the chat can't be sent, because person 1 is invented. The page must hear of the code all the same.
    const back = await (await fetch(`${origin}/back?${new URLSearchParams({ code: 'invented', state })}`)).text();
    check('the way back tells the person what to do', back.includes('goes on by itself'));
    const { letter } = await post('/api/letter', { kind: 'sign-in' });
    check('the open page hears of the code by itself', letter?.code === 'invented' && letter.state === state, JSON.stringify(letter));
    await post('/api/letter-done', { kind: 'sign-in' });
    check('after that, the code is forgotten', (await post('/api/letter', { kind: 'sign-in' })).letter === null);

    // An invented code. Cloudflare must refuse it, but in a way that our page is allowed to read. A browser hides the
    // answer from the page unless Cloudflare names the page's address in this header.
    const answer = await fetch('https://dash.cloudflare.com/oauth2/token', {
      method: 'POST',
      headers: { Origin: origin },
      body: new URLSearchParams({
        client_id: clientId, grant_type: 'authorization_code', code: 'invented', redirect_uri: `${origin}/back`, code_verifier: 'x'.repeat(43),
      }),
    });
    const { error } = await answer.json().catch(() => ({}));
    const allowed = answer.headers.get('Access-Control-Allow-Origin');
    check('Cloudflare knows the app and refuses an invented code', error === 'invalid_grant', `${answer.status} ${error}`);
    check('Cloudflare lets our page read its answer', allowed === origin, `the header says: ${allowed && allowed.replace(origin, 'our address')}`);
  },
].map((group) => group()));

console.log(failed ? '\nSomething is wrong.' : '\nAll passed.');
process.exitCode = failed ? 1 : 0;
