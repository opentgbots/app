# Run the master bot yourself

The master bot is the bot that people open in Telegram to pick their own bots. Ours is called Open-Source Bots; in the code it is
BotShelf. This page is for whoever runs it: us, or you, if you want a master bot of your own.

It consists of a Telegram bot and one program on Cloudflare. There is no server to rent and nothing that has to stay switched on: one
command on your computer puts everything online, and Cloudflare keeps it running. Cloudflare's free plan is enough to begin with.

- [Set it up for the first time](#set-it-up-for-the-first-time)
- [Switch to another Telegram bot](#switch-to-another-telegram-bot)
- [Put a new version online](#put-a-new-version-online)
- [Change its name, description and picture](#change-its-name-description-and-picture)
- [Take it offline](#take-it-offline)
- [Keep it safe](#keep-it-safe)

## Set it up for the first time

You need [Node.js](https://nodejs.org) 22.15 or newer, [Git](https://git-scm.com), and a
[Cloudflare](https://dash.cloudflare.com/sign-up) account that you use for nothing else.

### 1. Download the code

The master bot and the bots that it offers must be next to each other:

    mkdir -p ~/opentgbots
    cd ~/opentgbots
    for repo in app hello-world qr-code message-info pictures-to-pdf split-expenses; do git clone https://github.com/opentgbots/$repo.git; done
    cd app

All commands below work only inside the folder `app`.

### 2. Make the token file

    node command/otb.mjs prepare

This makes the file `~/.config/opentgbots/secrets.env`, which only you can read, and prints a link that you need in step 4. An existing
file stays as it is. The folder is hidden, so it is easier to open the file from the terminal, for example on Ubuntu:

    gnome-text-editor ~/.config/opentgbots/secrets.env

### 3. Create the Telegram bot

1. Write `/newbot` to [@BotFather](https://t.me/BotFather) and answer its two questions. The username can't be changed later. The name
   can, and the command below sets it anyway.
2. Add this line to the token file, with the token directly after the `=`:

       MASTER_BOT_TOKEN=

The line `TELEGRAM_BOT_TOKEN=` is something else: the bot for tests, or a bot that you install with the command. Leave it empty if you
have none.

### 4. Create two Cloudflare tokens

1. Open the link that `prepare` printed. The form is already filled in. Create the token and paste it after
   `CLOUDFLARE_ACCOUNT_TOKEN=`. The master bot's program is uploaded with it.
2. In the same place at Cloudflare, create a second token by hand, with only the permission "OAuth Client Write" (Cloudflare also writes
   "OAuth Clients Write"). Add it to the file in a line of its own:

       CLOUDFLARE_OAUTH_TOKEN=

   It registers your master bot for Cloudflare's "Authorize" page. You need it only for the first setup and for taking everything
   offline. In between, delete it at Cloudflare and empty the line.

### 5. If you are not us: change what names us

Do this before anybody uses your master bot.

- `botshelf/picture.jpg`: the picture, so that people can tell your copy from ours.
- `botshelf/deploy.mjs`: the name and the descriptions, at `TEXTS`, and the link to your code, at `SOURCE`. Please don't call your copy
  "Open-Source Bots" or "OpenTgBots", because people would think that it is ours.
- `botshelf/page/privacy.js`: the privacy policy says who is responsible. For your copy, that is you.
- `botshelf/server.js` and `botshelf/page/index.html`: the name also appears on the pages.
- `botshelf/page/catalog.js`: `sourceOf` says where the code of the bots is. Change it if you offer changed bots.
- `botshelf/page/it.js`: the Italian texts, also of the privacy policy. Each one stands beside its English text. If you change an English
  text, change its line there too. `npm test` tells you which ones are missing.
- The licence is the AGPL: if you change the code and let others use it, you must offer them your changed code.

### 6. Put it online

    node botshelf/deploy.mjs

This takes up to three minutes. If it stops halfway, run it again. It also sets the bot's name, its picture, its descriptions, its commands
and the button "Open". At the end, write `/start` to the bot.

If it prints a line with `TO DO`, do what it says: Telegram then wants you to press a switch in BotFather yourself.

### 7. Check it

    npm run test:botshelf

This looks at the running master bot from outside, and installs and removes two small test bots. It takes about a minute. The test needs
the token of a second bot in the line `TELEGRAM_BOT_TOKEN=`, one that you use for nothing else.

One thing is left that only you can do. In BotFather, open your bot's settings and enter the address of your privacy policy. The bot
tells you the address if you write `/privacy` to it.

People outside your Cloudflare account can't press "Authorize" yet, because Cloudflare first wants proof that you own a web domain. They
can paste a key instead, and the page explains how.

## Switch to another Telegram bot

For example, because you have created one with a better name.

1. Put the new bot's token after `MASTER_BOT_TOKEN=` in the token file.
2. Run `node botshelf/deploy.mjs`.

What happens to the old bot:

- **It isn't switched off by itself when you create the new one.** It goes on until you run the command.
- If its token is still in the token file, in another line that ends in `BOT_TOKEN=`, the command also disconnects it: it no longer answers, and its button "Open"
  disappears. If its token is nowhere in the file, it stops answering too, but its button stays and leads to a page that refuses people.
- It still exists in Telegram, and you can use it for tests. Don't delete it in BotFather too quickly: we haven't tried what then happens
  to bots that people created through it with one tap.

What happens to people's bots:

- They keep running. Each has a program and a token of its own.
- In the new master bot, people connect their Cloudflare account once more and then see their bots again. Telegram keeps the key to
  Cloudflare for each bot separately.
- The new master bot can't ask Telegram for the tokens of bots that were created through the old one.

## Put a new version online

    git pull
    node botshelf/deploy.mjs

Do the `git pull` in the folders of the bots as well: their code is packed into the master bot. People then see "Update" at the bots they
have installed. Nothing changes for them until they press it.

## Change its name, description and picture

The name and both descriptions are in `botshelf/deploy.mjs`, at `TEXTS`. Change them there and run the command again, not in BotFather:
the next run would change them back. Telegram allows only a few such changes a day.

The picture is `botshelf/picture.jpg`, made from `botshelf/picture.svg`. The beginning of the second file says how. The command sets a new picture
only once. So if you change it in BotFather, your picture stays until the file `picture.jpg` changes.

## The look of the bots that people create

Every new bot gets the robot from the shelf as its picture, and a description in English and Italian: what it does, that it was created with
the help of your master bot, and where its code is. The texts are in `botshelf/page/look.js`.

This happens only while a bot is installed or connected again, because only then is its token there. An update changes nothing about it. A
picture or a text that the owner has chosen stays.

## Languages

The Bot Shelf speaks English and Italian. It follows the language of the person's Telegram app; everybody else reads English. For another
language, copy `botshelf/page/it.js`, translate it, and add it in `botshelf/page/language.js`, `botshelf/package.mjs` and at `TEXTS` and
`COMMANDS` in `botshelf/deploy.mjs`. `npm test` finds missing texts.

## Take it offline

    node botshelf/deploy.mjs remove

This needs the token from step 4.2 again. It disconnects the bot from Telegram, and deletes its program and the registration at
Cloudflare. Bots that people installed keep running, but without a master bot they can be updated only with
[the command](INSTALL.md).

## Keep it safe

Whoever has the token of the master bot can take over every bot that people created through it with one tap. So:

- Never put the token in a chat, an e-mail or a repo. Only the token file and Cloudflare have it.
- Switch on two-step verification in the Telegram account that owns the bot, and in the Cloudflare account.
- If the token may have got out, write `/revoke` to BotFather at once, put the new token in the file and run
  `node botshelf/deploy.mjs`.
