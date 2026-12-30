/**
 * The privacy policy of Open-Source Bots. The server shows it at the address /privacy, as a plain page that works in every
 * browser. Telegram requires one from every bot: https://telegram.org/tos/bot-developers (section 4).
 *
 * The facts about what we store are not repeated here. They come from stored.js, so the policy and the record inside the
 * bot can't contradict each other. Whoever changes a fact here must also change VERSION.
 */

import { RECORD } from './stored.js';

/** The day of the last change. People see it under the title. */
export const VERSION = '30 December 2026';

/** Web addresses in the lines become links. */
export const POLICY = [
  {
    title: 'In short',
    lines: [
      'We have no database. Your bots and their data live in your own Cloudflare account.',
      'Your keys pass through our server while you use the bot, and we don\'t keep them.',
      'No advertising, no tracking, and we sell nothing.',
    ],
  },
  {
    title: 'Who we are',
    lines: [
      'Open-Source Bots belongs to OpenTgBots, a free open-source project that one person runs in their free time. "We" means that person.',
      'This is a test version. If you were invited to the test, ask the person who invited you about anything on this page.',
      'Everybody else can write at https://github.com/opentgbots/app/issues. Everyone can read what you write there, so leave out private things, and never send a key or a token.',
    ],
  },
  {
    title: 'What we receive, and from whom',
    lines: [
      'From Telegram, whenever you use our page or write to the bot: your Telegram number, your name, and, if you have them, your username, language, photo and whether you have Telegram Premium. Telegram decides what it sends. We use only two things: the number, to know that it is really you, and the language, to answer you in it.',
      'From Telegram, when you create a bot here: the new bot\'s number, name and token.',
      'From Cloudflare, after you press "Authorize": a one-time code.',
      'From your browser, when you open this policy or come back from Cloudflare: the language that it prefers. We use it only to show the page in that language.',
      'From you: a key or a token, if you paste one.',
    ],
  },
  ...RECORD,
  {
    title: 'Why we use this data',
    lines: [
      'Only to do what you ask for: show your bots, and install, check, update or remove them. In the words of the European data protection law (GDPR), this is Article 6(1)(b).',
      'And to keep strangers away from your bots and our server. That is our legitimate interest, Article 6(1)(f).',
    ],
  },
  {
    title: 'Who else is involved',
    lines: [
      'Cloudflare runs our server, in data centres all over the world, also outside the European Union. Its own rules: https://www.cloudflare.com/privacypolicy/',
      'Telegram carries the chat and shows our page. Its own rules: https://telegram.org/privacy',
      'Nobody else gets data from us, unless a law forces us to hand it over. Because we keep nothing, there would be hardly anything to hand over.',
      'Your own Cloudflare account is a matter between you and Cloudflare.',
    ],
  },
  {
    title: 'What you can do',
    lines: [
      '"Forget my Cloudflare access" ends our way into your account. If you pasted a key, delete it at Cloudflare as well. "Remove" deletes a bot\'s program with all its data. The empty bot stays in Telegram until you delete it in BotFather. You can also delete the chat with us in Telegram.',
      'You have the right to ask what we know about you, to get a copy, to have it corrected or deleted, and to object. We answer within 30 days. Usually the answer will be that we have nothing.',
      'You can also complain to the data protection authority of your country.',
    ],
  },
  {
    title: 'If this changes',
    lines: [
      'The new text appears here with a new date. Every earlier version stays visible at https://github.com/opentgbots/app/commits/main/botshelf/page',
      'If we ever want to keep more about you, we ask you first.',
    ],
  },
];
