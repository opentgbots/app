# The OpenTgBots bot contract, versions 1 and 2

A bot that follows this contract can be installed by OpenTgBots without changing OpenTgBots. "The app" means the program
that installs bots: BotShelf's page or the command. Bots are written
for [Telegram Serverless](https://core.telegram.org/bots/serverless); our adapter makes the same code run on
Cloudflare.

Version 1 covers bots that **talk to their owner in a private chat and remember things**. Version 2 adds **files**, and nothing
else. Write `"contract": 2` if your bot sends or receives files. Otherwise write `1`: then it also works in older apps.

The fields for later features are already here, so that every bot's label looks the same, but for now they must stay empty.

To check a bot, run this in the `app` repo:

    node shared/contract/check.mjs path/to/the/bot

## What a bot repo contains

| Path | What it is |
| --- | --- |
| `bot.json` | The description the app reads |
| `tgcloud/handlers/message.js` | The function that receives messages. Required |
| `tgcloud/handlers/edited_message.js`, `tgcloud/handlers/callback_query.js` | Optional: edited messages and button presses |
| `tgcloud/lib/` | Optional: code shared by the handlers. Folders inside it are fine |
| `README.md`, `LICENSE` | What the bot does, and what others may do with it |
| `tests/` | At least one test |

Other files are fine, but only `tgcloud/` is installed.

## `bot.json`

Every field is required, so that nothing about a bot is left unsaid. Unknown fields are refused, because they are
usually typing mistakes.

| Field | Meaning | Rule in both versions |
| --- | --- | --- |
| `contract` | The version of this contract | `1` or `2` |
| `id` | A short name that never changes | 3 to 32 small letters, digits and `-`. It starts with a letter and doesn't end with `-` |
| `name` | The name people see | Up to 64 characters |
| `description` | What the bot does, in one sentence | Up to 200 characters |
| `version` | The version of the bot | Three numbers, such as `1.0.0`. Raise it with every release |
| `access` | Who can use it | `["owner"]`. Later: `"people"`, `"group"` |
| `setup` | Questions the app asks at install | A list, see below. `[]` if there are none |
| `websites` | Outside addresses the bot contacts | `[]`, because there are no web requests yet |
| `stores` | What the bot remembers, one plain sentence each | A list, each sentence up to 200 characters. `[]` if it remembers nothing |
| `schedules` | What the bot does by itself, and when | `{}`, because there are no schedules yet |
| `reads_all_messages` | Whether it must see every message in a group | `false`, because there are no groups yet |

`stores` doesn't need to mention the owner's Telegram number. The access check stores that for every bot, and the app
says so.

### Questions in `setup`

```json
{ "id": "currency", "label": "Which currency do you use?", "type": "choice", "options": ["EUR", "USD"], "default": "EUR", "secret": false }
```

| Field | Rule |
| --- | --- |
| `id` | Up to 32 small letters, digits and `_`, starting with a letter |
| `label` | The question, as the person reads it. Up to 200 characters |
| `type` | `text`, `number`, `yes_no` or `choice` |
| `options` | Only for `choice`: at least two different texts, each up to 100 characters |
| `default` | An answer of the right type, or `null` if the person must answer |
| `secret` | `false`. Secret answers, such as passwords, are not possible yet |

The installer saves each answer in the bot's key-value storage before the first message arrives. The bot reads it with
`await kv.get('setup:currency')`. An answer is a text, a number, or `true`/`false` for `yes_no`.

An update keeps the answers. If the new version has a question with a new `id`, the app asks it before updating. So
never give an old `id` a new meaning or another `type`; use a new `id` instead.

## The code

- Plain JavaScript modules, in files that end in `.js`. No npm packages and no build step.
- Import your own files by relative path, with `.js` at the end, and nothing from outside `tgcloud/`.
- Import everything else from `'sdk'`. It has these names:

| Name | What it does |
| --- | --- |
| `api` | Calls Telegram: `await api.sendMessage({ chat_id, text })` |
| `BotApiError` | The error `api` throws when Telegram refuses a call |
| `kv` | Remembers values: `get`, `getMany`, `set`, `add`, `replace`, `delete`, `incr`, `decr`, `compareAndSwap`, `list`, `entries` |
| `KvError` | The error `kv` throws |
| `InputFile` | **Version 2.** A file that the bot sends: `new InputFile(bytes, 'code.png', { type: 'image/png' })` |

They behave as Telegram describes, with these differences:

- In version 1, `api` can't upload or download files. Sending a file again by its `file_id` works.
- `api` refuses `setWebhook`, `deleteWebhook`, `getUpdates`, `logOut` and `close`, because they would disconnect the bot.
- `kv` always reads the latest value, so the option `consistent` changes nothing.

### Files (version 2)

**Sending.** Put an `InputFile` wherever Telegram's documentation says "InputFile", also inside a list:

```js
await api.sendPhoto({ chat_id, photo: new InputFile(bytes, 'code.png', { type: 'image/png' }), caption: 'Here it is' });
```

- The first argument is the content, as a `Uint8Array`. The second is the file's name, as the person sees it. `type` may be
  left out.
- Telegram accepts up to 10 MB for a photo and 50 MB for any other file. Large files cost computing time, so stay far below that.
- After sending, Telegram's answer contains a `file_id`. Sending the same file again with it needs no upload.
- Only create an `InputFile` and pass it on. Telegram doesn't document how to read one.

**Receiving.** `await api.getFileContent(file_id)` returns the whole file as a `Uint8Array`. Telegram's limit is 20 MB. We
recommend staying below 5 MB, because of the computing time. The bot never sees the address of a file, because that address
contains the bot token.

- The `file_id` comes from the message, for example `message.document.file_id`. For a photo, Telegram sends a list of sizes, each
  with its own `file_id`.
- Look at `file_size` before you fetch a file. It is in the message too, but Telegram may leave it out.
- Each file counts as two calls to `api`, so one message can fetch about 20 files.
- If Telegram refuses, for example because the file is larger than 20 MB, the call throws a `BotApiError`.
- `getFileStream`, which Telegram has as well, isn't part of version 2.

### Rules for the code itself

- Each file in `handlers/` exports one default function. It receives the message (or the button press) and a second
  argument, `ctx`. `ctx.update` is the whole update from Telegram.
- Use `await` for every call to `api` and `kv`. Work that is still going on when the function ends may be lost.
- Keep nothing in variables outside the function. They can disappear between two messages; use `kv` instead.
- Keep the work for one message small. Cloudflare's free plan allows 10 milliseconds of computing, 50 calls to `api` and
  1,000 calls to `kv`. Waiting for an answer doesn't count as computing.
- Don't use what only one of the two hosts has: `fetch` without importing it, `setTimeout`, `process`, `Buffer`, `crypto`.

## What the shared code does for every bot

- **Only the owner gets through.** The access check runs before the bot's code. Strangers get "This is not your bot.",
  and messages from groups are ignored. A bot never has to check who is writing.
- **The owner link is handled for you.** When someone becomes the owner, the bot receives a plain `/start`, so answer
  that with a greeting. The one-time code never reaches the bot. Codes start with `otb-`; other `/start` texts arrive
  unchanged.
- **Errors are caught.** If a handler fails, the owner reads that something went wrong.
- **No message is handled twice.** If Cloudflare stops a bot halfway, Telegram sends the message again. The bot doesn't
  run again then, because it may already have saved something. Instead, the owner is asked to check.
- **Names that start with `otb_`** in the database belong to the shared code.

## Versions

`contract` goes up when a bot written for the new version wouldn't work in an older app. An older app then says that it
needs an update. Bots written for version 1 keep working, and never have to change.

| Version | What it added |
| --- | --- |
| 1 | Private chats with the owner, buttons, key-value storage |
| 2 | Files: `InputFile` and `api.getFileContent` |
