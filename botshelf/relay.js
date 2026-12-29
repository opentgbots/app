/**
 * Passes calls on from our page to places that a web page can't call by itself.
 *
 * Browsers let a page call another website only if that website agrees. Cloudflare doesn't, and neither do the public
 * addresses of installed bots. So the page asks our server, and the server makes the call.
 *
 * The person's Cloudflare access travels through here. That is why this file
 *   - saves nothing and prints nothing,
 *   - goes only to the few addresses below. Otherwise strangers could use our server to reach anything on the internet.
 */

const CLOUDFLARE = 'https://api.cloudflare.com/client/v4';

/** The parts of Cloudflare that the installer uses. "[0-9a-f]{32}" is an account number. */
const ALLOWED = [
  /^\/accounts$/,
  /^\/accounts\/[0-9a-f]{32}\/workers\/subdomain$/, // the account's public name
  /^\/accounts\/[0-9a-f]{32}\/workers\/workers(\/otb-[a-z0-9-]+(\/versions(\/[0-9a-f-]+)?)?)?$/, // programs
  /^\/accounts\/[0-9a-f]{32}\/workers\/scripts\/otb-[a-z0-9-]+\/deployments$/, // which version is running
  /^\/accounts\/[0-9a-f]{32}\/d1\/database(\/[0-9a-f-]+(\/query)?)?$/, // databases
];

/** The public address of a bot that our installer made. After it, only "/token" may follow: there, the bot says whether its token works. */
const BOT_ADDRESS = /^https:\/\/otb-[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev(\/(token)?)?$/;

/** What a call to a bot may carry: the two secrets with which the installer proves itself to its own programs. */
const BOT_HEADERS = ['X-Telegram-Bot-Api-Secret-Token', 'X-Cleanup-Code'];

/**
 * Say no, in the shape in which Cloudflare says no. The installer then shows our text to the person.
 * @param {string} message
 */
export const refuse = (message) => Response.json({ success: false, errors: [{ code: 0, message }], result: null }, { status: 400 });

/** Take over only these headers, and only those that are there. */
function pick(headers, names) {
  const picked = {};
  for (const name of names) if (headers.get(name)) picked[name] = headers.get(name);
  return picked;
}

/** Hand an answer back to the page without the other side's headers, such as cookies. */
const answer = (response) => new Response(response.body, {
  status: response.status,
  headers: { 'Content-Type': response.headers.get('Content-Type') ?? 'text/plain', 'Cache-Control': 'no-store' },
});

/** Requests that only read have no body, and adding one would be an error. */
const bodyOf = (request) => (['GET', 'HEAD'].includes(request.method) ? undefined : request.text());

/**
 * Pass a call on to Cloudflare.
 *
 * @param {Request} request the page's call
 * @param {string} path what comes after Cloudflare's fixed address, for example "/accounts"
 * @param {string} search the part from the question mark on, or an empty text
 * @param {typeof fetch} send makes web requests
 */
export async function toCloudflare(request, path, search, send) {
  if (!ALLOWED.some((pattern) => pattern.test(path))) return refuse('Open-Source Bots doesn\'t pass this call on.');
  return answer(await send(CLOUDFLARE + path + search, {
    method: request.method,
    headers: pick(request.headers, ['Authorization', 'Content-Type']),
    body: await bodyOf(request),
  }));
}

/** Pass a call on to the public address of an installed bot. The installer asks there how the bot is. */
export async function toBot(request, address, send) {
  if (!BOT_ADDRESS.test(address)) return refuse('Open-Source Bots doesn\'t pass this call on.');
  return answer(await send(address, {
    method: request.method,
    // Cloudflare blocks some programs that don't say who they are, so we send a name.
    headers: { ...pick(request.headers, BOT_HEADERS), 'User-Agent': 'OpenTgBots/1.0' },
    body: await bodyOf(request),
    // A bot never sends us elsewhere. If one did, the check above would be worthless.
    redirect: 'manual',
  }));
}
