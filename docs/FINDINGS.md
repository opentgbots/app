# Findings

What the experiments showed. The plan says what we do because of them; this file says what we saw.
It contains no tokens, account numbers, bot names or public addresses.

## Phase 0: experiments 1 to 4 (26 December 2026)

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
  - **Rewriting** the import lines, as the plan foresaw. The real test bot used this.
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
- Not tested: creating and copying a token on the phone. The person saw the form there, but created both tokens on
  the laptop.

### Experiment 4: reading the code back

- `GET …/versions/{version}?include=modules` returns every module. They were identical to our files, for both
  versions of the test bot.
- The comparison noticed a single changed letter, an extra file and the wrong version.
- The version uploaded last isn't always the running one, so the check first asks which version gets the traffic.
- The answer names the secrets, but doesn't contain their values.

### Signing up at Cloudflare

- Signing up with a GitHub account worked straight away: no card and no e-mail check.
- Setting a password later needed a confirmation by e-mail.
- **Not tested: signing up with an e-mail address**, which is what most people without a GitHub account would do.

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

## Session 2: the shared parts on Cloudflare (26 December 2026)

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
- Not tested: a real person writing to the real bot. That comes with the installer, in session 3.
