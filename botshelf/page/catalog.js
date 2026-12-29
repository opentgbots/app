/**
 * Our own catalog: which bots the page offers, in which order, with which tags and with which example.
 *
 * What a bot is called, what it does and what it stores comes from its own bot.json. Here is only what we add to it. So we can
 * change a tag or an example without a new version of the bot.
 *
 * An example must show what the bot really answers. tests/examples.test.mjs plays every example with the real bot and compares
 * each word. Whoever changes a bot's texts will see there which example has to follow.
 */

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
 *   { press: 'Make the PDF' }        presses a button below the bot's last message
 * or the bot answers, with a text and whatever else belongs to it:
 *   { bot: 'a text', qr: […], file: 'pictures.pdf', buttons: ['Make the PDF'] }
 *
 * The person in the examples is called Ann.
 * @typedef {{ you?: string, from?: string, pictures?: number, press?: string,
 *   bot?: string, qr?: string[], file?: string, buttons?: string[] }} Step
 */

/**
 * The bots, in the order in which the page shows them. Every bot has one to three tags. Only Hello World has none, because no tag
 * fits: it is there to try things out, and it leaves this list at the end of the development.
 * @type {{ id: string, tags: string[], chat: Step[] }[]}
 */
export const CATALOG = [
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
