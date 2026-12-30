/**
 * The complete record of what Open-Source Bots stores, sees and can do. The page shows exactly this text, and so does the
 * privacy policy, see privacy.js.
 *
 * This is the only copy. Whoever changes what the server keeps or passes on must change this list in the same step. A test
 * compares it with the server's connections: nothing may be connected that could store something for good.
 */
export const RECORD = [
  {
    title: 'On our side, for good: nothing',
    lines: ['Open-Source Bots has no database. We keep no list of people or bots, and no log of what you do.'],
  },
  {
    title: 'On our side, for up to three minutes',
    lines: [
      'When you press "Authorize": a one-time code from Cloudflare. Only your phone can use it.',
      'When you create a bot here: a note with the bot\'s number.',
      'Both are kept only in memory, under your Telegram number, so that this page can go on by itself.',
    ],
  },
  {
    title: 'Passes through us, and isn\'t kept',
    lines: [
      'Your access to Cloudflare, with everything that this page does there. Cloudflare doesn\'t let a page do this alone.',
      'If you pasted a key from Cloudflare, that key. With "Authorize", what passes through ends after an hour. A pasted key works until you delete it at Cloudflare.',
      'Your bot\'s token, while the bot is being installed.',
      'Who you are on Telegram: your number, name, username, language and photo. Telegram sends this along. We use only the number, and the language to answer you in it.',
      'What you write to Open-Source Bots in the chat. Our server only looks whether it says "/privacy", and answers.',
    ],
  },
  {
    title: 'With others',
    lines: [
      'Telegram keeps your chat with Open-Source Bots, as it keeps every chat.',
      'Our server runs at Cloudflare too. As every host does, Cloudflare sees visits, with your internet address and the time. It may also note a code computed from your Telegram number. It shows us how many requests there were. We have switched off the logs that would show us more.',
    ],
  },
  {
    title: 'On your phone',
    lines: [
      'Your key to Cloudflare, in Telegram\'s safe storage. "Forget my Cloudflare access" deletes it there. If your Telegram has no safe storage, the key is gone when you close the page.',
      'After "Authorize", this also ends the access at Cloudflare. A key that you pasted has to be deleted at Cloudflare too.',
      'The bot that you picked, so that this page still knows it after you have connected Cloudflare. It is deleted right after that. If you '
        + 'stop halfway, it counts for an hour and is deleted when you next open this page.',
    ],
  },
  {
    title: 'In your own Cloudflare account',
    lines: ['Your bots, their data and their tokens. Open-Source Bots gets in only while you use this page.'],
  },
  {
    title: 'What we could do, and don\'t',
    lines: ['Telegram lets us, the makers of Open-Source Bots, fetch the token of every bot that was created here with one tap, at any time. '
      + 'Whoever has the token controls the bot. If you don\'t want that, choose "Set up manually" when you add a bot.'],
  },
  {
    title: 'If we run bots for you one day',
    lines: ['This doesn\'t exist yet. We would then have to keep your Telegram number, your bot\'s token, its settings and all its data. '
      + 'You would see the exact list here, and would have to agree first.'],
  },
];
