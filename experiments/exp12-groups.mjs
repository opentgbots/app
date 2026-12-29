/**
 * Experiment 12: what does a bot see in a group, and what do the people there see of it?
 *
 * A small bot runs on this computer for as long as this script runs. It isn't installed on Cloudflare: Telegram also lets a bot ask for
 * its news ("getUpdates") instead of having it delivered to an address. The news is the same, and nothing has to be removed afterwards.
 *
 * What it does in a group:
 *   - When it is added, it posts one normal message with a button.
 *   - The button and the command /split open a menu that only one person should see (an "ephemeral message").
 *   - "Add an expense" asks for an amount and a reason, for example "24 Pizza", and then shows the names as buttons. There are three
 *     ways to compare. A and B ask Telegram, in the two documented forms, to open the text field as an answer to the bot. On an iPhone,
 *     neither did that: the text then went to the whole group, and not to the bot. C needs no typing, only buttons.
 *   - D puts the bot's name into the text field ("inline mode"). While the person types behind it, the bot suggests the finished line,
 *     and one tap posts it for everybody. Below it, "Change" opens the names.
 *   - E asks in a normal message that everybody sees. It shows whether an iPhone opens the answer field at least there.
 *   - F is D the other way round: the menu begins with the names, all ticked, and who paid. Then the person writes the amount as in D.
 *     So the posted line is right at once, also if not everybody shares the expense.
 *   - "Save" posts one short, silent line for everybody.
 *   - If somebody tags the bot, it says so.
 *
 * What it prints: which kinds of news arrive, and what Telegram answers. People are called "person 1", "person 2" and so on, groups
 * "group 1". Names, usernames, numbers and texts are never printed. Only for a tag or an amount does it say what kind of text it was.
 *
 * Usage: node experiments/exp12-groups.mjs          run the bot until you press Ctrl+C. The menu shows way F
 *        node experiments/exp12-groups.mjs all      the same, but the menu also shows the ways A to E
 *        node experiments/exp12-groups.mjs look     only show the bot's settings, and change nothing
 *
 * It needs the line TELEGRAM_GROUP_BOT_TOKEN= in the token file, with the token of a bot that does nothing else.
 *
 * References:
 *   https://core.telegram.org/bots/api#ephemeral-messages-and-commands
 *   https://core.telegram.org/bots/api#getupdates
 *   https://core.telegram.org/bots/features#privacy-mode
 */

import { say, token } from './lib/tokens.mjs';

/** The kinds of news that our installed bots get. Whatever arrives as one of these also reaches a real bot. */
const CONTRACT = ['message', 'edited_message', 'callback_query'];
/**
 * Installed bots don't get these two. The first tells a bot about its own membership, and we ask for it only to compare. The second
 * brings what somebody is typing behind the bot's name, which way D needs.
 */
const COMPARE = ['my_chat_member', 'inline_query'];

/** Telegram writes messages of anonymous administrators in the name of this account. */
const ANONYMOUS = 'GroupAnonymousBot';

const botToken = token('TELEGRAM_GROUP_BOT_TOKEN');

/** Call Telegram. Returns its whole answer, because a refusal is a result here and not an accident. */
async function ask(method, parameters = {}) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parameters),
      // Telegram holds "getUpdates" for up to 30 seconds. After 45, the connection must be dead, and we try again. Without this limit,
      // the bot once hung for two minutes, and its buttons did nothing.
      signal: AbortSignal.timeout(45_000),
    });
    return await response.json();
  } catch {
    // The original error could contain the address, and the address contains the token.
    return { ok: false, description: 'no connection' };
  }
}

/** Call Telegram and print whether it agreed. */
async function tell(what, method, parameters) {
  const answer = await ask(method, parameters);
  print(`   ${answer.ok ? 'ok     ' : 'REFUSED'} ${what}${answer.ok ? '' : `: ${answer.description}`}`);
  return answer.ok ? answer.result : null;
}

const print = (text) => say(`${new Date().toISOString().slice(11, 19)} ${text}`);

/** Give everybody a number in the order in which they appear, so that no name or Telegram number is printed. */
function numbering(word) {
  const seen = new Map();
  return (id) => {
    if (id === undefined) return `no ${word}`;
    if (!seen.has(id)) seen.set(id, seen.size + 1);
    return `${word} ${seen.get(id)}`;
  };
}
const person = numbering('person');
const group = numbering('group');
/**
 * Telegram gives every button press a "chat_instance", which stands for the chat of the button. If it is the same for all buttons of one
 * group, a bot can recognise the group even where Telegram doesn't name it.
 */
const instance = numbering('instance');

const { result: me, description } = await ask('getMe');
if (!me) throw new Error(`Telegram doesn't accept the token in the line TELEGRAM_GROUP_BOT_TOKEN: ${description}`);
const { result: hook } = await ask('getWebhookInfo');
say(`The bot may be added to groups: ${me.can_join_groups}`);
say(`It reads all messages in groups: ${me.can_read_all_group_messages}`);
say(`It is connected to a program: ${hook.url !== ''}`);
if (process.argv[2] === 'look') process.exit(0);
// While a bot delivers its news to an address, it can't be asked for it. We never disconnect a bot that somebody may still use.
if (hook.url) throw new Error('This bot still works for a program. Remove that bot first, or use another one.');

// --- What the bot remembers while it runs ---------------------------------------------------------------------------

let menus = 0; // every menu gets a number. If a person never sees number 4, that one didn't arrive
const names = new Map(); // group -> Map of person -> first name. They appear on buttons, but are never printed
const drafts = new Map(); // "group/person" -> the expense that this person is entering
const opened = new Map(); // way F: person -> their open menu, with the names and who paid
const lines = new Map(); // way D: the random text in the button of a line -> the expense, and the group in which it was posted

const draftKey = (chat, user) => `${chat.id}/${user.id}`;
const remember = (chat, user) => {
  if (!names.has(chat.id)) names.set(chat.id, new Map());
  if (!user.is_bot) names.get(chat.id).set(user.id, user.first_name);
};

/** The ways A to E. They stay here so that the comparison can be repeated. */
const OTHER_WAYS = [
  [{ text: 'A: write the amount', callback_data: 'add' }],
  [{ text: 'B: write the amount', callback_data: 'addB' }],
  [{ text: 'C: tap the amount', callback_data: 'pad' }],
  // This button doesn't tell the bot anything. The app itself writes "@name " into the text field of this chat.
  [{ text: 'D: write behind my name', switch_inline_query_current_chat: '' }],
  [{ text: 'E: write, seen by everybody', callback_data: 'addE' }],
];
const TICKS = ['✕', '✓', '✓✓']; // left out, normal share, double share

/** The menu of way F: two names in a row, who paid, and the button that writes the bot's name into the text field, as in D. */
function menuFor(draft) {
  const buttons = draft.people.map(({ name, share }, i) => ({ text: `${TICKS[share]} ${name}`, callback_data: `who:${i}` }));
  const rows = [];
  while (buttons.length) rows.push(buttons.splice(0, 2));
  return { inline_keyboard: [
    ...rows,
    [{ text: `Paid by: ${draft.payer}`, callback_data: 'payer' }],
    [{ text: '✍️ Write the amount', switch_inline_query_current_chat: '' }],
    ...(process.argv[2] === 'all' ? OTHER_WAYS : []),
    [{ text: 'Close', callback_data: 'close' }],
  ] };
}
const menuText = (number) => `New expense (menu ${number})\nTap a name for a double share, and once more to leave somebody out. Then write the amount.`;

/** The buttons with the names. One tap: double share, two taps: left out, three taps: normal again. */
const nameButtons = (draft) => ({ inline_keyboard: [
  ...draft.people.map(({ name, share }, i) => [{ text: `${TICKS[share]} ${name}`, callback_data: `share:${i}` }]),
  [{ text: 'Save', callback_data: 'save' }],
] });
const draftText = (draft) => `${draft.amount}${draft.reason && ` for ${draft.reason}`}. Tap a name to change it.`;

/** Way C: a small keypad, and fixed reasons. The amount is kept as the text that the person has tapped so far. */
const REASONS = ['Food', 'Drinks', 'Travel', 'Home', 'Other'];
const pad = { inline_keyboard: [
  ...[['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['.', '0', '⌫']].map((row) => row.map((key) => ({ text: key, callback_data: `key:${key}` }))),
  REASONS.map((reason) => ({ text: reason, callback_data: `reason:${reason}` })),
] };
const padText = (typed) => `Amount: ${typed || '…'}\nTap the amount, and then what it was for.`;
/** The amount after one more tap. Anything that wouldn't be an amount, such as a second point or a third decimal, changes nothing. */
const press = (typed, key) => {
  if (key === '⌫') return typed.slice(0, -1);
  return /^\d{1,6}(\.\d{0,2})?$/.test(typed + key) ? typed + key : typed;
};

/**
 * Read what a person wrote: "33.50 Pizza at La bella Italia", "Pizza 24", "24,50 € Pizza" or only "24".
 *
 * The amount is the number at the beginning, or else the one at the end. So other numbers may stand in the reason: "12 Route 66".
 * @returns {{ amount: string, reason: string } | null} null if there is no amount
 */
function readExpense(text) {
  const clean = text.replace(/[€$£]/g, ' ').replace(/\s+/g, ' ').trim();
  const [, first, after] = clean.match(/^(\d{1,6}(?:[.,]\d{1,2})?)(?:\s+(.*))?$/) ?? [];
  const [, before, last] = clean.match(/^(.*\S)\s+(\d{1,6}(?:[.,]\d{1,2})?)$/) ?? [];
  const amount = Number((first ?? last ?? '0').replace(',', '.'));
  return amount > 0 ? { amount: amount.toFixed(2), reason: (first ? after : before) || '' } : null;
}

/** The line for everybody: what, who paid, and who shares it. It stays in the chat and always shows the newest state. */
const sharersOf = (people) => people.filter(({ share }) => share).map(({ name, share }) => (share === 2 ? `${name} (double)` : name)).join(', ');
const lineFor = ({ amount, reason, payer }, sharers) => `💶 ${amount}${reason && ` · ${reason}`}\nPaid by ${payer}\nSplit between ${sharers}`;
const changeButton = (mark) => ({ inline_keyboard: [[{ text: 'Change', callback_data: `change:${mark}` }]] });

/** Two invented people, so that somebody who tests alone can also split unevenly. */
const INVENTED = ['Carla (invented)', 'Dan (invented)'];
/** Everybody the bot has heard of in this group, and the invented people, with a normal share. */
const everybody = (chat) => [...(names.get(chat.id)?.values() ?? []), ...INVENTED].map((name) => ({ name, share: 1 }));

// --- What it does with news --------------------------------------------------------------------------------------------

/** Open the menu for one person. `how` says which event allows us to do so; without one, Telegram would refuse. */
async function openMenu(chat, user, how) {
  menus += 1;
  const draft = { chat, number: menus, people: everybody(chat), payer: user.first_name };
  const sent = await tell(`send menu ${menus} to ${person(user.id)} only`, 'sendMessage', {
    chat_id: chat.id, text: menuText(menus), reply_markup: menuFor(draft),
    ephemeral_message_parameters: { receiver_user_id: user.id, ...how.parameters }, ...how.outside,
  });
  // What the person types later comes without a group. So the open menu is remembered for the person alone.
  opened.set(user.id, { ...draft, unseen: sent?.ephemeral_message_id });
}

/** Say in words what kind of message this is. This is the main result of the experiment. */
function describe(message) {
  const text = message.text ?? '';
  const tagged = (message.entities ?? []).some(({ type, offset, length }) => type === 'mention'
    && text.slice(offset, offset + length).toLowerCase() === `@${me.username.toLowerCase()}`);
  return [
    message.ephemeral_message_id !== undefined && 'UNSEEN by the others',
    text.startsWith('/') && 'command',
    tagged && 'TAGS THE BOT',
    message.reply_to_message && `answer to ${message.reply_to_message.from?.id === me.id ? 'the bot' : 'somebody else'}`,
    message.via_bot && `POSTED THROUGH ${message.via_bot.id === me.id ? 'THIS BOT' : 'another bot'}`,
    text && readExpense(text) && 'has one amount',
    message.new_chat_members && `JOINED: ${message.new_chat_members.map((one) => (one.id === me.id ? 'THE BOT' : person(one.id))).join(', ')}`,
    message.left_chat_member && `LEFT: ${message.left_chat_member.id === me.id ? 'THE BOT' : person(message.left_chat_member.id)}`,
    message.group_chat_created && 'GROUP CREATED with the bot in it',
    message.supergroup_chat_created && 'SUPERGROUP CREATED',
    message.migrate_to_chat_id && `MOVES TO ${group(message.migrate_to_chat_id)}`,
    message.migrate_from_chat_id && `COMES FROM ${group(message.migrate_from_chat_id)}`,
    message.sender_chat && `written in the name of ${message.sender_chat.id === message.chat.id ? 'this group' : 'another chat'}`,
    message.from?.username === ANONYMOUS && 'sender is Telegram\'s stand-in for anonymous administrators',
  ].filter(Boolean).join(', ') || 'an ordinary message';
}

async function onMessage(message, isEdit) {
  const { chat, from } = message;
  const minutes = Math.round(Date.now() / 60_000 - message.date / 60);
  print(`${isEdit ? 'CHANGED message' : 'message'}${minutes > 0 ? `, ${minutes} minutes old,` : ''} in ${group(chat.id)} (${chat.type}) from ${person(from?.id)}: ${describe(message)}`);
  if (chat.type === 'private' || isEdit) return;
  if (from) remember(chat, from);
  for (const one of message.new_chat_members ?? []) remember(chat, one);

  if (message.new_chat_members?.some((one) => one.id === me.id) || message.group_chat_created) {
    await tell('post the message with the button for everybody', 'sendMessage', {
      chat_id: chat.id, text: 'Test: this message is for everybody. The button opens a menu that only you should see.',
      reply_markup: { inline_keyboard: [[{ text: 'Open the menu', callback_data: 'menu' }]] },
    });
    return;
  }
  /** An unseen message may be answered unseen within 15 seconds. */
  const how = { parameters: {}, outside: { reply_parameters: { ephemeral_message_id: message.ephemeral_message_id } } };
  if (/^\/split(@\w+)?$/.test(message.text ?? '')) {
    // If the command came as a normal message, Telegram should refuse the menu. That is a result too.
    await openMenu(chat, from, message.ephemeral_message_id === undefined ? { parameters: {}, outside: {} } : how);
    return;
  }

  if (message.via_bot?.id === me.id) {
    // Way D: the line is in the chat already. When somebody presses its button, Telegram won't tell us the group. But this message
    // brings both, the group and the button with our random text, so here we can write down which line is where.
    const mark = message.reply_markup?.inline_keyboard[0][0].callback_data?.split(':')[1];
    print(`   the line brings its button along, so we know its group: ${lines.has(mark)}`);
    if (!lines.has(mark)) return;
    lines.get(mark).chat = chat;
    // The menu has done its duty.
    const menu = opened.get(from.id);
    if (menu?.chat.id !== chat.id) return;
    opened.delete(from.id);
    await tell('take the menu away', 'deleteEphemeralMessage', { chat_id: chat.id, receiver_user_id: from.id, ephemeral_message_id: menu.unseen });
    return;
  }

  const draft = from && drafts.get(draftKey(chat, from));
  const expense = message.text && readExpense(message.text);
  if (draft?.waiting && !expense && message.reply_to_message !== undefined && message.ephemeral_message_id !== undefined) {
    await tell('say that this is no amount', 'sendMessage', {
      chat_id: chat.id, text: 'I need one amount, for example: 24 Pizza. Please answer my question again.',
      ephemeral_message_parameters: { receiver_user_id: from.id }, ...how.outside,
    });
    return;
  }
  if (draft?.waiting && expense) {
    Object.assign(draft, { waiting: false, ...expense, people: everybody(chat) });
    if (draft.open) {
      // Way E: the question was for everybody. It has done its duty, so it goes away. The person's own message stays.
      await tell('delete the question that everybody saw', 'deleteMessage', { chat_id: chat.id, message_id: draft.open });
      await tell('post the line for everybody, silently', 'sendMessage', {
        chat_id: chat.id, disable_notification: true, text: `Test: ${from.first_name} paid ${draft.amount} for ${draft.reason}.`,
      });
      return;
    }
    // Two ways to go on. First, change the question that this person already has on the screen.
    const changed = draft.question && await tell('turn the question into the names', 'editEphemeralMessageText', {
      chat_id: chat.id, receiver_user_id: from.id, ephemeral_message_id: draft.question,
      text: draftText(draft), reply_markup: nameButtons(draft),
    });
    // Second, a new unseen message. It works only if the answer itself was unseen.
    if (!changed && message.ephemeral_message_id !== undefined) {
      await tell('send the names as a new unseen message', 'sendMessage', {
        chat_id: chat.id, text: draftText(draft), reply_markup: nameButtons(draft),
        ephemeral_message_parameters: { receiver_user_id: from.id }, ...how.outside,
      });
    }
    return;
  }
  if (describe(message).includes('TAGS THE BOT')) {
    await tell('answer the tag, for everybody', 'sendMessage', { chat_id: chat.id, text: 'Test: tagging me reached me.' });
  }
}

/** Way D: "Change" was pressed below a line. */
async function onChange({ id, from, data, message, inline_message_id: inlineId, chat_instance: place }) {
  print(`button "change" by ${person(from.id)}, ${instance(place)}. Telegram names the group: ${message?.chat !== undefined}, and gives a number for the line: ${inlineId !== undefined}`);
  await ask('answerCallbackQuery', { callback_query_id: id });
  const mark = data.split(':')[1];
  const line = lines.get(mark);
  if (!line?.chat) return print('   this line is from before a restart, or its group is unknown');
  remember(line.chat, from);
  const draft = { ...line, mark, inlineId };
  // Without a receiver and without a chat, this is an "ephemeral reply" to the button. Telegram then finds the group itself.
  const sent = await tell(`show the names to ${person(from.id)} only`, 'sendMessage', {
    text: draftText(draft), reply_markup: nameButtons(draft), ephemeral_message_parameters: { callback_query_id: id },
  });
  if (sent) print(`   Telegram's answer names the group: ${sent.chat?.id === line.chat.id}, and gives the unseen message a number: ${sent.ephemeral_message_id !== undefined}`);
  draft.unseen = sent?.ephemeral_message_id;
  drafts.set(draftKey(line.chat, from), draft);
  drafts.set(from.id, draft); // in case the next press doesn't name the group either
  return undefined;
}

async function onButton(query) {
  const { id, from, data, message } = query;
  if (data.startsWith('change:')) return onChange(query);
  const held = drafts.get(from.id);
  // The names behind "Change" come back with another group number than the real one. So we recognise them by the number of the message.
  const afterChange = held !== undefined && held.unseen === message?.ephemeral_message_id && held.chat.id !== message?.chat?.id;
  const chat = message?.chat ?? held?.chat;
  if (!chat) return print(`button "${data}" from an unknown group`);
  const unseen = message?.ephemeral_message_id ?? held?.unseen; // undefined if the button was in a normal message
  print(`button "${data}" in ${group(chat.id)} by ${person(from.id)}, in ${unseen === undefined ? 'a normal' : 'an unseen'} message, ${instance(query.chat_instance)}, ${chat.type}${message?.chat ? '' : ' (Telegram did not name the group)'}`);
  if (!afterChange) remember(chat, from);
  // Without this answer, the button would show a clock for a while.
  await ask('answerCallbackQuery', { callback_query_id: id });
  const only = { receiver_user_id: from.id, callback_query_id: id };
  const key = afterChange ? from.id : draftKey(chat, from);
  /** Change the unseen message in which the button was pressed. */
  const change = (what, text, buttons) => tell(what, 'editEphemeralMessageText', {
    chat_id: chat.id, receiver_user_id: from.id, ephemeral_message_id: unseen, text, reply_markup: buttons ?? { inline_keyboard: [] },
  });

  /** Take the unseen message with the pressed button away, so that nothing old stays in the chat. */
  const takeAway = () => tell('take the menu away', 'deleteEphemeralMessage', { chat_id: chat.id, receiver_user_id: from.id, ephemeral_message_id: unseen });

  if (data === 'menu') return openMenu(chat, from, { parameters: { callback_query_id: id }, outside: {} });
  if (data === 'close') return takeAway();
  const menu = opened.get(from.id);
  if (data === 'payer' || data.startsWith('who:')) {
    if (menu?.unseen !== unseen) return takeAway(); // an older menu. Only the newest one counts
    if (data === 'payer') {
      // Every tap goes on to the next person.
      const at = menu.people.findIndex(({ name }) => name === menu.payer);
      menu.payer = menu.people[(at + 1) % menu.people.length].name;
    } else {
      const one = menu.people[Number(data.slice('who:'.length))];
      if (one) one.share = { 1: 2, 2: 0, 0: 1 }[one.share];
    }
    return change('change the menu', menuText(menu.number), menuFor(menu));
  }
  if (data === 'addE') {
    const question = await tell('ask in a message for everybody', 'sendMessage', {
      chat_id: chat.id, parse_mode: 'HTML',
      // "selective" opens the answer field only for the person who is mentioned in the text.
      text: `<a href="tg://user?id=${from.id}">You</a> want to add an expense. Write the amount and the reason, for example: 24 Pizza`,
      reply_markup: { force_reply: true, selective: true, input_field_placeholder: '24 Pizza' },
    });
    drafts.set(key, { waiting: true, open: question?.message_id });
    return takeAway();
  }
  if (data === 'pad') {
    drafts.set(key, { typed: '' });
    return change('show the keypad', padText(''), pad);
  }
  if (data === 'add' || data === 'addB') {
    // Both forms ask Telegram to open the answer field by itself, as if the person had chosen "Reply".
    const markup = data === 'add' ? { force_reply: true, input_field_placeholder: '24 Pizza' }
      : { inline_keyboard: [[{ text: 'Cancel', callback_data: 'close' }]], force_reply: true };
    const question = await tell(`ask for the amount, way ${data === 'add' ? 'A' : 'B'}`, 'sendMessage', {
      chat_id: chat.id, text: 'Write the amount and the reason, for example: 24 Pizza\n\nIf no answer field opens, hold this message and choose "Reply". Otherwise everybody sees what you write.',
      reply_markup: markup, ephemeral_message_parameters: only,
    }) ?? await tell('ask for the amount, without the answer field', 'sendMessage', {
      chat_id: chat.id, text: 'Answer this message with the amount and the reason, for example: 24 Pizza', ephemeral_message_parameters: only,
    });
    drafts.set(key, { waiting: true, question: question?.ephemeral_message_id });
    return takeAway();
  }

  const draft = drafts.get(key);
  if (draft?.typed !== undefined && data.startsWith('key:')) {
    const typed = press(draft.typed, data.slice('key:'.length));
    if (typed === draft.typed) return undefined; // Telegram refuses to "change" a message into what it already is
    draft.typed = typed;
    return change('show the amount', padText(typed), pad);
  }
  if (Number(draft?.typed) > 0 && data.startsWith('reason:')) {
    drafts.set(key, { amount: draft.typed, reason: data.slice('reason:'.length), people: everybody(chat) });
    return change('turn the keypad into the names', draftText(drafts.get(key)), nameButtons(drafts.get(key)));
  }
  if (!draft?.people) return undefined; // an old button from before a restart
  if (data.startsWith('share:')) {
    const one = draft.people[Number(data.slice('share:'.length))];
    if (one) one.share = { 1: 2, 2: 0, 0: 1 }[one.share];
    return change('change the names', draftText(draft), nameButtons(draft));
  }
  if (data === 'save') {
    drafts.delete(key);
    await takeAway(); // the line for everybody says enough
    const chosen = sharersOf(draft.people);
    if (draft.inlineId) {
      // Way D: the line is already there. It gets the new names.
      return tell('change the line that everybody sees', 'editMessageText', {
        inline_message_id: draft.inlineId, text: lineFor(draft, chosen), reply_markup: changeButton(draft.mark),
      });
    }
    return tell('post the line for everybody, silently', 'sendMessage', {
      chat_id: chat.id, disable_notification: true,
      text: `Test: ${from.first_name} paid ${draft.amount} for ${draft.reason}, for ${chosen}.`,
    });
  }
  return undefined;
}

/** Way D: somebody is typing behind the bot's name. Suggest the finished line. */
async function onTyping({ id, from, query, chat_type: type }) {
  const menu = opened.get(from.id);
  // Without an open menu, we don't know the group, and nobody would be there to share anything.
  const expense = menu && menu.people.some(({ share }) => share) ? readExpense(query) : null;
  const mark = Math.random().toString(36).slice(2); // only has to be different for every line; a real bot would use a safer one
  const line = expense && { ...expense, payer: menu.payer, people: menu.people.map((one) => ({ ...one })) };
  if (line) lines.set(mark, line);
  await tell(`${person(from.id)} is typing (${type ?? 'unknown chat'}), ${expense ? 'suggest the line' : 'no amount yet, or no open menu'}`, 'answerInlineQuery', {
    inline_query_id: id,
    is_personal: true, cache_time: 0, // the answer is only for this person and this moment
    results: line ? [{
      type: 'article', id: 'expense', title: `Add ${expense.amount}${expense.reason && ` · ${expense.reason}`}`,
      description: `Paid by ${line.payer}, split between ${sharersOf(line.people)}. Tap to add it`,
      input_message_content: { message_text: lineFor(line, sharersOf(line.people)) },
      reply_markup: changeButton(mark),
    }] : [],
  });
}

/** The bot's own membership has changed. Only for comparison: does the normal message tell us as much? */
function onMembership({ chat, from, old_chat_member: before, new_chat_member: after }) {
  print(`(comparison) membership of the bot in ${group(chat.id)}: ${before.status} -> ${after.status}, by ${person(from.id)}`);
}

// --- Start, and then ask for news again and again -----------------------------------------------------------------------

await tell('declare /split as an unseen command in groups', 'setMyCommands', {
  commands: [{ command: 'split', description: 'Test: open the menu', is_ephemeral: true }], scope: { type: 'all_group_chats' },
});
await tell('switch on the suggestions behind the bot\'s name', 'setMySettings', { supports_inline_queries: true, inline_query_placeholder: '33.50 Pizza at La bella Italia' });
print('The bot is listening. Press Ctrl+C to stop it.');

let offset; // the number after the last news we have seen. Telegram then forgets everything before it
for (;;) {
  // Telegram holds this question open for up to 30 seconds and answers as soon as something happens.
  const { ok, result, description: problem } = await ask('getUpdates', { offset, timeout: 30, allowed_updates: [...CONTRACT, ...COMPARE] });
  if (!ok) {
    print(`no news: ${problem}`);
    await new Promise((done) => { setTimeout(done, 3000); });
    continue;
  }
  for (const update of result) {
    offset = update.update_id + 1;
    const work = update.callback_query ? onButton(update.callback_query)
      : update.inline_query ? onTyping(update.inline_query)
        : update.my_chat_member ? onMembership(update.my_chat_member)
          : onMessage(update.message ?? update.edited_message, update.edited_message !== undefined);
    // One strange piece of news must not end the test. The error text could contain a name, so only its kind is printed.
    await Promise.resolve(work).catch((error) => print(`the test bot itself failed: ${error.name}`));
  }
}
