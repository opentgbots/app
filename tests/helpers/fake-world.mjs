/**
 * A stand-in for Cloudflare and Telegram together, so that the installer can be tested without the internet.
 *
 * It keeps programs and databases in memory and answers the installer's web requests. Installed bots really run:
 * the fake Cloudflare starts the real shared code (createStart) with a real SQLite database. Only the bot's own
 * function is replaced, by one that writes down what it receives.
 *
 * It is written from Cloudflare's documentation and from what we saw in the experiments. It can't prove that Cloudflare
 * behaves like this; tests/live/installer.mjs does that.
 */

import cleanupProgram from '../../installer/cleanup-program.js';
import { createStart } from '../../shared/adapter/start.js';
import { fakeD1 } from './fake-d1.mjs';

export const CLOUDFLARE_TOKEN = 'cloudflare-token-for-tests';
export const BOT_TOKEN = '1000:bot-token-for-tests';
/** Real account numbers look like this: 32 characters from 0-9 and a-f. */
export const ACCOUNT = 'ab'.repeat(16);

/** An answer in Cloudflare's shape. */
const ok = (result) => Response.json({ success: true, errors: [], result });
const refuse = (status, code, message) => Response.json({ success: false, errors: [{ code, message }], result: null }, { status });
const NOT_FOUND = () => refuse(404, 10007, 'not found');

export function fakeWorld() {
  const world = {
    publicName: null, // the account's name for public addresses; a new account has none
    programs: new Map(), // name -> { id, name, subdomain, versions, running }
    databases: new Map(), // name -> { uuid, name, d1 }
    webhook: {}, // what Telegram was told with setWebhook
    settings: null, // what Telegram was told with setMySettings
    look: { pictures: [], setMyDescription: {}, setMyShortDescription: {} }, // the first bot's pictures, and its texts by language
    left: [], // the groups that a bot has left
    revoked: false, // true: Telegram no longer knows the bot token
    botToken: BOT_TOKEN, // the token that Telegram accepts; BotFather can replace it
    otherBots: new Map(), // token -> { id, username, webhook }: more bots of the same person, see addBot
    heard: [], // the texts that reached the bot's own function
    calls: [], // every web request, as "METHOD address"
    oldEdition: false, // true: installed bots have shared code from before bots could say anything about their token
    slow: 0, // so many requests to a public address fail before it works
    breakAt: null, // { call: number, after: boolean }: the connection breaks at this request, before or after it
    hiccup: null, // { call: number, after: boolean, times: number }: from this request on, Cloudflare answers so many times with
    // an error of its own, before or after doing the work
    numbers: 0, // gives every new thing its own id
  };
  const newId = () => `${String(world.numbers += 1).padStart(8, '0')}-0000-4000-8000-000000000000`;

  // --- Telegram ------------------------------------------------------------------------------
  function telegram(url, options) {
    const [, token, method] = url.match(/bot([^/]+)\/(\w+)$/);
    // A picture comes in a form, and everything else as JSON.
    const isForm = options.body instanceof FormData;
    const parameters = options.body && !isForm ? JSON.parse(options.body) : {};
    const other = world.otherBots.get(token);
    // Every bot has its own connection. The first one keeps it in world.webhook, where many tests look for it.
    const it = other ?? { id: 1000, username: 'invented_bot', get webhook() { return world.webhook; }, set webhook(value) { world.webhook = value; } };
    if (!other && (world.revoked || token !== world.botToken)) return Response.json({ ok: false, error_code: 401, description: 'Unauthorized' });
    const answers = {
      getMe: () => ({ id: it.id, is_bot: true, username: it.username }),
      getWebhookInfo: () => ({ url: it.webhook.url ?? '', pending_update_count: 0 }),
      setWebhook: () => { it.webhook = parameters; return true; },
      setMySettings: () => { it.settings = parameters; world.settings = parameters; return true; },
      getMyDescription: () => ({ description: world.look.setMyDescription[parameters.language_code ?? ''] ?? '' }),
      setMyDescription: () => { world.look.setMyDescription[parameters.language_code ?? ''] = parameters.description; return true; },
      getMyShortDescription: () => ({ short_description: world.look.setMyShortDescription[parameters.language_code ?? ''] ?? '' }),
      setMyShortDescription: () => { world.look.setMyShortDescription[parameters.language_code ?? ''] = parameters.short_description; return true; },
      getUserProfilePhotos: () => ({ total_count: world.look.pictures.length, photos: [] }),
      setMyProfilePhoto: () => {
        // Telegram looks into the field that the first one names after "attach://".
        const { type, photo } = JSON.parse(options.body.get('photo'));
        world.look.pictures.push({ type, file: options.body.get(photo.replace('attach://', '')) });
        return true;
      },
      leaveChat: () => { world.left.push(parameters.chat_id); return true; },
      deleteWebhook: () => { it.webhook = {}; return true; },
      sendMessage: () => ({ message_id: 1 }),
    };
    return Response.json({ ok: true, result: answers[method]() });
  }

  // --- The programs that are installed ----------------------------------------------------------
  async function visit(url, options) {
    if (world.slow > 0) { world.slow -= 1; throw new Error('this address doesn\'t exist yet'); }
    // Everything after the address, such as "/token", is for the program itself.
    const program = [...world.programs.values()].find((one) => one.subdomain.url === new URL(url).origin);
    const version = program?.running;
    if (!version) return new Response('there is nothing here', { status: 404 });
    const env = Object.fromEntries(version.bindings.map((binding) => [binding.name,
      binding.type === 'd1' ? [...world.databases.values()].find((one) => one.uuid === binding.database_id)?.d1 : binding.text]));
    if (version.main_module === 'cleanup.js') {
      globalThis.fetch = send; // the cleanup program uses the normal fetch, which leads to our Telegram here
      return cleanupProgram.fetch(new Request(url, options), env);
    }
    if (world.oldEdition) url = new URL(url).origin; // the older code gave the same answer at every address
    // Read from the generated start file what the real program would read: the label, and whether the bot works in groups.
    const [, label, groups] = version.texts['start.js'].match(/ }, (".*?")(, { groups: true })?\);/);
    const handlers = { message: (message, { group }) => { world.heard.push(message.text ?? `added to group ${group.id}`); } };
    return createStart(handlers, JSON.parse(label), { groups: groups !== undefined, send }).fetch(new Request(url, options), env);
  }

  // --- Cloudflare -----------------------------------------------------------------------------------
  /** Take over a connection from the running version, as the binding type "inherit" does. */
  function connect(program, bindings) {
    return bindings.map((binding) => (binding.type === 'inherit'
      ? program.running?.bindings.find((old) => old.name === binding.name) : binding));
  }

  /** What Cloudflare shows of a version. Secrets are named, but their values stay hidden. */
  const show = (version, withCode) => ({
    id: version.id,
    main_module: version.main_module,
    annotations: version.annotations,
    bindings: version.bindings.map(({ text, ...rest }) => (rest.type === 'secret_text' ? rest : { ...rest, text })),
    ...(withCode ? { modules: version.modules } : {}),
  });

  async function cloudflare(method, url, options) {
    if (options.headers.Authorization !== `Bearer ${CLOUDFLARE_TOKEN}`) return refuse(401, 10000, 'Authentication error');
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace('/client/v4', '');
    const body = options.body ? JSON.parse(options.body) : null;
    if (path === '/accounts') return ok([{ id: ACCOUNT, name: 'Test' }]);
    const [area, kind, name, more, version] = path.replace(`/accounts/${ACCOUNT}/`, '').split('/');

    if (area === 'workers' && kind === 'subdomain') {
      if (method === 'PUT') world.publicName = body.subdomain;
      return world.publicName ? ok({ subdomain: world.publicName }) : NOT_FOUND();
    }
    if (area === 'workers') {
      const program = world.programs.get(name);
      if (!name && method === 'GET') return ok(searchParams.get('page') === '1' ? [...world.programs.values()] : []);
      if (!name) {
        const created = { id: newId(), name: body.name, versions: [], running: null, settings: body,
          subdomain: { enabled: true, url: `https://${body.name}.${world.publicName}.workers.dev` } };
        world.programs.set(body.name, created);
        return ok(created);
      }
      if (!program) return NOT_FOUND();
      if (more === 'deployments') {
        return ok({ deployments: program.running ? [{ versions: [{ version_id: program.running.id, percentage: 100 }] }] : [] });
      }
      if (more === 'versions' && method === 'POST') {
        const bindings = connect(program, body.bindings);
        if (bindings.includes(undefined)) return refuse(400, 10057, 'nothing to inherit');
        const texts = Object.fromEntries(body.modules.map((m) => [m.name, Buffer.from(m.content_base64, 'base64').toString()]));
        if (Object.values(texts).some((text) => text.includes('BROKEN'))) return refuse(400, 10021, 'Uncaught SyntaxError');
        program.running = { ...body, id: newId(), bindings, texts };
        program.versions.push(program.running);
        return ok(show(program.running));
      }
      if (more === 'versions') {
        return ok(show(program.versions.find((one) => one.id === version), searchParams.get('include') === 'modules'));
      }
      if (method === 'DELETE') world.programs.delete(name);
      return ok(program);
    }
    // What is left is d1/database.
    if (!name && method === 'GET') return ok([...world.databases.values()].map(({ uuid, name: n }) => ({ uuid, name: n })));
    if (!name) {
      const created = { uuid: newId(), name: body.name, d1: fakeD1() };
      world.databases.set(body.name, created);
      return ok({ uuid: created.uuid, name: created.name });
    }
    const database = [...world.databases.values()].find((one) => one.uuid === name);
    if (!database) return NOT_FOUND();
    if (method === 'DELETE') { world.databases.delete(database.name); return ok(null); }
    if (body.params.length === 0 && body.sql.includes(';')) { database.d1.exec(body.sql); return ok([{ results: [], meta: {} }]); }
    return ok([await database.d1.prepare(body.sql).bind(...body.params).run()]);
  }

  /** Takes the place of `fetch`. */
  async function send(url, options = {}) {
    const method = options.method ?? 'GET';
    world.calls.push(`${method} ${url}`);
    const broken = world.breakAt?.call === world.calls.length;
    if (broken && !world.breakAt.after) throw new Error(`no internet for ${url}`);
    const { hiccup } = world;
    const stumbles = hiccup?.times > 0 && world.calls.length >= hiccup.call && url.startsWith('https://api.cloudflare.com/');
    if (stumbles) hiccup.times -= 1;
    // This is what the real Cloudflare answered in a friend's test.
    const stumble = () => refuse(500, 7500, 'internal error; reference = e_1');
    if (stumbles && !hiccup.after) return stumble();
    let answer;
    if (url.startsWith('https://api.telegram.org/')) answer = telegram(url, options);
    else if (url.startsWith('https://api.cloudflare.com/')) answer = await cloudflare(method, url, options);
    else answer = await visit(url, options);
    // The request arrived and did its work, but the phone never hears about it.
    if (broken) throw new Error(`no internet for ${url}`);
    return stumbles ? stumble() : answer;
  }

  let updates = 0;
  /** Play Telegram: deliver a message from a person to the connected bot. Returns the bot's verdict. */
  const write = (person, text) => deliver({ text, from: { id: person }, chat: { id: person, type: 'private' } });
  /** Play Telegram: deliver any message to the connected bot. */
  async function deliver(message) {
    const answer = await visit(world.webhook.url, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': world.webhook.secret_token },
      body: JSON.stringify({ update_id: updates += 1, message }),
    });
    return answer.text();
  }
  /** Play a person who opens an owner link. */
  const open = (person, link) => write(person, `/start ${new URL(link).searchParams.get('start')}`);

  /** Make one more bot at Telegram. Returns its token. */
  function addBot(username) {
    const id = 2000 + world.otherBots.size;
    world.otherBots.set(`${id}:bot-token-for-tests`, { id, username, webhook: {} });
    return `${id}:bot-token-for-tests`;
  }

  return Object.assign(world, { send, write, deliver, open, addBot });
}
