/**
 * Runs a real bot on this computer, with a Telegram that we play. Used for the example chats, see ../examples.test.mjs.
 *
 * The bot writes `import { api, kv } from 'sdk'`. Here it gets the same `api` and `kv` as on Cloudflare: our real shared code, with a
 * real SQLite database in memory. Only Telegram at the other end is ours. It remembers the chat as a person would see it.
 */

import { registerHooks } from 'node:module';
import { createApi } from '../../shared/adapter/api.js';
import { KV_TABLE, createKv } from '../../shared/adapter/kv.js';
import { fakeD1 } from './fake-d1.mjs';

// The real sdk.js runs only on Cloudflare, so this file takes its place: it has the same names, see the exports below. The hook tells
// Node where to look when a bot asks for 'sdk'.
registerHooks({ resolve: (name, context, next) => next(name === 'sdk' ? import.meta.url : name, context) });

export { BotApiError } from '../../shared/adapter/api.js';
export { InputFile } from '../../shared/adapter/files.js';
export { KvError } from '../../shared/adapter/kv.js';

let database; // the bot's database
let chat; // number of the message -> what the bot sent
let files; // file_id -> the content of a file that the person has sent
let number; // the number of the last message. Telegram numbers the messages of a chat in their order
let suggestions; // what the bot has suggested last while somebody was typing behind its name

/** The bot itself, as Telegram describes it. */
export const BOT = { id: 1, is_bot: true, first_name: 'The bot', username: 'played_bot' };

/** Forget everything, as if the bot had just been installed. */
export function reset() {
  database = fakeD1();
  database.exec(KV_TABLE);
  chat = new Map();
  files = new Map();
  number = 0;
  suggestions = [];
}

/** Read what the bot sent. Without a file it is JSON, and with one it is a form, in which everything but texts and files is JSON. */
async function read({ headers, body }) {
  if (headers['Content-Type'] === 'application/json') return JSON.parse(body);
  const form = await new Response(body, { headers }).formData();
  const value = (field) => { try { return JSON.parse(field); } catch { return field; } };
  return Object.fromEntries([...form].map(([name, field]) => [name, typeof field === 'string' ? value(field) : field]));
}

/** Takes the place of `fetch`: plays the few functions of Telegram that our bots use. A bot that needs another one stops here. */
async function telegram(address, options) {
  const { pathname } = new URL(address);
  if (pathname.startsWith('/file/')) return new Response(files.get(pathname.split('/').at(-1)));
  const method = pathname.split('/').at(-1);
  const sent = await read(options);
  /** A new message of the bot. */
  const add = () => {
    number += 1;
    chat.set(number, sent);
    // In a group, a message with these parameters is seen by one person only. Telegram gives it a number of another kind.
    return sent.ephemeral_message_parameters ? { ephemeral_message_id: number } : { message_id: number };
  };
  const functions = {
    sendMessage: add,
    sendPhoto: add,
    sendDocument: add,
    editMessageText: () => { chat.set(sent.message_id, sent); return true; },
    answerCallbackQuery: () => true, // the note that appears for a moment. It isn't part of the chat
    getMe: () => BOT,
    setMyCommands: () => true,
    setMySettings: () => true,
    editEphemeralMessageText: () => { chat.set(sent.ephemeral_message_id, { ...chat.get(sent.ephemeral_message_id), ...sent }); return true; },
    deleteEphemeralMessage: () => chat.delete(sent.ephemeral_message_id),
    answerInlineQuery: () => { suggestions = sent.results; return true; },
    getFile: () => ({ file_path: `photos/${sent.file_id}` }),
  };
  if (!functions[method]) throw new Error(`Our played Telegram doesn't know ${method} yet. Add it here`);
  return Response.json({ ok: true, result: functions[method]() });
}

export const api = createApi(() => '1:played', telegram);
export const kv = createKv(() => database);

/** The messages that the bot has sent since message `since`, as they look now, after all corrections. */
export const answersSince = (since) => [...chat].filter(([at]) => at > since).map(([, sent]) => sent);
/** All messages of the bot that can be seen now, the newest first, each with its number. */
export const visible = () => [...chat].sort(([a], [b]) => b - a);
/** What the bot has suggested last while somebody was typing behind its name. */
export const suggested = () => suggestions;
/** A line of the person has appeared in the chat. The bot didn't send it, but its buttons belong to the bot. */
export const addLine = (line) => { number += 1; chat.set(number, line); return number; };
/** The number of the newest message in the chat. */
export const newest = () => number;
/** The number for the next message of the person. */
export const nextNumber = () => { number += 1; return number; };
/** Put a file at "Telegram", as if the person had sent it. */
export const addFile = (id, bytes) => files.set(id, bytes);
