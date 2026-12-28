# Install a bot from your computer

Open-Source Bots, which does this inside Telegram, isn't ready yet. Until then, one command installs a bot into your own Cloudflare account. These steps
use Hello World.

You need:

- [Node.js](https://nodejs.org) 22.15 or newer. `node --version` shows which one you have.
- [Git](https://git-scm.com), to download the code.
- Telegram on your phone or computer.
- A free [Cloudflare](https://dash.cloudflare.com/sign-up) account that you use for nothing else. The token you will create
  can change every program in it. If you sign up with an e-mail address, open the link that Cloudflare sends you first.

## Before you start: download the code and open the right folder

Open a terminal. These commands put the installer and the bot next to each other, in the folder `opentgbots` in your home
folder. You need them only once:

    git clone https://github.com/opentgbots/app.git ~/opentgbots/app
    git clone https://github.com/opentgbots/hello-world.git ~/opentgbots/hello-world

All other commands on this page work only inside the folder `app`. So go there first:

    cd ~/opentgbots/app

Do this again whenever you open a new terminal. "Cannot find module" means that you are in another folder.

## 1. Make the token file

    node command/otb.mjs prepare

This makes an empty file that only you can read, and prints its place and a link. An existing file stays as it is.

If you already have a token file for another account, make a second one. Then add `--tokens` and its name to **every**
command on this page, because the file decides which account and which bot are used. If you forget it, the command stops
and asks you to choose:

    node command/otb.mjs prepare --tokens ~/.config/opentgbots/second.env

The file is in the folder `.config/opentgbots` in your home folder. Folders that start with a dot are hidden, so a file
manager doesn't show them at first (on Linux, Ctrl+H does). It is easier to open the file from the terminal, with any text
editor. For example, on Ubuntu:

    gnome-text-editor ~/.config/opentgbots/second.env

Without `--tokens`, the file is called `secrets.env`. Leave it open: the next two steps each add one token to it.

## 2. Create the Cloudflare token

1. In your browser, sign in to the Cloudflare account in which the bot should live. If you have several accounts, use a
   private window, so that you don't end up in the wrong one.
2. Open the link that `prepare` printed. The form is already filled in, with two permissions: Workers Scripts and D1.
3. Go on to "Review token", create the token and copy it. Cloudflare shows it only once.
4. Paste it into the token file, directly after `CLOUDFLARE_ACCOUNT_TOKEN=`.

## 3. Create the Telegram bot

1. In Telegram, write `/newbot` to [@BotFather](https://t.me/BotFather) and answer its two questions.
2. Copy the token it gives you, and paste it into the token file after `TELEGRAM_BOT_TOKEN=`.
3. Save the file.

Never put a token in a chat, an e-mail or a repo.

## 4. Install

    node command/otb.mjs install ../hello-world

This takes about ten seconds, or up to three minutes for the first bot of an account. If it stops halfway, run it again.

At the end it prints a link. **Open it yourself**, within one hour, and press Start: this makes you the owner. The bot
greets you by name and answers your messages. Everybody else gets "This is not your bot."

If the link has expired, this makes a new one:

    node command/otb.mjs link hello-world

You can now empty the line `TELEGRAM_BOT_TOKEN=`. The bot keeps its own copy at Cloudflare, stored encrypted.

## 5. Later

| What you want | Command |
| --- | --- |
| See which bots are installed | `node command/otb.mjs list` |
| Compare the installed code with the code in the folder | `node command/otb.mjs check ../hello-world` |
| Install a newer version of the bot | `node command/otb.mjs update ../hello-world` |
| Remove the bot and everything it remembers | `node command/otb.mjs remove hello-world` |

After a removal, the empty bot stays in BotFather until you delete it there with `/deletebot`. The Cloudflare token stays
valid until you delete it in your Cloudflare account, under "Manage account", "Account API tokens".
