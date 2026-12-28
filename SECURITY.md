# Security

OpenTgBots handles tokens that control people's Telegram bots and Cloudflare accounts. So security problems matter here,
even small ones.

## Reporting a problem

Please don't open a public issue. Use GitHub's private form instead: on the
[Security page](https://github.com/opentgbots/app/security) of this repo, choose "Report a vulnerability". Only the
maintainers can read it. Never put a real token in a report.

This is a small project in people's free time, but security reports come first. Only the newest version on `main` gets
fixes.

## What we promise

- With the command, tokens go only to Telegram and Cloudflare, never to us.
- With the bot, they pass through our server while they are used, and it keeps none of them. The
  [full record](botshelf/page/stored.js) says what else passes through, and what we could do.
- Tokens never appear in what the installer prints, not even in error messages.
- A bot accepts only messages that come from Telegram, and only its owner reaches the bot's own code.
- In the Cloudflare account, the installer changes only programs and databases whose names start with `otb-`. If the account
  has no name for public addresses yet, it also chooses a random one.

If you can break one of these, we want to know.

## What we can't promise

- A dishonest bot can misuse what its owner writes to it. The checker finds mistakes, not bad intentions. Install only bots
  whose code you, or someone you trust, have read.
- The Cloudflare token can change every program in its account. Use an account that has nothing else in it.

## If a token got out

- Bot token: in BotFather, use `/revoke` to get a new one, which switches the old one off. Then install the bot again with
  the new token. The owner and the data stay.
- Cloudflare token: delete it in your Cloudflare account, under "Manage account", "Account API tokens".
