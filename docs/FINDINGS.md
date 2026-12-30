# Findings

What we saw when we tried things on the real Cloudflare and Telegram. It explains why the code is the way it is.
It contains no tokens, account numbers, bot names or public addresses.

## Can it work at all? Experiments 1 to 4 (26 December 2026)

Tested with a new Cloudflare account on the free plan, on which nobody had opened the Workers pages, and with a
new Telegram test bot. The scripts ran on Linux with Node 22 and no extra packages.

| # | Question | Answer |
| --- | --- | --- |
| 1 | Can our code install, update and remove a bot made of several files, with its database and secret? | **Yes** |
| 2 | Can a brand-new account get its public address without the dashboard? | **Yes**, with one call |
| 3 | Can a link pre-fill the smallest set of permissions, and does it work on a phone? | **Yes**, with one hiccup on the phone |
| 4 | Can the installed code be read back and compared? | **Yes**, byte for byte |

### Experiment 1: install, update, remove

`exp1b-bot.mjs` used the real test bot, and a person wrote to it. `exp1c-rules.mjs` played Telegram itself, with an
invented bot token and made-up people.

| What | Result |
| --- | --- |
| Install, from nothing to "Telegram confirms the connection" | 8 seconds |
| A stranger writes to the bot | "This is not your bot." |
| The owner opens the one-time link, then writes twice | Becomes the owner; the bot counts 1, then 2 |
| Update to a version with one more file | Live after 0.4 seconds. The bot token was not needed, the owner was kept and the bot counted on to 3 |
| The install starts again from the beginning | Finds the same program and database |
| Ten people open the same owner link at the same moment | Exactly one gets the bot |
| Wrong code, expired link, replaced link, link opened in a group | All refused |
| A request without Telegram's secret | Refused |
| Removal of the real bot | The cleanup program disconnected it from Telegram after 2 seconds, without the token on our computer. No program or database was left |
| Removal when the bot token no longer works | The cleanup program reports "Unauthorized"; the rest is deleted anyway |

What we learned:

- **The name `sdk` doesn't work as it is.** Cloudflare accepts a module called `sdk`, but looks for it next to
  the file that imports it. `import … from 'sdk'` inside `tgcloud/handlers/` therefore fails with error 10021
  ("Module not found"). The same goes for `sdk/db`. Two ways around it work:
  - **Rewriting** the import lines, as we had first intended. The first test bot used this.
  - **Forwarding modules**: a one-line module called `sdk` in each folder that needs it, which passes
    everything on from the real one. The bot's own files stay untouched. Tested in `exp1a-module-names.mjs`
    only.
- **Old versions are public by default.** When a program has a public address, Cloudflare also gives every
  uploaded version an address of its own, connected to the real database. `previews_enabled: false` switches
  this off; we checked that the old version was then not reachable.
- **Request logs** can be switched off with `observability: { enabled: false }`. The installer does this, because
  requests contain people's messages.
- **The first address of an account is slow.** The very first program answered after about 70 seconds. All later
  ones answered within a few seconds. The installer has to wait for the address before it tells Telegram.
- **One upload does it all.** Creating a version with `?deploy=true` uploads the code, connects the database and
  the secrets, and sends all traffic to the new version. For an update, `inherit` connections take over the
  secrets and the database.
- **Numbers come back as decimals.** Cloudflare's database receives every JavaScript number as a decimal, so a
  counter in a text column is stored as `2.0`. The adapter must handle this, especially for large numbers.

### Experiment 2: the public address

- An untouched account has no public name. Asking for it gives status 404 with error 10007.
- `PUT /accounts/{account}/workers/subdomain` with a random name created it in 2 seconds.
- The name belongs to the account, not to a bot, so it stays after a bot is removed.
- Not tested: what happens when the name is already taken by someone else.

### Experiment 3: the token link

- Both kinds of link opened the form with the name and the permissions filled in, on a laptop and on a phone. The
  two permissions are `workers_scripts` and `d1`, both `edit`.
- They are enough for everything in experiments 1, 2 and 4. Listing the account's members or its other tokens was
  refused, as it should be.
- **Our code can find the account number by itself** with either kind of token, so nobody has to look it up.
- On the phone, the link for the user token opened Cloudflare's home page twice and the form on the third try. It
  always worked on the laptop. The link for the account token had been opened just before; whether that was the
  cause is unknown.
- There is one more step before the token appears: "Review token" on the account token form, "Continue to summary"
  on the user token form.
- **We recommend the account token.** Its link gave no trouble on the phone, and it belongs to a single account,
  while our user token link asks for all accounts of that person. The installs used this kind.
- Not tested here: creating and copying a token on the phone. The person saw the form there, but created both tokens on
  the laptop. The friend test below did it on a phone.

### Experiment 4: reading the code back

- `GET …/versions/{version}?include=modules` returns every module. They were identical to our files, for both
  versions of the test bot.
- The comparison noticed a single changed letter, an extra file and the wrong version.
- The version uploaded last isn't always the running one, so the check first asks which version gets the traffic.
- The answer names the secrets, but doesn't contain their values.

### Signing up at Cloudflare

- Signing up with a GitHub account worked straight away: no card and no e-mail check.
- Setting a password later needed a confirmation by e-mail.
- Signing up with an e-mail address opened the main page straight away. A banner asked to confirm the address with a link
  sent by e-mail, before all functions could be used. The person did that before installing a bot, so we don't know
  whether an install works without it.

## Repeating the experiments

You need a test bot and a Cloudflare account that is used for nothing else. Experiment 2 only means something on
an account whose Workers pages were never opened.

1. `node experiments/exp3-token-link.mjs` prints the two links. Create the tokens.
2. Put the tokens in `~/.config/opentgbots/secrets.env`, readable only by you:
   `CLOUDFLARE_ACCOUNT_TOKEN`, `CLOUDFLARE_USER_TOKEN` and `TELEGRAM_BOT_TOKEN`.
3. `node experiments/exp3-check-tokens.mjs`
4. `node experiments/exp2-public-address.mjs`, before anything else that touches Workers.
5. `node experiments/exp1a-module-names.mjs` and `node experiments/exp1c-rules.mjs`
6. `node experiments/exp1b-bot.mjs install`, then open the owner link it prints and write to the bot.
7. `node experiments/exp4-check-code.mjs v1`
8. `node experiments/exp1b-bot.mjs update`, then `node experiments/exp4-check-code.mjs v2`, and write to the bot.
9. `node experiments/exp1b-bot.mjs remove`
10. `node experiments/exp11-files.mjs`, or with parts of job names, for example `QR merge`. It needs only the Cloudflare token.
11. `node experiments/exp12-groups.mjs` runs a test bot for groups on your computer until you press Ctrl+C. Its token is in the line
    `TELEGRAM_GROUP_BOT_TOKEN`. With `all` behind the command, its menu also shows the ways of writing an amount that we didn't choose.

## The shared code on Cloudflare (26 December 2026)

`npm run test:cloudflare` installs a small bot with an invented bot token in the test account, plays Telegram, and
removes everything again. The adapter, the access check and the owner link behaved as in the local tests.

- **Forwarding files work with the whole adapter.** One extra file next to the handlers was enough, and the bot's own
  file was uploaded unchanged.
- **A bot's direct way to the internet can be closed.** The adapter replaces the global `fetch` before the bot's code is
  loaded. Calls to Telegram and to the database go on working. This stops mistakes, not a dishonest bot.
- **Numbers stay exact.** Amounts travel to the database as text and are turned into whole numbers there. Counting works
  beyond 2^53, and people with the largest possible Telegram numbers can own a bot.
- **Nothing is lost when messages arrive together.** Twenty messages at once were counted as twenty, and of ten people
  opening one owner link at once, exactly one got the bot.
- **A bot that computes for too long is stopped, and Telegram would then repeat the message.** Cloudflare answered with
  status 503. With the number of each message written down first, the repeated message didn't reach the bot, and of three
  copies arriving at once, exactly one was handled.

## The installer (26 December 2026)

`npm run test:installer` runs the installer against the test Cloudflare account and plays Telegram itself. After that,
the command installed, checked, updated and removed Hello World with the real test bot.

- **Every interruption can be repaired by starting again.** The local tests break the connection at every single request
  of an install, an update and a removal, once before and once after the request did its work. On the real Cloudflare we
  broke it at four places of an install and one of a removal.
- **An update can't change which kinds of messages Telegram sends.** Only the bot token can do that, and it is gone after
  the install. So the installer asks for every kind in the contract from the beginning, and the shared code ignores what
  a bot doesn't handle. A later contract with more kinds will need another way for bots that are already installed.
- **A new owner link needs the bot's username**, which nobody can look up without the bot token. The installer saves it on
  Cloudflare as an ordinary setting, together with the bot's Telegram number.
- **Telegram may still know our old address.** If a removal can't reach Telegram, for example because the token was revoked,
  the address stays there. A new install first refused such a bot, because it seemed to work for another program. It now
  recognises its own address. Only the test on the real Cloudflare showed this.
- **Code that can't start never replaces a working bot.** Cloudflare refuses the upload with error 10021, and the old version
  goes on answering.
- **Notes on a version work.** We save the bot's version and a fingerprint of the shared code in Cloudflare's field
  `workers/tag`, so "Check code" can tell a change by somebody from a bot installed with an older OpenTgBots.
- **Removal with the real bot:** the cleanup program disconnected it, and Telegram confirmed that no address was left. Update,
  check and removal ran with a token file that didn't contain the bot token.
- Not tested yet: what Cloudflare answers when a public name is already taken.

### The first person to follow the steps

- The very first command failed: it ran in the wrong folder, and the lone `--` that npm needs before `prepare` was typed as
  `--prepare`. The steps now begin with the folder, and use `node command/otb.mjs`, which needs no such `--`.
- The next question was where the token file is: its folder is hidden. The steps and `prepare` now say how to open it.
- With two token files on the computer, `install` was run without `--tokens`. It silently used the first file and put the
  first bot in the first account. The command now stops and asks if there are several files, and always says which one it uses.
- After that, the install worked on a second, new Cloudflare account that was signed up with an e-mail address. The person
  opened the owner link of both bots. Each bot greeted its owner and counted the messages.
- A friend wrote to the bot and opened the used owner link. Both times the bot answered that it wasn't theirs.

## The friend test: experiment 6 (26 December 2026)

A person who never codes got both codes on their own phone, with only the printed page in
[friend-test](friend-test/friend-test.pdf). **It worked**, and took 15 to 20 minutes.

- The QR codes opened the right pages.
- Both codes were right: the first began with `cfat_`, the second had a colon. So creating and copying a token works on a
  phone too.
- The person who watched thinks that the friend would have finished alone.
- **What the friend didn't like was the procedure itself:** signing up with one more company, then having to ask it for a
  token, and still not having a bot. They had been told that three steps would give them one, but the page only prepares
  for it.

What we changed, and what the app should do:

- The page now says before the sign-up why Cloudflare is needed, how long it takes, that it is needed only once, and that
  the bot comes afterwards. This new text has not been tested with anyone.
- In the app, the bot has to follow directly after the last code. A preparation without a result disappoints.

This was one person. Not written down: the kind of phone, the time for each part, and what Cloudflare asked between the
sign-up and the form.

### Could the token step disappear?

Yes, as experiment 8 below shows. The sign-up at Cloudflare would stay.

## The consent page instead of a copied token: experiment 8 (26 December 2026)

Since June 2026, other people's apps can ask for access with
[a consent page](https://developers.cloudflare.com/fundamentals/oauth/authorizing-an-application/): the person chooses an
account and presses "Authorize", and copies nothing. We tried it in the test account with a private test app and a browser on
a laptop. **It can do everything that the copied token can.**

| Question | Answer |
| --- | --- |
| Are both permissions on Cloudflare's list for apps? | **Yes**: `workers-scripts.write` and `d1.write` |
| Does it work without a password in the app, and without a server of ours? | **Yes** |
| Does Cloudflare accept return addresses that open an Android app, such as `opentgbots://callback`? | **Yes**, when registering the app. Not yet tried on a phone |
| Can the app find the account by itself? | **Yes**. It saw exactly one account |
| Is the access small? | **Yes**. Reading the account's members and tokens was refused |
| Can the installer work with it? | **Yes**: install, check code, update and remove, with the code of Hello World |
| How long does the access last? | One hour. The app can then renew it without the person |
| Can the app give it back ("Forget")? | **Yes**. The access stopped at once |

What we learned:

- **Every renewal brings a new refresh token.** The app must save the new one each time, before it does anything else. We
  don't know how long an unused one stays valid, so the app must be able to send the person to the consent page again.
- **"Forget" becomes honest.** Forgetting a copied token leaves it valid at Cloudflare. This access really ends.
- **Somebody without an account can probably sign up on the way.** The link first shows the sign-in page, which also offers
  Google, Apple and GitHub. Its "Sign up" link carries our request along. We only looked at this page and didn't finish a
  sign-up. With a Google account, a new person might need neither a new password nor a token.
- **The page is short, but not written for people who never code.** The account was already chosen, and one press was enough.
  The three permissions are called "Workers Scripts Write", "D1 Write" and "Background Access". The app has to explain these
  words before it opens the page.
- **It showed a warning:** an orange shield with "This application has not verified ownership of any domain". According to the
  documentation, a proven web domain replaces it with a blue shield. So the domain matters for trust as well.
- The page says where to end the access later: My Profile, Access Management, Connected Applications.
- The addresses for this are not in the pages of the documentation that we read. They are in Cloudflare's own
  [public description](https://dash.cloudflare.com/.well-known/openid-configuration).

Still open:

- Until an app is public, only members of our own account can use it. To make it public, we must prove that we own a web
  domain, and it can't be made private again.
- The whole way on a phone: from the app to the page, through a sign-up, and back into the app.

To repeat it: `node experiments/exp8a-permissions.mjs`, then `node experiments/exp8b-consent.mjs` with `register`,
`authorize` and `remove`. The second needs one more token, which is explained at its top.

## From a phone app to a Telegram bot (28 December 2026)

After the friend test, we decided to build BotShelf (a working title), a Telegram bot with a page that opens inside
Telegram, instead of an Android app. These are the facts behind the new design. They come from the documentation and from
a few calls. **Nobody has gone through it inside Telegram yet**; that is the next step of session 5.

- **One bot can now create another for a person.** [Managed bots](https://core.telegram.org/bots/features#managed-bots)
  exist since April 2026. The person confirms a name in a window, and nobody has to visit BotFather or copy a token.
- **The price is trust.** The bot that created another one can fetch its token at any time. The documentation describes no
  way for the owner to end that. So whoever holds BotShelf's own token could take over all these bots.
- **A web page can't call Cloudflare.** Cloudflare answers the browser's question for permission with status 400. So a small
  server of ours has to pass the calls on, and people's access travels through it.
- **A web page can call Telegram, but only with forms.** Before a request with JSON, a browser asks for permission first, and
  Telegram answers that with status 501. For a form the browser doesn't ask, and Telegram's answer may be read.
- **Cloudflare's sign-in may be called from a page** whose address was given in `allowed_cors_origins` when registering the
  app. An invented code was refused with an answer that names our page's address as allowed to read it.
- **There is no "type this code on the other device" way for us.** Cloudflare's public description mentions it, but the
  documentation says that it is only for Cloudflare's own apps.
- **The code from Cloudflare doesn't fit into a link to a bot.** Telegram documents 64 characters for `start`, and the code is
  probably longer. So BotShelf sends the code into the chat, behind a button that opens the page.
- **Telegram's safe place for secrets** (`SecureStorage`) uses the phone's own protection. The page falls back to the memory
  of its window where that is missing.
- `@BotShelfBot` and `@BotShelf` belong to somebody else.
- **A new address on Cloudflare is unreliable for about 30 seconds.** We asked two brand-new addresses ten times at once, over
  and over. The first good answer came after 2.6 seconds, but the last bad one after 26 and 30 seconds. In between, up to two
  thirds of the answers were "There is nothing here yet". On 26 December our tests hadn't noticed this. The installer now
  waits for five good answers in a row before it tells Telegram, so an install takes a few seconds longer. Telegram repeats
  a message that wasn't accepted, so a late bad answer should only delay it.

What we checked ourselves: the tests, the whole way through the page in a normal browser with a stand-in for Telegram and
Cloudflare (`node tests/live/stage.mjs`), and again the installer on the real Cloudflare.

### BotShelf on the real Cloudflare (28 December 2026)

`node botshelf/deploy.mjs` installed it at the first try, in 71 seconds, and `node tests/live/botshelf.mjs` checks it from the
outside. It refuses strangers, passes calls on to Cloudflare and to nobody else, and serves the page completely.

- **A program can switch on "Bot Management Mode" itself**, with `setMySettings`. Nobody has to visit BotFather for it.
- **One bot can't do two jobs.** We reused the old test bot, which still ran Hello World. That installation had to go first:
  a bot delivers its messages to one address only, and BotShelf would have found Hello World "already installed".

### The first time on an iPhone (28 December 2026)

The owner of the project pressed "Authorize", got a bot, installed Hello World and removed a bot, all inside Telegram. A friend
tried as well, and couldn't get in.

- **A friend is locked out until we have a web domain.** After signing in, Cloudflare told the friend: "This is a private
  application and can only be authorized by members of the developer's account". That is the rule we knew from experiment 8,
  now seen in practice. Cloudflare offers a "Retry" button there that can't help.
- **People come back to the page, not to the chat.** After "Authorize", Telegram shows our page, which was still open and still
  asked for the access. The button in the chat was hidden behind it. The page now goes on by itself: the server keeps the code
  in memory for up to three minutes, and the page fetches it. The same happens after creating a bot.
- **That needs no database.** Cloudflare's Durable Objects can hold something in memory only. In a test, a text was still there
  after 40 seconds, because a running clock keeps the object awake. Uploads must name the class in `exports` every time; an
  upload without it was refused with error 100402.
- **A page without a sign of life looks broken.** Opening it takes a few seconds, in which it showed nothing. On the iPhone, the
  menu appeared only after a touch. We couldn't repeat that on a computer. The page now shows from the first moment that it is
  busy, and new parts fade in, which should also make the phone draw them. **To be confirmed on the iPhone.**
- **One account can hold several bots, also of the same kind.** Each copy gets a name with the number of its Telegram bot.
  Cloudflare's free plan allows 10 databases, so about 10 bots.
- **Right after an update, some data centres still answer with the old version.** Our own check stumbled over this. The setup
  script now waits until everybody names the new version.

### The second time on the iPhone (28 December 2026)

- The signs of progress helped. Afterwards, the account showed that a bot had been installed and updated twice from the phone.
- **A removal had stopped halfway.** The cleanup program was in place, but the bot's program and data were still there. The same
  removal through the real server takes 8 seconds, so the page was probably closed too early. It now asks before it closes
  during an update or a removal, and the shelf says "Half removed" and how to finish it.
- **"Forget" needed a question first.** Without the access, the page can't show any bots, which looks as if they were gone.
- The bot is now called Open-Source Bots, and its page Bot Shelf. The code and this file still say BotShelf.

`npm run test:botshelf` now also installs, updates and removes a bot through the real server.

What BotShelf can still do after the owner has revoked the new bot's token: see "Tried on the iPhone, and a revoked token" below.

### Letting friends in without a web domain (28 December 2026)

Until our registration at Cloudflare is public, "Authorize" works only for members of our own account. So the page has a second
way: the person creates a token at Cloudflare with our prefilled link, which worked in the friend test, and pastes it. The page
calls it a "key".

- The page tries the key out before keeping it: does it open one account, and may it work with programs and databases there?
- **Forgetting such a key doesn't end it.** It works until its owner deletes it at Cloudflare. After "Authorize", in contrast, an
  access lasts an hour, and "Forget" ends it at Cloudflare too. The page and the record of what we store say so.
- Cloudflare's documentation names no way to fill in an end date through the link. People can choose one in the form.
- In the live check, a real key is accepted and an invented one refused, and a bot is installed, updated and removed with it.
- Not tried yet: this way on a phone, and in a brand-new account of somebody else.

**A healthy new bot can look dead.** The live check failed once because of this. In the first 35 seconds after an install, 10 of
21 single questions to three new bots got no good answer, although the installer had already seen five good ones in a row. The
shelf would have said "Not answering". It now asks up to 30 times, and one good answer is enough. The comparison with the
published code was right every time, because it doesn't use the bot's address.

**The privacy policy** is a plain page at the address `/privacy`, made from the same record as "What we store". Telegram asks for
a policy that is easy to reach and says what is stored, how and why. If a bot has none, Telegram's standard text applies, and
that one doesn't mention tokens passing through a server. The address has to be entered in BotFather by hand: we found no call for
it in the Bot API. While writing it, we noticed that the record had left out the name, language and photo that Telegram sends
along.

Updating BotShelf no longer needs the token with the permission "OAuth Client Write".

### Creating too many bots, and deleting them (28 December 2026)

The owner had created many bots while testing. Then Telegram's "Create" button did nothing on the phone. Only Telegram on the
laptop showed an error message: "Too many tries. Please try again later."

- **Telegram limits how quickly a person can create bots.** The message on the laptop says so. We found neither the number nor
  the waiting time in the documentation.
- **It also limits how many bots a person can own**: 20, or 40 with Telegram Premium. This is in its
  [settings for apps](https://core.telegram.org/api/config) and in the description of
  [managed bots](https://core.telegram.org/api/bots/managed-bots). We haven't seen this one in practice.
- **Our page can't find out why no bot was created.** Telegram reports the same thing for a refusal and for a window that the
  person closed, and doesn't document any reasons. So the page now names both reasons itself whenever no bot was created,
  and opens BotFather at the right place.
- **Waiting can be cancelled.** If Telegram's window never reported back, all buttons stayed blocked for up to five minutes.
- **We can't delete a bot in Telegram, only its owner can.** The Bot API has no call for it, not even for a bot that was
  created through us. A removal therefore always leaves an empty bot, and empty bots count towards the limit. The page did say
  so, but in one line above the shelf, and it was overlooked. After a removal, there is now a page of its own with the
  bot's name and a button that opens `https://t.me/BotFather?start=deletebot`, a link that Telegram documents.

Tried in a normal browser with a stand-in for Telegram: a refused window, a window that never reports back, and a removal.
**Confirmed by the owner on 29 December 2026:** the link starts the deletion in BotFather. The person only picks the bot and confirms.

### Two errors that friends saw (28 December 2026)

- **"Unexpected end of JSON input", on an Android phone, and nothing to press.** Our own mistake. Telegram documents `null` for
  "nothing is saved" in its safe storage, and the page understood only that. With an empty text instead, it stops with exactly
  this message, before a new person can connect anything. We conclude that this phone's Telegram answers with an empty text; we
  haven't looked at the phone itself. The iPhone had no such trouble, and our tests knew only `null`. Now an empty text, and even
  something unreadable, counts as "nothing is saved".
- **A page that can't start now offers "Try again".** Before, it went on showing "Looking for your bots…" for ever.
- **"Cloudflare refused POST /d1/database with status 500: internal error (7500)", during an install.** Cloudflare had a problem of
  its own while making the database. The installer now waits and asks again, twice, when Cloudflare answers with status 500 or
  higher. Before making something a second time, it looks whether it is there already. If the problem stays, the person reads
  that it isn't their fault. The tests let Cloudflare stumble at every single request of an install, before and after the
  request did its work: the install succeeds each time, with one program and one database.

**To be confirmed on the friend's Android phone:** that the page now opens.

### After these fixes (28 December 2026)

- **The way with a pasted key works.** "Connect my Cloudflare account" went smoothly for the owner.
- **A friend had no trouble at all.** Not written down: the kind of phone and the time it took. More friends follow once there are
  more bots to pick from.
- **Telegram's "Too many tries" doesn't go away quickly.** The owner still saw it at a later try. How long it lasts is unknown. So
  a test that creates bots should create few of them.
- **Telegram on a Linux computer may warn: "The WebKitGTK library on your system is outdated and is known to be vulnerable".** This
  isn't about our bot. WebKitGTK is the part that shows web pages in Linux programs. According to
  [Telegram's source](https://github.com/desktop-app/lib_webview/blob/master/webview/platform/linux/webview_linux_webkitgtk.cpp),
  it warns below version 2.54.3. The Telegram from Ubuntu's snap store used 2.52.6, which was also the newest one that Ubuntu 26.04
  offered. This check is only in the part for Linux, so people on phones, Windows and Macs don't get this warning from it.

## Simple bots with files: experiment 11 (28 December 2026)

`exp11-files.mjs` ran real code for three jobs on the test account: pictures to PDF, a link to a QR code, and merging PDF files.
Cloudflare itself reported the computing time. Its free plan allows 10 ms per message. "First" is the first run in a fresh
program, which is what a bot that is seldom used will mostly see. Where one number is missing, reports got lost.

| Job | First runs | Middle of the later runs |
| --- | --- | --- |
| Our shared code alone, which comes on top of every job below | 5, 5 ms | 2 ms |
| Photo to PDF, 300 kB, as Telegram sends photos | 2, 3 ms | 1 ms |
| Ten photos to one PDF | 15, 20 ms | 15 ms |
| JPEG file to PDF, 5 MB | 17 ms | 15 ms |
| JPEG file to PDF, 20 MB | 139 ms | 183 ms |
| PNG screenshot to PDF | 1, 1 ms | under 1 ms |
| PNG with see-through parts, 500 x 500 | 25 ms | 27 ms |
| PNG with see-through parts, phone screenshot | 278 ms | 277 ms |
| Link of 40 letters to QR code | 11, 11 ms | 7 ms |
| Link of 300 letters to QR code | 11, 9 ms | 7 ms |
| Text of 1,000 letters to QR code | 20, 21 ms | 11 ms |
| Merge two PDF files of 10 pages | 3 ms | 6 ms |
| Merge two PDF files of 200 pages | 57, 122 ms | 70 ms |

- **Pictures to PDF works**, because a PDF can hold a JPEG file, and most PNG files, exactly as they are. The time goes into copying
  bytes, about 3 to 4 ms for each MB up to 5 MB. So the bot should accept about 5 MB for one PDF.
- **PNG files with see-through parts don't fit.** They have to be unpacked and packed again. The bot should ask for the picture as
  a photo instead; Telegram then turns it into a JPEG.
- **QR codes work, but use the whole 10 ms at first.** The first version took 20 to 70 ms. A smaller picture (400 instead of 600
  points or more) and comparing fewer patterns in large codes made it quicker.
- **Merging works only for small and simple files.** Many newer PDF files compress their table of contents. Our code doesn't read
  those, and Telegram Serverless documents no function for unpacking them. So merging is no simple bot.
- **Cloudflare stopped none of these runs**, not even one of 441 ms. The limit isn't applied strictly to single messages. We
  don't know when it is, and the endless loop of 26 December was stopped. So bots should be built for 10 ms, and may go a little
  over it now and then.
- **A program may make 50 calls to the outside per message.** Every picture costs two: asking where it is, and fetching it. So one
  PDF can hold about 20 pictures.
- **Telegram's own `sdk` already has functions for files**: `InputFile` for sending and `api.getFileContent` for receiving. Contract
  version 2 can use the same names.

How we checked the results: `qpdf`, `pdfinfo` and `pdftoppm` read the PDF files without complaint, and the pages looked right, also
for a photo that the phone had stored sideways. For the four links of the friend test, our QR codes are the same as the printed ones,
which phones had read. For one of the eight patterns that the standard allows, every field is equal.

Not tested: real files from and to Telegram, and our new QR codes in front of a phone. The numbers for our shared code and for a
job come from separate programs, so their sum is an estimate.

## The first bot that sends files: QR code (28 December 2026)

Contract version 2 adds files. Our shared code can now send them; receiving follows with the Pictures to PDF bot. The QR code bot
is the first one that needs version 2, and the page offers it beside Hello World.

| What | Result |
| --- | --- |
| Hello World, installed with the shared code from before version 2, then updated | Keeps its owner, and goes on counting where it was |
| "Check code" before that update | Sees that only the shared code is older. The page now asks for an update instead of raising an alarm |
| Does the real Telegram find a file in our request, alone and inside a list? | **Yes.** Without a file it says "there is no photo in the request", with one only that the test chat doesn't exist |
| Codes for texts of 1 to 500 letters, read back by a separate reader in the tests | Every one is right, in all sizes and with all eight patterns |

Computing time of the whole bot on the real Cloudflare, one fresh program for each length. The first number is the first message:

| Link | Computing time in ms |
| --- | --- |
| 40 letters | 10, and the other five reports got lost. In a second run: 19, 17, 9, 22, 11, 5 |
| 300 letters | 28, 27, 15, 10, 12, 16 |
| 500 letters | 18, 12, 8, 11, 5, 5 |

- **The first messages take longer than the 10 ms of the free plan**, up to 28 ms. Cloudflare stopped none of them. As in experiment
  11, we don't know when it would. If somebody reports missing answers, this is the first thing to look at.
- **JavaScript's own tool for forms changes texts.** FormData turns each line break into two characters, as the web standard demands.
  A bot that marks words as bold tells Telegram their position by counting characters, so its marks could slip. Our shared code
  therefore writes the form itself.
- **Telegram doesn't tell us for which of our bots a new Telegram bot was created.** Neither its message nor its update repeats the
  number that we gave to the button. While the page stays open, it knows. If somebody closes it and comes back with "Continue" in
  the chat, the page asks once more which bot they wanted. The other way would have been to store the choice.
- Telegram Serverless doesn't say whether it has TextEncoder. The bot does without it, so that it can run there too.

`npm run test:bots` repeats the tests with the real bots. Tried in a normal browser with a stand-in for Telegram: picking, installing,
checking and updating both bots, and coming back with "Continue".

**Tried by the owner on a phone (28 December 2026):** they installed the bot from the page into an existing Telegram bot, with that
bot's token, sent it a link and scanned the code. Everything worked. At their wish, the shelf now also shows under each name what
kind of bot it is.

## Message Info: what Telegram tells a bot about people (28 December 2026)

The bot shows what Telegram sends along with a message: about its owner, or about the writer of a forwarded message. We checked the
documentation of Bot API 10.5.

| What | Result |
| --- | --- |
| Is contract version 1 enough, also for the button that picks a person? | **Yes.** The answer to the button arrives as a normal message, so our shared code lets it through unchanged. The checker agrees |
| Six kinds of messages, sent to the bot on the real Cloudflare by a Telegram that we played | All of them reach the bot, and each one is answered |
| Does the real Telegram understand the six answers, with their marks and the button? | **Yes.** It only says that the test chat doesn't exist. About a wrong date format or a broken button it does complain |
| Computing time of the whole bot, six messages in a fresh program | 5, 2, 2, 2, 3, 2 ms, and in a second run 7, 3, 4, 3, 4, 3 ms. The free plan allows 10 ms |

- **A forwarded message names its origin in one of four forms:** a person, a person who hides their account (only a name), a group or
  channel in whose name somebody wrote, and a post in a channel.
- **For a picked person, Telegram promises only the number.** Name and username come only if the button asks for them, and only if
  they exist. There is no language and no date.
- **Telegram can show a date in the language and time zone of the reader**, with the mark `<tg-time>`. No bot is told where its owner
  lives, so it couldn't do that itself. Telegram doesn't complain if the time inside the mark is no number, so a test of ours must check it.
- **A button in the place of the keyboard stays until a bot takes it away.** So every answer that doesn't need the button removes it.
- **Cloudflare sometimes refuses the connection for its reports** right after an install. The live test now tries again. It can also
  run single parts, for example `npm run test:bots -- info form`.

**Tried by the owner on a phone (28 December 2026):** they installed the bot from the page and reported that everything looks like it
is working. They didn't report the single steps. So one point stays open: the documentation doesn't say in so many words that a
message forwarded from a group names only its writer and not the group.

## The first bot that receives files: Pictures to PDF (28 December 2026)

Our shared code can now receive files, so contract version 2 is complete. The bot collects pictures and makes one PDF of them when
its button is pressed. We checked the documentation of Bot API 10.5 and of Telegram Serverless.

| What | Result |
| --- | --- |
| A file from the real Telegram, fetched with `api.getFileContent` | Arrives complete. An invented file and a wrong path give errors without the token |
| Photos, an album, twenty photos and a file of 4.7 MB, sent to the bot on the real Cloudflare by a second program that plays Telegram | Every PDF has the same fingerprint as the one that the bot's code makes on our computer |
| An album of ten whose messages arrive all at once | No picture is lost, the order is right, and the album gets one answer |
| All eight ways in which a phone can store a photo, five kinds of PNG files, and a PNG file stored sideways | `qpdf` finds no mistake in the PDF. Each page looks like the picture that another program (Pillow) has turned, and never like one of the other ways |

Computing time of the whole bot on the real Cloudflare, in ms, with 18 real photos of the size that Telegram sends. The two numbers
come from two runs. Where one is missing, the report got lost:

| Job | Computing time |
| --- | --- |
| Receive a photo and remember it | 1 to 11, mostly 2 to 5 |
| Receive a file of 4.7 MB, look into it and remember it | 5 and 5 in the first run, 16 and 11 in the second |
| PDF of one photo, in a fresh program | 16, 8 |
| PDF of one photo, later | 11, 4 |
| PDF of ten photos, 1.6 MB | 30, 26 |
| The same once more | 35, 28 |
| PDF of twenty photos, 3.4 MB | 26 |
| PDF of a file of 4.7 MB | 19, 39 |
| The same once more | 19, 44 |

- **Making a PDF of several pictures takes longer than the 10 ms of the free plan.** It is more than experiment 11 let us expect, because
  the storage and the calls to Telegram cost time too. Cloudflare stopped none of these runs. Its
  [documentation](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) says that a program may go over the limit now and
  then, and is stopped if it does so all the time. A person makes a PDF now and then, so we expect this to work, but we can't promise it.
- **If Cloudflare stops the bot, no picture is lost.** The bot forgets the pictures only after the PDF was sent. The owner is asked to
  check, and can press the button again after a minute.
- **The bot takes 20 pictures at once** and leaves out the ones after the 20th, in the order of the chat. If the pictures are larger than
  5 MB together, they become several PDFs, one for each press of the button.
- **Every picture has an entry of its own in the storage**, under the number of its message. With one common list, two pictures that
  arrive at the same moment could overwrite each other. The numbers also give the order, whichever message arrives first. That a later
  message has a higher number is how Telegram behaves; its documentation doesn't say so for albums.
- **Telegram turns photos the right way up itself, but not files.** Files keep the phone's note on how to turn them, and the bot follows it.
- **iPhones store photos as HEIC files**, which a PDF can't hold. If one arrives as a file, the bot asks for it as a photo. The same goes
  for PNG files with see-through parts.
- **Telegram limits how often a bot may look up a channel by its name.** Our test did it once and had to wait 150 seconds, then 253. It now
  fetches one of the icons that Telegram gives to every bot.

`npm run test:bots -- pdf form` repeats these tests. Without the variable PHOTOS, it uses invented pictures.

**Tried by the owner on a phone (28 December 2026):** they reported that everything works fine. At their wish, the bot now also says how
many pictures it has, for example "7 of 20", and 20 became a real maximum. Before, further pictures waited for the next PDF.

- **Telegram doesn't say how many pictures an album has.** So the bot answers the first one and corrects the number in that answer. Only
  one message at a time does so, and it counts again at the end. For an album of ten that arrived at once, that took one to three
  corrections, and the last number was always right.
- **Counting costs computing time.** Receiving a photo now takes 2 to 24 ms, mostly 4 to 11, when many arrive at once. Making the PDFs took
  7 to 26 ms in this run. Cloudflare again stopped nothing.
- **24 photos in three albums, all at once:** the first 20 end up in the PDF, and the answer says that no more fit.
- **A new address on Cloudflare can answer "not found" for longer than our test waited.** Messages then don't reach the bot. The real
  Telegram sends them again, and our test now does so too. The installer already waits for the address before it connects Telegram.

## The page with the available bots (29 December 2026)

Below the person's own bots, the Bot Shelf now shows all bots that one can get, with a filter by tag. Tapping one opens its explanation:
an example chat, what it stores, which websites it contacts, who can use it, its questions, its version and its source code. Only there is
the button "Create my bot". Tags and examples are in our own catalog, `botshelf/page/catalog.js`, and not in the bots.

| What | Result |
| --- | --- |
| Do the example chats show what the bots really answer? | **Yes**, for all four bots. A test plays every example with the real bot and our real shared code, and compares each word, each button, the name of the PDF and each field of the QR code |
| Does that test notice a difference? | **Yes.** In its first run, it found one line of the QR code that we had copied wrongly |
| Everything that worked before, tried in a browser with a stand-in for Telegram and Cloudflare | One tap, a pasted token, Open, Check code, Update, Remove, "no bot was created", Cancel, and asking again which bot was wanted: all of it still works |
| Width of an iPhone (390 points) and of a very small one (320) | Nothing sticks out, in light and in dark |

- **"Stores nothing" wouldn't be true for any bot.** Our shared code keeps the owner's Telegram number and, for about two days, the numbers of
  the latest messages. So the label says "Stores nothing you send", and the explanation of every bot names the rest.
- **The button stays at the end of the explanation.** We tried a button that is always visible at the lower edge. But then people could press
  it without seeing the note beside it, which says that we could also control a bot that is created this way.
- **No tag fits Hello World**, so it has none and appears only under "All". So far, only the tags Files and Tools are shown.
- **GitHub now fetches the four bots before it runs the tests.** Until now, it skipped the tests that need them.
- **The date in the example of Message Info is our guess of how it looks.** Telegram writes it in the language and time zone of the reader,
  and its documentation shows no picture of this form.
- **People saw the available bots only after they had connected Cloudflare.** The plan had it the other way round: first pick a bot, then
  connect. Session 12 changed that, see below.

### Tried on the iPhone, and a revoked token (29 December 2026)

The owner tried the new page and the open points of session 6 on the iPhone, and reported that everything they tried worked, with one
exception: a bot whose token they had revoked in BotFather still looked healthy.

| What | Result |
| --- | --- |
| Update and Check code after the token was revoked | **Both still work, and notice nothing.** Neither needs the token, and only Telegram knows that it is no longer valid |
| The bot itself after that | It answers nobody any more. The shelf still said "Running", because it only asked whether the program runs |
| The link that opens BotFather at "delete a bot" | **Works.** The deletion has already begun. The person only picks the bot and confirms |

- **The first half of experiment 9 is done.** The owner ticked these points as tried on the iPhone: the page goes on by itself after "Authorize",
  it still gets in when it is opened again after more than an hour, and "Forget my Cloudflare access" works. The second half, a new person
  who signs up on the way, needs the web domain.
- **Now the bot itself finds out**, because nobody else keeps its token. At its address `/token`, it asks Telegram with `getMe` and answers
  "accepted", "refused" or "unknown", never with the token. The shelf then says "Needs a new token".
- **A bot can be repaired without losing anything.** The person pastes the new token on the bot's page, and the installer installs once more
  in the same place. The owner, the data and the settings stay.
- **Telegram gives the same answer for a revoked token and for a deleted bot**, so the page names both ways on: paste the new token, or press
  "Remove".
- **Bots from before today can't answer this question.** The shelf says "Please update" for them. One press of "Update" is enough, also when
  the token has already been revoked.
- **The live check covers both cases**, on the real Cloudflare and with the real Telegram: a good token is "running", an invented one
  "refused".
- **"I don't want that to be possible" is now called "Set up manually (only you control the bot)".** We didn't write that only the manual way
  doesn't store the token, because we store it in neither. The difference is that Telegram lets us fetch the token of a bot that was created with
  one tap.

Still open from experiment 10: does Telegram tell us when a person revokes the token of a bot that was created with one tap, and can we then
fetch the new one? If so, such a bot could be repaired with one tap. The test version writes a message into the chat when Telegram tells it
about a change.

The owner updated all installed bots and saw no such message after revoking a token. That doesn't settle the question: we don't know whether that
bot had been created with one tap, and Telegram tells us only about those. We try again with a new bot, once Telegram allows creating one.

## Split Expenses planned, and the bots before Cloudflare (29 December 2026)

### What Splitwise and Splid do

From their own help pages and shop pages, and from reviews. We didn't install either app.

| | Splitwise | Splid |
| --- | --- | --- |
| Getting in | Everybody needs an account | No account. A group is joined with a code |
| Free version | [4 expenses a day](https://kb.splitwise.com/pro/what-is-splitwise-pro), with ads | One group, according to reviews |
| Who may change an expense | [Everybody in the group](https://kb.splitwise.com/groups/can-i-prevent-group-members-from-changing-expenses-or-set-permissions), with a log | Not documented. Reviews complain that nobody is told about deletions |
| Somebody leaves with a debt | [Blocked](https://kb.splitwise.com/groups/how-do-i-remove-a-person-from-a-group) until it is settled | According to reviews, one has to start a new group |
| Cents that don't divide evenly | Not documented | Not documented |

The first version of Split Expenses is in the plan: join, add an expense, pick the people, see who owes whom, pay back, change or delete, and
all expenses as a file.

### What Telegram allows in a group

Read in the documentation of Bot API 10.5. **None of this has been tried yet.** Session 13 begins with that, on real phones.

| Question | Answer in the documentation |
| --- | --- |
| Can a bot list the people in a group? | No, only the administrators. It hears of people who join or leave later, and of whoever presses one of its buttons |
| Can only one person see a message in a group? | [Yes, since July 2026](https://core.telegram.org/bots/api#ephemeral-messages-and-commands). Any bot may answer a button or an unseen command in this way within 15 seconds. Telegram doesn't promise that the message arrives, "especially if the user is offline" |
| Can a command be unseen by the others? | Yes, if the bot declares it so. Choosing a command from the list sends it at once, so there is no moment to type an amount behind it |
| Can others see what a person writes in answer to such a message? | **The documentation doesn't say.** If they can, the amount needs number buttons |
| Does a bot hear when somebody tags it in a group? | **Unclear.** The list of what a bot with privacy mode receives doesn't name tags, but the text about ForceReply does |
| Can a button in a group open a page? | A normal page button works only in private chats. A direct link works in groups, but its page must first be set up by hand in BotFather. We found no call for that |
| Can the new message type with a page inside (widget) do it? | Not yet: for now, it can be sent only to private chats |
| Do installed bots need another connection to Telegram for groups? | No. Joining, leaving and moving to a larger group (supergroup) arrive as normal messages, which we already receive |

- **The typed command "/add 24 Pizza" was our first idea, and the owner didn't like it.** The approved way has one entry in the command list. It opens
  a menu that only this person sees, and the rest is buttons.
- **The plan promised "the fewest payments".** Finding the smallest number is a hard problem for large groups. For up to about twelve people with an open
  amount, all combinations can be tried. Above that, the simple method never needs more payments than one less than the number of people.

### The bots come first

A new person now sees all available bots and their explanations before anything asks for Cloudflare. After "Create my bot", the page asks where the
bot should live. The only place offered is the person's own Cloudflare account, because no other one works today. The card "Maybe later" is gone.

| What | Result |
| --- | --- |
| Does the first page or an explanation name Cloudflare? | **No.** A test checks it |
| Does the page know the picked bot after connecting? | **Yes**, with a pasted key and with "Authorize", also if the page was closed and opened again meanwhile |
| Everything that worked before, in a browser with a stand-in for Telegram and Cloudflare | One tap, a pasted token, Check code, Update, Remove, Forget in both ways, and "Try again": all of it still works |
| iPhone size (390 points) in light and dark, and a very small phone (320) in light | Nothing sticks out |

- **The picked bot is written down on the phone, never on our server.** It counts for an hour. Without that limit, somebody who comes back days later
  would be asked for Cloudflare before seeing the bots. The record "What we store" names it.
- **People with a shelf on another phone** have a link of their own at the top of the first page, so they don't need to pick a bot first.
- **The person presses "Create my bot" a second time after connecting.** So the note about who else could control the bot is beside the button again.
- **The test message about new or changed bots is gone**, and we no longer ask Telegram for this kind of news. A new bot is announced by a normal message,
  so one tap doesn't need it. The rest of experiment 10 needs it again for a short time.
- **The stand-in can now run several times at once**, with `PORT=8791` before the command.

The page is online, and `npm run test:botshelf` passes against it. Not tried yet: the new order on a real phone.

## Groups on real phones: experiment 12 (29 December 2026)

A test bot in a real group, with the owner on an iPhone and a laptop and a friend on an Android phone. The bot ran on a computer
(`exp12-groups.mjs`) and wrote down what arrived, without names or texts.

### Who sees what

| Question | Answer |
| --- | --- |
| Does only the person who opened the menu see it? | **Yes**, on all three devices. Telegram labels it "Only visible to you". Nobody noticed a missing one, but we didn't count |
| Can the command be unseen by the others? | **Yes**, if it is chosen from the list. See the exception below |
| Can the others see a written answer to an unseen question? | **No**, if it is sent with "Reply". A normal message is seen by everybody and doesn't reach the bot |
| Does the answer field open by itself? | On Android and on the laptop. **Not on the iPhone**, in neither of the two documented forms. For a question that everybody sees, it opens there too |
| Does tagging the bot in a message reach it? | **No**, with the privacy mode that every new bot has |
| May a bot that was created with one tap be added to a group? | **Yes** |

- **The command list came some minutes late** after the bot had entered the group. A command that was typed by hand meanwhile was a normal message
  for everybody, and Telegram refused the unseen answer to it (`BOT_NOT_ADMIN`). So a bot needs a normal answer with a button for this case.
- **Not tried:** how it looks in older versions of Telegram, and in a group with topics.

### Five ways of writing an amount

| Way | Result |
| --- | --- |
| Answer an unseen question (two forms) | Good on Android and on the laptop. On the iPhone, the text goes to the whole group by mistake |
| Tap the amount on number buttons | Works everywhere, but both the owner and the small screen speak against it |
| Answer a question that everybody sees | Works on the iPhone, but fills the chat. We tried it on no other device |
| Write behind the bot's name and tap the suggestion ("inline mode") | Works everywhere. In the owner's apps, it can't be sent by mistake, because the arrow for sending disappears |
| **The same, but with the names first** | **Chosen.** The posted line is right at once, also if not everybody shares the expense |

A page that opens from the group would be the nicest form, but each owner would have to set it up by hand in BotFather.

### What Telegram tells the bot

- **Adding the bot** arrives as a normal message that names the person who did it. So the bot can tell its owner from a stranger.
- **Joining and leaving** arrive as normal messages. In the supergroup, no such message came when the bot itself was removed.
- **Becoming a supergroup** arrives twice, once in the old group and once in the new one, and the second time in the name of the group. The number of the
  group changes, and so does the `chat_instance` that comes with button presses.
- **Below a line that was posted from behind the bot's name, a button doesn't name the group.** An unseen answer to such a button has a group number that
  belongs to no real group. The `chat_instance` is the same as for the other buttons of the group, though, so the group can be recognised by it.
- **When the bot was removed, Telegram sent it more than twenty old unseen messages again**, as if they were new. A bot that acts on them could count an
  expense twice.

## Contract version 3: groups (29 December 2026)

A bot can now ask for groups, see [CONTRACT.md](../shared/contract/CONTRACT.md). Only groups to which the owner added the bot are let in.

| What | Result |
| --- | --- |
| Local tests | 148 passed, 16 of them new |
| A bot for groups on the real Cloudflare, with Telegram played by us | **All 24 checks passed**: strangers, the owner, a friend, buttons without a group, the move to a supergroup, an update, leaving and removing |
| The settings for groups at the real Telegram | Accepted and remembered. Settings that we don't name stay as they are |
| Installed bots | Hello World, installed with two older editions of the shared code and then updated, goes on counting |

- **One kind of news is new after all**: what somebody types behind the bot's name (`inline_query`). The plan had said that nothing changes. New installs ask
  Telegram for it. Installed bots don't need it, so none has to be connected again.
- **Such typing can come from anywhere in Telegram**, and Telegram doesn't say from which group. So the shared code remembers who has used the bot in an open
  group, and lets only these people through. The page says that these numbers are stored.
- **Every group has a number of ours that never changes.** Otherwise each bot would have to move its data when a group becomes a supergroup.
- **Telegram's limit for an unseen answer is also our limit for unseen messages: 15 seconds.** That keeps the repeated old ones out.
- **Two hiccups of Cloudflare in the live test.** Right after an install, some data centres answered "Page not found" or "Script not found" (error 1104), with the old
  shared code as well as with the new one for the first of the two. The code of the bot hasn't run then, and Telegram repeats the message. The test now does the
  same. Once, Cloudflare also refused a good token, and we couldn't make that happen again.
- **Not tried yet:** a real bot of version 3 in a real group. (Split Expenses was the first, in session 14, see below.)

## The public bot has its proper name (29 December 2026)

The page now belongs to a new Telegram bot with a name that can stay. The old one is the bot for tests.

- **One command moves everything.** `node botshelf/deploy.mjs` takes the token from the new line `MASTER_BOT_TOKEN`, sets the name and the descriptions, connects the new bot
  and disconnects every other bot in the token file that still leads to the same program.
- **Nothing is lost.** The owner opened the new bot on the iPhone, saw the available bots first, went through "I have been here before" and "Authorize", and had the old
  shelf back.
- **The guide is in [MASTER-BOT.md](MASTER-BOT.md)**, also for people who want to run their own.
- **Not automatic yet:** the picture. (Since session 14 it is, see below.)

## Split Expenses in a real group (29 December 2026)

The first bot of contract version 3 is built, in the repo `split-expenses`. The owner tried it with a friend in the group from experiment
12, and reported that it worked.

| What | Result |
| --- | --- |
| The start: whose account holds the data, the currency, "I'm in" and "You are already in" | **Works.** Both names appeared on the list |
| The whole way of an expense: names, a double share, "Write the amount", the suggestion | **Works.** The menu went away by itself. The owner thinks that the friend saw only the finished line |
| 10.00 with one double share | 3.33 and 6.67, as it should be |
| Recording a payment, leaving the list when even, and joining again | **Works.** The database shows one expense and one payment, and both people at exactly zero |
| Leaving with an open amount, both people pressing "paid" at the same moment, a group with a new number, two people with the same name | Tried only with played people |
| Tests of the bot | 33 passed. Among them 200 invented groups that all end at zero, and a comparison with every other way to pay |

### What we learned

- **A bot can pin a message only as an administrator, and bots that are administrators read everything.** So Split Expenses doesn't ask for
  that. Its message suggests that somebody pins it.
- **After a group becomes a supergroup, the buttons of older messages are dead**, because our shared code no longer knows the old number.
  The bot notices the new number at the next command and sends its message with the buttons again.
- **The link that adds a bot to a group must end with `?startgroup`.** With `?startgroup=true`, Telegram also posted "/start" in the owner's
  name. We changed that after the owner had added the bot, so the new link isn't tried yet.
- **If a posted line can't be counted, the bot says so in the group.** Everybody has seen the line by then and would believe that it counts.
- **A test found a gap:** somebody without any expense could leave the list while another person was typing an amount for them. Their name
  was then gone. Now the line brings the names along.
- **"Paid by" opens a list of names.** In experiment 12, each tap went on to the next person, which takes long in a larger group.
- **"Change" only shows the division for now.** (Since session 15 one can delete there, see below. Lines that were already in the chat work too.)

### Computing time

On the real Cloudflare, with invented expenses that twelve people share. The free plan allows 10 ms, and Cloudflare stopped none of the
runs.

| Expenses | "Who owes whom", in ms, two test runs | Each suggestion while typing |
| --- | --- | --- |
| 300 | 6 to 10, and 7 to 13. The first time in a fresh program 16 and 22 | 2 to 4 |
| 1,000 | 19 to 40. In the second run, only two reports arrived: 12 and 14 | 4 to 15 |
| 3,000 | 44 to 107, and 36 to 65 | 4 to 9 |

Most of it is reading the database, 100 expenses at a time. Adding up and finding the payments takes about 2 ms for 1,000 expenses on a
computer. A holiday or a year in a shared flat is fine. For more, the bot should keep a running total. That comes later,
because the first groups will not have so many.

## The picture of the public bot (29 December 2026)

The owner chose it from four rounds of drafts: a blue robot with a leather top hat and brass goggles, and small robots that climb out of the
ground around it. These have the shapes of the robots on the Bot Shelf.

- **The setup script sets it**, with `setMyProfilePhoto`, and only if the file has changed. Telegram packs every picture anew, so it can't
  tell us whether it has ours already. The fingerprint of the last one is therefore kept in the running version of the program.
- **Checked:** Telegram gave the picture back as it should look, and a second run of the script didn't set it again.
- **A trap in our live test is gone.** Its part "groups" switched off writing behind the bot's name at the test bot and left it so. That
  would have broken Split Expenses there.

## Split Expenses onto the Bot Shelf (29 December 2026)

Version 0.2.0 can delete expenses and payments, and says what it stores. The repo is public, and the bot is on the Bot Shelf with the label "Beta".

| What | Result |
| --- | --- |
| Deleting in the owner's group: the details that only one person sees, the line for everybody, the old line that changes, the menu that goes away | **All four work.** The owner tried it with an expense that version 0.1.0 had stored. In the database, exactly this expense is gone |
| Does an update keep the expenses? | **Yes.** In the owner's copy, updated from 0.1.0 to 0.2.0, every stored value was the same before and after. Three invented copies with 300, 1,000 and 3,000 expenses gave the same result |
| Several people delete the same expense at the same moment | The group reads one line about it. Tried only with played people, 25 times |
| The check before the repo became public | Nothing found: no token, no account number, no name of a bot, no work address, in the files and in everything that was ever committed |

- **An unseen answer below a line from behind the bot's name lives under a chat number of its own**, as experiment 12 had shown. To take it away, one must
  use the number that comes with the next press, and not the one of the group.
- **The old line changes too**, which wasn't in the plan. It turns into "Deleted by …" and loses its button. Otherwise it would look as if it still counted.
- **Nothing of a deleted expense stays in the database**, except a mark without content. It prevents that the line counts again if Telegram delivers it twice.
- **Taking the bot out of the group deletes nothing.** People may expect the opposite, so the privacy text says it. Everything is gone only when the
  owner removes the bot on the Bot Shelf.
- **"What I store" is missing in old groups** until the bot sends or changes its first message there, for example when somebody joins.
- **Our example chats can now show groups**: buttons beside each other, messages that only one person sees, and the line from behind the bot's name. The test plays
  the whole group with the real bot. The page also has a new fact for such bots, "Who can read it".
- **A bot below version 1.0.0 must have the label "Beta"**, and one from 1.0.0 on must not. A test compares the two.
- **After GitHub makes a repo public, it is locked for some seconds.** Rules for the main branch are refused then, and the search for secrets stays off
  without any error. So we read every setting back.
- **All live tests together need 17 databases, and a free account holds ten.** So they run in three rounds, side by side within each. All 160 checks passed.
- **Cloudflare's reports were missing right after an update**, although the bot worked. The live test now knocks until the first report arrives.

### Italian (29 December 2026)

QR Code, Message Info, Pictures to PDF and Hello World now answer in Italian if the person's Telegram app is set to Italian, and otherwise in English.

- **Telegram names the language with every message and every press** (`language_code`), so nobody has to choose and nothing has to be stored.
- **Another language needs one more file and one more line.** A test compares all files, so that no text can be missing.
- **Not translated yet:** Split Expenses, and the few texts of our shared code, such as "This is not your bot." (The Bot Shelf followed one day later, see below.) In a group, people may have
  different languages, so Split Expenses needs a decision first.
- **Installed bots stay English** until their owner presses "Update".
- **Not tried yet:** the Italian texts on a real phone.

### Still open after session 15

The owner had no time left for the last tests, so the next session begins with them. Until then, these things are only tested with played people and invented bots:

- **Nobody has installed Split Expenses from the Bot Shelf on a phone yet.** The copy in the owner's group was installed from the computer.
- **The link that adds the bot to a group** was corrected in session 14 and hasn't been tried on a phone since.
- **The button "What I store"** hasn't been pressed in a real group.
- **The Italian texts** haven't been read on a phone.

A couple of friends get the public bot in the meantime. If something goes wrong for them at one of these places, look there first.

## The look of new bots, and the Bot Shelf in Italian (30 December 2026)

The tests with friends and with Split Expenses need more time, so session 16 improved small things first.

### The look of new bots

A new bot had no picture and an empty chat. Now it gets the robot that stands for it on the person's own shelf, a description, and a short text for its profile: what it
does, "Created with the help of" our bot, and a link to its code. Both texts exist in English and Italian.

| Question to the real Telegram, with the test bot | Answer |
| --- | --- |
| Does it take a picture that a bot sends for itself? | **Yes**, as a JPG file inside a form (`setMyProfilePhoto`) |
| May our page, in a browser, send that form and read the answer? | **Yes.** Tried with an invalid token: the browser let us read Telegram's "Unauthorized". So the picture doesn't need our server |
| Do line breaks and links in the descriptions stay? | **Yes**, letter by letter, in both languages |
| Can a bot see whether it has a picture already? | **Yes**, `getUserProfilePhotos` works with the bot's own number |
| What does Telegram say about a language without a text? | An empty text, and not the one for everybody |

- **Only the token can change the look**, and we have it only during an install. So bots that people have already installed keep their old look when they press "Update".
- **The look can't stop an install.** It comes last, and whatever fails is left out.
- **What an owner has chosen stays.** We set a picture only if there is none, and texts only if there are none or if they are ours.
- **The picture is painted in the browser**, from the same description of the robot as the drawing on the shelf. So the two can't differ.

### The Bot Shelf in Italian

- **The page, the answers in the chat, the privacy policy and the bot's profile** follow the language of the person's Telegram app. The pages that open in a normal
  browser follow the browser, or the language in the link.
- **The English text stays in the code and is the key to its translation.** So the code can be read without a list, and a changed English text makes a test fail
  until its translation is looked at again.
- **A test plays the example chats in both languages with the real bots.** Their Italian answers are therefore exactly what people get.
- **We now use the language**, so the privacy policy and "What we store" say so. We still store nothing.
- **Split Expenses carries the label "Only in English"** on the Italian page. It and the texts of our shared code still wait for their translation.

### Links to the code

They are now in both descriptions of the public bot, and on the page of each bot on the shelf, between its version and "Open my bot".

### The online tests

- **The tests of the Bot Shelf and of the installer must not run at the same moment.** Both ask Cloudflare for the list of all our bots, and then for the running
  version of each. If one test deletes a bot in between, the other one stops with "This Worker does not exist on your account". One after the other, they pass.
- A person could see the same only by removing a bot on one device in the second in which another device loads the shelf. Pressing "Try again" solves it.

### Only tested on the computer so far

- **The Italian page and a new bot's picture and texts on a phone.** On the computer, our stage showed them with an invented Telegram and Cloudflare.
- Everything in "Still open after session 15" is still open.
