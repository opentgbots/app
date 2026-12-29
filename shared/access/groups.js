/**
 * The access check for groups (contract version 3): decides which groups and which people reach the bot.
 *
 * A group is open only if the owner added the bot to it. Everybody who writes in an open group reaches the bot. Who may do what there
 * is for the bot to decide.
 *
 * Telegram makes this harder than it sounds, see experiment 12 in docs/FINDINGS.md:
 *   - A group gets a new number when it grows into a "supergroup". So each group also has a number of ours that never changes.
 *   - Some news doesn't name the group. That is so for what somebody types behind the bot's name (an "inline query"), and for buttons
 *     below a line that was posted that way. Every button press brings a `chat_instance`, though: a text that stands for the chat. We
 *     learn it from the buttons where Telegram does name the group.
 *   - What somebody types behind the bot's name can come from anywhere in Telegram. So we remember who has used the bot in an open group.
 *
 * Like access.js, this file gets a `store` and doesn't know where the data is kept. d1-store.js explains its functions.
 */

/**
 * How old a message that only the bot can see may be, in seconds. After 15 seconds, Telegram no longer allows an answer that only this
 * person sees. When a bot is removed from a group, Telegram delivers old messages of this kind once more, as if they were new. Without
 * this limit, a bot would act on them a second time.
 */
const UNSEEN_SECONDS = 15;

/** An owner link that was opened in a group by mistake. Its code must not reach the bot. */
const OWNER_CODE = /^\/start(@\w+)? otb-/;

/** What we answer when nobody should hear anything. */
const IGNORED = { who: 'ignored', group: null };

/**
 * Decide about an update that doesn't come from a private chat.
 *
 * The results:
 *   member    let the bot handle it. `group` says which group it is, or null if Telegram doesn't tell and we don't know
 *   unwanted  somebody else than the owner has added the bot. It should leave
 *   ignored   nothing to do
 *
 * @param {object} update what Telegram sent
 * @param {object} store
 * @param {{ ownerId: number | null, botId: number, now: number }} known the owner, the bot's own number, and the time in seconds
 * @returns {Promise<{ who: string, group: { id: number, chat_id: number } | null }>} `id` never changes; `chat_id` is Telegram's number
 */
export async function checkGroup(update, store, { ownerId, botId, now }) {
  if (update.inline_query) return checkTyping(update.inline_query, store, ownerId);
  if (update.callback_query) return checkPress(update.callback_query, store);
  const message = update.message ?? update.edited_message;
  if (!['group', 'supergroup'].includes(message?.chat?.type)) return IGNORED; // a channel, or a kind of update that we don't know
  return checkMessage(message, store, { ownerId, botId, now });
}

/** Is this a person? Other bots don't count. */
const isPerson = (sender) => sender !== undefined && !sender.is_bot;

/** The part of a group's entry that the bot may see. */
const visible = ({ id, chat_id }) => ({ id, chat_id });

/** A message in a group. News such as "somebody joined" also arrives as a message. */
async function checkMessage(message, store, { ownerId, botId, now }) {
  const { chat, from } = message;

  // The group has become a supergroup. Both the old and the new group say so, and the second time changes nothing. This comes first,
  // because Telegram writes the news in the name of the group and not of a person.
  if (message.migrate_to_chat_id) await store.moveGroup(chat.id, message.migrate_to_chat_id);
  if (message.migrate_from_chat_id) await store.moveGroup(message.migrate_from_chat_id, chat.id);
  if (message.migrate_to_chat_id || message.migrate_from_chat_id) return IGNORED;

  // The bot was added, or somebody made a new group with the bot in it. `from` is the person who did that. An administrator who is set to
  // "anonymous" appears as a bot of Telegram, so we can't tell whether it is the owner.
  if (message.new_chat_members?.some(({ id }) => id === botId) || message.group_chat_created) {
    // The first part matters: as long as nobody owns the bot, nobody may count as the owner.
    if (ownerId === null || from?.id !== ownerId) {
      await store.closeGroup(chat.id); // maybe the owner had added the bot to the same group before
      return { who: 'unwanted', group: null };
    }
    const group = await store.openGroup(chat.id);
    await store.remember(group.id, from.id);
    return { who: 'member', group: visible(group) };
  }
  if (message.left_chat_member?.id === botId) {
    await store.closeGroup(chat.id);
    return IGNORED; // the bot couldn't answer any more
  }

  // `sender_chat` is set if somebody writes in the name of a group or a channel. We can't tell who that is.
  if (!isPerson(from) || message.sender_chat) return IGNORED;
  const isUnseen = message.ephemeral_message_id !== undefined; // only this person and the bot can see it
  if (isUnseen && now - message.date > UNSEEN_SECONDS) return IGNORED;
  if (OWNER_CODE.test(message.text ?? '')) return IGNORED;
  const group = await store.findGroup(chat.id);
  if (!group) return IGNORED;

  if (message.left_chat_member) await store.forget(group.id, message.left_chat_member.id);
  else await store.remember(group.id, from.id);
  return { who: 'member', group: visible(group) };
}

/** A button was pressed. */
async function checkPress({ from, message, chat_instance: instance }, store) {
  if (!isPerson(from)) return IGNORED;
  const chat = message?.chat;
  let group = chat ? await store.findGroup(chat.id) : null;
  if (group) {
    // Here Telegram names the group, so we learn what stands for it elsewhere.
    if (instance && group.chat_instance !== instance) await store.learnInstance(group.id, instance);
  } else {
    // A normal message names its group correctly, so this one isn't open. Only two kinds of buttons may go on: below a line that was
    // posted from behind the bot's name (no message at all), and below an unseen answer to such a button (with a group number that
    // belongs to no real group).
    if (chat && message.ephemeral_message_id === undefined) return IGNORED;
    group = instance ? await store.findInstance(instance) : null;
    // We don't know the group yet, for example because it has just become a supergroup. Somebody from an open group may go on, and the bot
    // has to find out by itself what the button belongs to.
    if (!group) return await store.knows(from.id) ? { who: 'member', group: null } : IGNORED;
  }
  await store.remember(group.id, from.id);
  return { who: 'member', group: visible(group) };
}

/** Somebody is typing behind the bot's name, in any chat. Telegram doesn't tell us in which one. */
async function checkTyping({ from }, store, ownerId) {
  if (!isPerson(from)) return IGNORED;
  const isWelcome = (ownerId !== null && from.id === ownerId) || await store.knows(from.id);
  return isWelcome ? { who: 'member', group: null } : IGNORED;
}
