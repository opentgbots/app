/**
 * Test bot, version 1. Telegram Serverless and our start file both call this for every message.
 * It is written exactly as Telegram's documentation asks, so the same file should run on both hosts.
 */

import { api, kv } from 'sdk';
import { answer } from '../lib/words.js';

export default async function (message) {
  // Add one to a number stored under this chat's name. The number has to survive an update of the bot.
  const count = await kv.incr(`count:${message.chat.id}`);
  await api.sendMessage({ chat_id: message.chat.id, text: answer(count) });
}
