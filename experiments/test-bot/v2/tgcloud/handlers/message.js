/** Test bot, version 2. It has one more file than version 1 and a different answer. */

import { api, kv } from 'sdk';
import { answer } from '../lib/words.js';
import { mood } from '../lib/mood.js';

export default async function (message) {
  // The same key as in version 1: if the update kept the database, the counting simply goes on.
  const count = await kv.incr(`count:${message.chat.id}`);
  await api.sendMessage({ chat_id: message.chat.id, text: `${answer(count)} ${mood(count)}` });
}
