# OpenTgBots

OpenTgBots will be a free, open-source Android app that lets people who never code install Telegram bots into their own
accounts. No server of ours is involved: the tokens stay on the phone and go only to Telegram and to the user's own host.

**In development.** The app doesn't exist yet. What works today is the installer behind it, as a command for a computer:
it installs, updates, checks and removes a bot in your own free Cloudflare account. See
[docs/INSTALL.md](docs/INSTALL.md).

## What is in here

| Folder | What it is |
| --- | --- |
| `installer/` | Installs, updates, checks and removes bots. The app will use the same code |
| `command/` | The command around it |
| `shared/contract/` | [The bot contract](shared/contract/CONTRACT.md): what a bot must look like, and a checker |
| `shared/adapter/` | Makes bots written for Telegram Serverless run on Cloudflare |
| `shared/access/` | Lets only the owner use a bot |
| `experiments/` | The first experiments, kept as they were |
| `docs/` | [How to install a bot](docs/INSTALL.md) and [what we found out](docs/FINDINGS.md) |

[Hello World](https://github.com/opentgbots/hello-world) is the reference bot and the template for new ones.

## Tests

You need Node.js 22.15 or newer, and nothing else.

    npm test                   # on this computer
    npm run test:cloudflare    # the shared code, in a Cloudflare test account
    npm run test:installer     # the installer, in a Cloudflare test account

## Licence

GPL-3.0-or-later with an exception for app stores. The three folders in `shared/` are MIT. See
[LICENSING.md](LICENSING.md).
