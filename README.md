# OpenTgBots

[![Tests](https://github.com/opentgbots/app/actions/workflows/tests.yml/badge.svg)](https://github.com/opentgbots/app/actions/workflows/tests.yml)

OpenTgBots is a free, open-source way for people who never code to install Telegram bots into their own accounts, without
leaving Telegram. A bot and its data live in its owner's hosting account, and we store no tokens, messages or data.
[The full record](botshelf/page/stored.js) of what the bot keeps, passes on and could do is also shown inside the bot.

**In development.** [Open-Source Bots](botshelf), the Telegram bot that guides people through this, is a first test version. In the
code, it is called BotShelf, after its page with all your bots, the Bot Shelf. What
works today is the installer behind it, as a command for a computer. With the command, tokens go only to Telegram and to
your own hosting account. It installs, updates, checks and removes a bot in your own free Cloudflare account. See
[docs/INSTALL.md](docs/INSTALL.md).

## How it works

1. You create a bot with BotFather in Telegram, and a token in your own Cloudflare account.
2. The installer puts the bot's code, its database and the bot token into that account, and connects it to Telegram.
3. It gives you a link that works once. Whoever opens it first owns the bot, and everybody else is refused.

An update keeps the owner and the data. "Check code" compares the code that is running with the published code, byte for
byte. Removing a bot deletes its program and its data from your account.

## What is in here

| Folder | What it is |
| --- | --- |
| `installer/` | Installs, updates, checks and removes bots. The page in `botshelf/` uses the same code |
| `command/` | The command around it, for a computer |
| `botshelf/` | Open-Source Bots: the Telegram bot, the page that opens in it, and a small server |
| `shared/contract/` | [The bot contract](shared/contract/CONTRACT.md): what a bot must look like, and a checker |
| `shared/adapter/` | Makes bots written for Telegram Serverless run on Cloudflare |
| `shared/access/` | Lets only the owner use a bot, and the groups to which the owner adds it |
| `experiments/` | The first experiments, kept as they were |
| `tests/` | Tests for all of this |
| `docs/` | [How to install a bot](docs/INSTALL.md), [how to run the master bot](docs/MASTER-BOT.md) and [what we found out](docs/FINDINGS.md) |

[Hello World](https://github.com/opentgbots/hello-world) is the reference bot and the template for new ones.
[QR Code](https://github.com/opentgbots/qr-code) turns a link into a QR code, and is the first bot that sends files.
[Message Info](https://github.com/opentgbots/message-info) shows what Telegram tells a bot about the writer of a message.
[Pictures to PDF](https://github.com/opentgbots/pictures-to-pdf) turns pictures into one PDF, and is the first bot that receives files.
[Split Expenses](https://github.com/opentgbots/split-expenses) splits shared expenses in a group chat, and is the first bot for groups.

## Run the master bot yourself

The master bot is the one that people open in Telegram to get their own bots. You can run your own copy, in a free Cloudflare account.
[The guide](docs/MASTER-BOT.md) explains every step. In short:

1. Create a bot with [@BotFather](https://t.me/BotFather).
2. Make the token file with `node command/otb.mjs prepare`, and put the bot's token in it, in the line `MASTER_BOT_TOKEN=`.
3. Add the two Cloudflare tokens that the guide names.
4. Run `node botshelf/deploy.mjs`. Run it again whenever the code or the token changes.

## Tests

You need Node.js 22.15 or newer, and nothing else.

    npm test                   # on this computer
    npm run test:cloudflare    # the shared code, in a Cloudflare test account
    npm run test:installer     # the installer, in a Cloudflare test account
    npm run test:bots          # the bots themselves, there too. Their repos must be next to this one

The first command also compares the example chats of the page with the real bots, if their repos are next to this one. GitHub runs it after
every change.

## Taking part

Questions and ideas are welcome as [issues](https://github.com/opentgbots/app/issues). Before you change something, read
[CONTRIBUTING.md](CONTRIBUTING.md). If you find a security problem, please follow [SECURITY.md](SECURITY.md) instead of
opening an issue.

OpenTgBots is an independent project. It isn't connected to Telegram or Cloudflare.

## Licence

AGPL-3.0-or-later. The three folders in `shared/` are MIT. See
[LICENSING.md](LICENSING.md).
