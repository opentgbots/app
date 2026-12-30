/**
 * Shows BotShelf's page in a normal browser, without Telegram, Cloudflare or any token.
 *
 * It is a stage: the page, the server and the installer are the real ones, and the world around them is the stand-in from
 * the tests. Use it to look at the page while changing it. Telegram's window for creating a bot always says yes here, and
 * new bots are slow to wake up, as in reality.
 *
 * To see what happens when no bot is created, open one of these first, in another tab:
 *   /stage/window/no       the window is closed without a bot
 *   /stage/window/silent   the window never tells us anything
 *   /stage/window/yes      back to normal
 *
 * To revoke the token of the bot whose token you pasted: /stage/revoke. Its new token is then 1000:new-token-for-tests. To see bots that
 * were installed before they could say anything about their token: /stage/edition/old, and /stage/edition/new for back to normal.
 *
 * To see a page that can't start: /stage/files/no, and /stage/files/yes for back to normal.
 *
 * To see the page in Italian: /?lang=it. To see the picture and the texts that new bots got: /stage/look
 *
 * Usage: node tests/live/stage.mjs, then open http://localhost:8790
 * With PORT=8791 before it, it uses another port, so that several stages can run at the same time.
 */

import { createHmac } from 'node:crypto';
import { createServer as createWebServer } from 'node:http';
import { packBotShelf } from '../../botshelf/package.mjs';
import { createServer } from '../../botshelf/server.js';
import { fakeMailboxes } from '../helpers/fake-mailbox.mjs';
import { BOT_TOKEN, CLOUDFLARE_TOKEN, fakeWorld } from '../helpers/fake-world.mjs';

const PORT = Number(process.env.PORT ?? 8790);
const ORIGIN = `http://localhost:${PORT}`;
const env = { BOT_TOKEN: '99:stage', WEBHOOK_SECRET: 'stage', BOT_USERNAME: 'stage_bot', OAUTH_CLIENT_ID: 'stage', MAILBOX: fakeMailboxes() };
const world = fakeWorld();

// A page in a browser would call Telegram and Cloudflare's sign-in directly. Here, both calls come to this program.
const { files } = packBotShelf();
files['/page/send.js'].text = files['/page/send.js'].text.replaceAll('return send(address, {', 'return send(`/stage/telegram?at=${encodeURIComponent(address)}`, {');
files['/page/access.js'].text = files['/page/access.js'].text.replaceAll('https://dash.cloudflare.com/oauth2', '/stage/sign-in');

files['/page/page.js'].text = files['/page/page.js'].text.replace('telegram.requestChat(id, ', 'fetch("/stage/new-bot", { method: "POST" }).then((answer) => answer.json()).then(');
let filesWork = true; // can the page load the bots' files? See the top
let windowSays = 'yes'; // what Telegram's window for creating a bot does, see the top

let newest = null; // the token of the bot that was created last
/** Everything on the internet takes a moment. Without this, one would never see the signs that the page is busy. */
const moment = () => new Promise((done) => { setTimeout(done, 350); });

/** The bot's messages go to the terminal, because there is no chat. */
const server = createServer(files, async (url, options) => {
  if (url.endsWith('/sendMessage')) {
    const { text, reply_markup: markup } = JSON.parse(options.body);
    console.log('The bot writes:', text, markup?.inline_keyboard[0][0].web_app.url ?? '');
    return Response.json({ ok: true, result: { message_id: 1 } });
  }
  if (/savePrepared|deleteMessage/.test(url)) return Response.json({ ok: true, result: { id: 'stage' } });
  if (url.endsWith('/getManagedBotToken')) return Response.json({ ok: true, result: newest });
  await moment();
  return world.send(url, options);
});

/** Telegram's proof for an invented person with this language, in the place where Telegram's helper looks for it. */
function proof(language) {
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 1, first_name: 'Ann', language_code: language }) };
  const key = createHmac('sha256', 'WebAppData').update(env.BOT_TOKEN).digest();
  const hash = createHmac('sha256', key).update(`auth_date=${fields.auth_date}\nuser=${fields.user}`).digest('hex');
  return new URLSearchParams({ tgWebAppData: new URLSearchParams({ ...fields, hash }), tgWebAppVersion: '9.6', tgWebAppPlatform: 'stage' });
}

/** The parts of the world that only exist on this stage. Returns null for everything else. */
async function stage(url, body, type) {
  if (url.pathname === '/') {
    // The page takes the proof from the part after "#", which browsers never send. So the first visit is sent on once.
    if (!url.searchParams.has('seen')) {
      url.searchParams.set('seen', '1');
      return new Response(null, { status: 302, headers: { Location: `${url.pathname}${url.search}#${proof(url.searchParams.get('lang') ?? 'en')}` } });
    }
  }
  if (url.pathname === '/stage/look') {
    // Every new bot has the same look here, because our fake world keeps only that of its first bot.
    const pictures = await Promise.all(world.look.pictures.map(async ({ file }) => `<img src="data:image/jpeg;base64,${Buffer.from(await file.arrayBuffer()).toString('base64')}">`));
    return new Response(`<!doctype html><meta charset="utf-8"><style>img { width: 200px; border-radius: 50%; margin: 8px }</style>${pictures.join('')}<pre>${
      JSON.stringify({ ...world.look, pictures: pictures.length }, null, 2)}</pre>`, { headers: { 'Content-Type': 'text/html' } });
  }
  // A call with a picture is a form of another kind, which can hold files.
  if (url.pathname === '/stage/telegram' && type?.startsWith('multipart/')) {
    return world.send(url.searchParams.get('at'), { method: 'POST', body: await new Response(body, { headers: { 'Content-Type': type } }).formData() });
  }
  if (url.pathname === '/stage/telegram') {
    const read = (value) => { try { return JSON.parse(value); } catch { return value; } };
    const fields = Object.fromEntries([...new URLSearchParams(body.toString())].map(([name, value]) => [name, read(value)]));
    return world.send(url.searchParams.get('at'), { method: 'POST', body: JSON.stringify(fields) });
  }
  // Telegram's window for creating a bot: somebody confirms the name after a moment, and Telegram tells our server.
  if (url.pathname === '/stage/revoke') {
    world.botToken = '1000:new-token-for-tests';
    return new Response(`Revoked. The new token is ${world.botToken}`);
  }
  if (url.pathname.startsWith('/stage/edition/')) {
    world.oldEdition = url.pathname.endsWith('/old');
    return new Response(`Bots have the old shared code: ${world.oldEdition}`);
  }
  if (url.pathname.startsWith('/stage/files/')) {
    filesWork = url.pathname.endsWith('/yes');
    return new Response(`The bots' files now work: ${filesWork}`);
  }
  if (!filesWork && url.pathname.startsWith('/files/')) return new Response('', { status: 503 });
  if (url.pathname.startsWith('/stage/window/')) {
    windowSays = url.pathname.split('/').at(-1);
    return new Response(`Telegram's window now says: ${windowSays}`);
  }
  if (url.pathname === '/stage/new-bot') {
    await moment();
    if (windowSays === 'no') return Response.json(false);
    if (windowSays === 'silent') return new Promise(() => {}); // an answer that never comes
    const username = `hello_${world.otherBots.size + 1}_bot`;
    newest = world.addBot(username);
    world.slow = 6;
    const person = { id: 1 };
    await server.fetch(new Request(`${ORIGIN}/telegram`, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': env.WEBHOOK_SECRET },
      body: JSON.stringify({ message: { from: person, chat: { ...person, type: 'private' }, managed_bot_created: { bot: { id: Number(newest.split(':')[0]), username } } } }),
    }), env);
    return Response.json(true);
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
  const answer = await stage(url, body, request.headers['content-type']) ?? await server.fetch(new Request(url, { method: request.method, headers: request.headers, body }), env);
  response.writeHead(answer.status, Object.fromEntries(answer.headers));
  response.end(Buffer.from(await answer.arrayBuffer()));
}).listen(PORT, 'localhost', () => console.log(`Open ${ORIGIN}. To paste: the bot token ${BOT_TOKEN}, the Cloudflare key ${CLOUDFLARE_TOKEN}`));
