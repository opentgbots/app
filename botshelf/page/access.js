/**
 * Gets the person's permission to work in their Cloudflare account, and keeps it on their phone.
 *
 * How it works (the technique is called OAuth, "authorization code with PKCE"; experiment 8 tried it first):
 *   1. The page makes up a random text and keeps it. It opens Cloudflare's page with only a fingerprint of that text.
 *   2. The person presses "Authorize". Cloudflare gives a short code to our server, which passes it on to the page.
 *   3. The page exchanges the code and the random text for the access. Whoever has only the code can't do that. So
 *      even our own server can't use the code that passes through it.
 *
 * The access lasts one hour. A second text, the "refresh token", gets a new one without asking the person again. Only
 * that second text is saved, and it changes with every use.
 *
 * There is a second way, for as long as Cloudflare refuses the "Authorize" page to people outside our own account: the
 * person creates a key in their Cloudflare account and pastes it. Cloudflare calls it an "API token". It is simpler for
 * us, but not for the person, and it works until they delete it at Cloudflare.
 *
 * This file calls Cloudflare's sign-in directly, not through our server. Cloudflare allows that for pages whose address
 * was given when registering the app.
 */

const AUTHORIZE = 'https://dash.cloudflare.com/oauth2/auth';
const TOKEN = 'https://dash.cloudflare.com/oauth2/token';
const REVOKE = 'https://dash.cloudflare.com/oauth2/revoke';

/** Programs, databases, and a refresh token. */
const SCOPES = 'workers-scripts.write d1.write offline_access';

/** How long an unfinished sign-in must still be valid so that we go on with it, in seconds. It starts with one hour. */
const ENOUGH_SECONDS = 10 * 60;

/** Write bytes with characters that are allowed in a web address. */
const toAddressText = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

/**
 * @param {object} options
 * @param {{ get: (name: string) => Promise<string | null>, set: Function, remove: Function }} options.vault the phone's
 *   safe place, see vault.js
 * @param {(name: string) => Promise<any>} options.ask asks our server, see send.js
 * @param {string} options.origin the address of our server, for example "https://example.com"
 * @param {typeof fetch} [options.send] makes web requests; only tests change it
 */
export function createAccess({ vault, ask, origin, send = (...call) => fetch(...call) }) {
  /** Send a form to Cloudflare's sign-in. */
  const post = (address, fields) => send(address, { method: 'POST', body: new URLSearchParams(fields) }).catch(() => {
    // The browser's own words for this, such as "Load failed", would tell the person nothing.
    throw new Error('Cloudflare could not be reached. Check your internet connection and try again.');
  });

  /** Read something that we saved as JSON. Something unreadable counts as nothing: the person can simply connect again. */
  async function read(name) {
    try {
      return JSON.parse(await vault.get(name) ?? 'null');
    } catch {
      return null;
    }
  }

  /** Exchange a code or a refresh token for an access token. */
  async function exchange(clientId, fields) {
    const response = await post(TOKEN, { client_id: clientId, ...fields });
    // This says nothing about the access. So the saved one stays, and the person isn't sent away to connect again.
    if (response.status >= 500) throw new Error('Cloudflare has a problem at the moment. Wait a few minutes, then try again.');
    const answer = await response.json();
    if (!response.ok) return null; // too old, already used, or taken back by the person
    // The old refresh token has just stopped working. So the new one is saved before anything else can go wrong.
    await vault.set('refresh', JSON.stringify({ clientId, token: answer.refresh_token }));
    return answer.access_token;
  }

  /**
   * Give the access back: Cloudflare ends it, and the phone forgets it.
   * @returns {Promise<boolean>} false if Cloudflare didn't confirm. The phone has forgotten the access anyway. A pasted
   *   key is only forgotten: it has no right to end itself, so the person must delete it at Cloudflare
   */
  async function forget() {
    const saved = await read('refresh');
    await vault.remove('refresh');
    await vault.remove('pasted');
    if (!saved) return true;
    return post(REVOKE, { client_id: saved.clientId, token: saved.token }).then((response) => response.ok, () => false);
  }

  return {
    forget,

    /** Keep a key that the person has pasted, in place of any other access. Try it out before calling this. */
    async paste(key) {
      await forget();
      await vault.remove('sign-in');
      await vault.set('pasted', key);
    },

    /** Did the access come from a pasted key? */
    isPasted: async () => Boolean(await vault.get('pasted')),

    /**
     * Prepare the link to Cloudflare's page.
     *
     * If a sign-in is still unfinished, this returns the same link again. The person may have closed our page while
     * Cloudflare's page is open, and a new random text would make the code from there worthless.
     * @returns {Promise<{ link: string, state: string }>} `state` comes back together with the code
     */
    async link() {
      let started = await read('sign-in');
      // The second last part of "state" says until when our server accepts it, see writeNote in proof.js.
      if (!started || Number(started.state.split('.').at(-2)) < Date.now() / 1000 + ENOUGH_SECONDS) {
        started = { ...await ask('sign-in'), secret: toAddressText(crypto.getRandomValues(new Uint8Array(32))) };
        await vault.set('sign-in', JSON.stringify(started));
      }
      const { clientId, state, secret } = started;
      const print = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)));
      const link = `${AUTHORIZE}?${new URLSearchParams({
        client_id: clientId, redirect_uri: `${origin}/back`, response_type: 'code', scope: SCOPES,
        state, code_challenge: toAddressText(print), code_challenge_method: 'S256',
      })}`;
      return { link, state };
    },

    /** The person said no on Cloudflare's page. The next link must be a new one. */
    cancel: () => vault.remove('sign-in'),

    /**
     * The person came back with a code.
     * @returns {Promise<string | null>} the access token, or null if the code doesn't work (any more)
     */
    async finish(code, state) {
      const started = await read('sign-in');
      // The code must belong to the sign-in that began on this phone. The button in the chat can be pressed again
      // later, and then there is no such sign-in any more.
      if (!started || started.state !== state) return null;
      await vault.remove('sign-in');
      const token = await exchange(started.clientId, {
        grant_type: 'authorization_code', redirect_uri: `${origin}/back`, code, code_verifier: started.secret,
      });
      if (token) await vault.remove('pasted'); // only one access at a time
      return token;
    },

    /**
     * Get an access token without the person. Null if there is no saved access, or if it has ended. A pasted key can't be
     * renewed: it comes back unchanged, even if it no longer works.
     */
    async renew() {
      const pasted = await vault.get('pasted');
      if (pasted) return pasted;
      const saved = await read('refresh');
      return saved && exchange(saved.clientId, { grant_type: 'refresh_token', refresh_token: saved.token });
    },
  };
}
