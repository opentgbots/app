/**
 * Shows BotShelf's page in a normal browser, without Telegram, Cloudflare or any token.
 *
 * It is a stage: the page, the server and the installer are the real ones, and the world around them is the stand-in from
 * the tests. Use it to look at the page while changing it. What only Telegram can do, such as its window for creating a
 * bot, doesn't work here. Use the token below instead.
 *
 * Usage: node tests/live/stage.mjs, then open http://localhost:8790
 */

import { createHmac } from 'node:crypto';
import { createServer as createWebServer } from 'node:http';
import { packBotShelf } from '../../botshelf/package.mjs';
import { createServer } from '../../botshelf/server.js';
import { BOT_TOKEN, CLOUDFLARE_TOKEN, fakeWorld } from '../helpers/fake-world.mjs';

const PORT = 8790;
const ORIGIN = `http://localhost:${PORT}`;
const env = { BOT_TOKEN: '99:stage', WEBHOOK_SECRET: 'stage', BOT_USERNAME: 'stage_bot', OAUTH_CLIENT_ID: 'stage' };
const world = fakeWorld();

// A page in a browser would call Telegram and Cloudflare's sign-in directly. Here, both calls come to this program.
const { files } = packBotShelf();
files['/page/send.js'].text = files['/page/send.js'].text.replace('return send(address, {', 'return send(`/stage/telegram?at=${encodeURIComponent(address)}`, {');
files['/page/access.js'].text = files['/page/access.js'].text.replaceAll('https://dash.cloudflare.com/oauth2', '/stage/sign-in');

/** The bot's messages go to the terminal, because there is no chat. */
const server = createServer(files, async (url, options) => {
  if (url.endsWith('/sendMessage')) {
    const { text, reply_markup: markup } = JSON.parse(options.body);
    console.log('The bot writes:', text, markup?.inline_keyboard[0][0].web_app.url ?? '');
    return Response.json({ ok: true, result: {} });
  }
  return world.send(url, options);
});

/** Telegram's proof for an invented person, in the place where Telegram's helper looks for it. */
function proof() {
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), user: '{"id":1,"first_name":"Ann"}' };
  const key = createHmac('sha256', 'WebAppData').update(env.BOT_TOKEN).digest();
  const hash = createHmac('sha256', key).update(`auth_date=${fields.auth_date}\nuser=${fields.user}`).digest('hex');
  return new URLSearchParams({ tgWebAppData: new URLSearchParams({ ...fields, hash }), tgWebAppVersion: '8.0', tgWebAppPlatform: 'stage' });
}

/** The parts of the world that only exist on this stage. Returns null for everything else. */
async function stage(url, body) {
  if (url.pathname === '/') {
    // The page takes the proof from the part after "#", which browsers never send. So the first visit is sent on once.
    if (!url.searchParams.has('seen')) {
      url.searchParams.set('seen', '1');
      return new Response(null, { status: 302, headers: { Location: `${url.pathname}${url.search}#${proof()}` } });
    }
  }
  if (url.pathname === '/stage/telegram') {
    const read = (value) => { try { return JSON.parse(value); } catch { return value; } };
    const fields = Object.fromEntries([...new URLSearchParams(body)].map(([name, value]) => [name, read(value)]));
    return world.send(url.searchParams.get('at'), { method: 'POST', body: JSON.stringify(fields) });
  }
  // "Authorize" always says yes, and comes straight back.
  if (url.pathname === '/stage/sign-in/auth') {
    return new Response(null, { status: 302, headers: { Location: `/back?code=stage&state=${url.searchParams.get('state')}` } });
  }
  if (url.pathname === '/stage/sign-in/token') return Response.json({ access_token: CLOUDFLARE_TOKEN, refresh_token: 'stage' });
  if (url.pathname === '/stage/sign-in/revoke') return new Response('');
  return null;
}

createWebServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = ['GET', 'HEAD'].includes(request.method) ? undefined : Buffer.concat(chunks);
  const url = new URL(request.url, ORIGIN);
  const answer = await stage(url, body?.toString()) ?? await server.fetch(new Request(url, { method: request.method, headers: request.headers, body }), env);
  response.writeHead(answer.status, Object.fromEntries(answer.headers));
  response.end(Buffer.from(await answer.arrayBuffer()));
}).listen(PORT, 'localhost', () => console.log(`Open ${ORIGIN}. The token for "Your bot" is ${BOT_TOKEN}`));
