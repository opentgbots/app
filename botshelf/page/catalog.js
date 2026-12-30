/**
 * Our own catalog: which bots the page offers, in which order, with which tags and with which example.
 *
 * What a bot is called, what it does and what it stores comes from its own bot.json. Here is only what we add to it. So we can
 * change a tag or an example without a new version of the bot.
 *
 * An example must show what the bot really answers. tests/examples.test.mjs plays every example with the real bot and compares
 * each word. Whoever changes a bot's texts will see there which example has to follow.
 */

/** Where the code of a bot is. Each bot has a repo of its own, which is called like the bot. */
export const sourceOf = (id) => `https://github.com/opentgbots/${id}`;

/**
 * All tags that exist, in the order in which the page shows them. The list is fixed, so that there are never two tags for the same
 * thing. The page shows a tag only if at least one bot has it.
 */
export const TAGS = ['Files', 'Tools', 'Lists', 'Finance', 'Groups', 'Fun'];

/**
 * The QR code for https://wikipedia.org, exactly as the bot draws it: "#" is a dark field. The page draws it from these lines, so
 * it needs no picture file, and the code in the example really works.
 */
const QR_CODE = [
  '#######..#...#....#######',
  '#.....#..#.#.####.#.....#',
  '#.###.#.##..#..#..#.###.#',
  '#.###.#.#.##.###..#.###.#',
  '#.###.#.######..#.#.###.#',
  '#.....#.#.#######.#.....#',
  '#######.#.#.#.#.#.#######',
  '........#.#.#.##.........',
  '#.#####..#.#.##...#####..',
  '###.##..#####.#.#..#...#.',
  '..#.#.##..#.##.#...###.##',
  '..##.#.##...#..#####....#',
  '#..#####....####.####.###',
  '##.#......#.....#..#.#.#.',
  '#.#...####.######..###.##',
  '#.#.##...#.#..####.##...#',
  '#..#######.#...######.#..',
  '........###.##.##...##...',
  '#######......##.#.#.#.###',
  '#.....#.#.#.##..#...##.##',
  '#.###.#.#...#.#######.###',
  '#.###.#.#.#....#.##.#####',
  '#.###.#.#.###..#.....##.#',
  '#.....#..###..#.#..###..#',
  '#######.#..#.....########',
];

/**
 * One step of an example. Either the person does something:
 *   { you: 'a text', from: 'Bob' }   writes a message. With `from`, it is a forwarded message, first written by this person
 *   { pictures: 3 }                  sends so many pictures as one album
 *   { press: 'Make the PDF' }        presses a button below a message of the bot
 *   { typed: '24 Pizza', you: 'a text', buttons: ['Change'] }   writes "24 Pizza" behind the bot's name and taps the suggestion. The text
 *                                    and the button below it, which then appear as the person's message, come from the bot
 * or the bot answers, with a text and whatever else belongs to it:
 *   { bot: 'a text', qr: […], file: 'pictures.pdf', buttons: ['Make the PDF'], alone: true }   `alone`: nobody else in the group sees it
 *
 * Buttons that stand beside each other are a list inside the list: ['Large button', ['Left', 'Right']].
 *
 * The person in the examples is called Ann. A bot for groups is played in a group with Ann, Ben and Carla, in which it is set up already.
 * @typedef {{ you?: string, from?: string, pictures?: number, press?: string, typed?: string,
 *   bot?: string, qr?: string[], file?: string, buttons?: (string | string[])[], alone?: boolean }} Step
 */

/**
 * The bots, in the order in which the page shows them. Every bot has one to three tags. Only Hello World has none, because no tag
 * fits: it is there to try things out, and it leaves this list at the end of the development.
 *
 * `beta` is for a bot that is still being tested. It says what that means, and the bot gets the label "Beta". Take it away when the bot reaches
 * version 1.0.0.
 *
 * `onlyEnglish` is for a bot that has no other language yet. People with another language then read that before they create it.
 * @type {{ id: string, tags: string[], beta?: string, onlyEnglish?: boolean, chat: Step[] }[]}
 */
export const CATALOG = [
  {
    id: 'split-expenses',
    tags: ['Finance', 'Groups'],
    beta: 'We are still testing this bot, so it may make mistakes. Try it with something small first, such as one evening with friends, and not '
      + 'with a whole holiday.',
    onlyEnglish: true,
    chat: [
      { press: 'Add an expense' },
      {
        bot: 'New expense\n\nWho shares it? Tap a name for a double share, and once more to leave somebody out. Then write the amount.',
        buttons: [['✓ Ann', '✓ Ben'], '✓ Carla', 'Paid by: Ann', '✍️ Write the amount', ['Who owes whom', 'Close']],
        alone: true,
      },
      { typed: '33.50 Pizza', you: '🧾 33.50 EUR · Pizza\nPaid by Ann\nSplit between Ann, Ben, Carla', buttons: ['Change'] },
      { press: 'Who owes whom' },
      {
        bot: 'Who owes whom:\n\nBen → Ann: 11.17 EUR\nCarla → Ann: 11.16 EUR\n\nPay each other as you like. I never move money. When you have paid, or '
          + 'got your money, tell me here.',
        buttons: ['Ben paid me 11.17 EUR', 'Carla paid me 11.16 EUR', 'Close'],
        alone: true,
      },
    ],
  },
  {
    id: 'qr-code',
    tags: ['Tools'],
    chat: [
      { you: 'wikipedia.org' },
      { bot: 'This code opens:\nhttps://wikipedia.org', qr: QR_CODE },
    ],
  },
  {
    id: 'message-info',
    tags: ['Tools'],
    chat: [
      { you: 'See you at six!', from: 'Bob Example' },
      { bot: 'This is what Telegram tells me about the writer of this message:\n\nNumber (ID): 9000000000002\nName: Bob Example\n'
        + 'Username: @bob_example\nWritten: 28 December 2026 at 18:05' },
    ],
  },
  {
    id: 'pictures-to-pdf',
    tags: ['Files'],
    chat: [
      { pictures: 3 },
      { bot: 'I have 3 of 20 pictures. Send me more, or press the button.', buttons: ['Make the PDF', 'Start again'] },
      { press: 'Make the PDF' },
      { bot: 'Here is your PDF with 3 pages.', file: 'pictures.pdf' },
    ],
  },
  {
    id: 'hello-world',
    tags: [],
    chat: [
      { you: 'Good morning!' },
      { bot: 'Hello, Ann! This is your first message.' },
      { you: 'How are you?' },
      { bot: 'Hello again, Ann! This is message number 2.' },
    ],
  },
];

/**
 * An example in another language. The bot answers there in its own words, so a test plays the translated examples too.
 *
 * @param {Step[]} chat
 * @param {(text: string) => string} t translates a text, see language.js. What has no translation stays as it is, such as a bot's English buttons
 * @returns {Step[]}
 */
export const chatIn = (chat, t) => chat.map((step) => {
  const translated = { ...step };
  for (const field of ['you', 'press', 'typed', 'bot']) if (step[field] !== undefined) translated[field] = t(step[field]);
  if (step.buttons) translated.buttons = step.buttons.map((row) => (Array.isArray(row) ? row.map((text) => t(text)) : t(row)));
  return translated;
});
