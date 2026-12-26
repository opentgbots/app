# Contributing

Thank you for helping. For anything larger than a small fix, please open an issue first, so that we can agree on it before
you do the work.

## Making a change

You need Node.js 22.15 or newer, and nothing else. There are no packages to install.

1. Make the change, and add a test that fails without it.
2. Run `npm test`.
3. If you changed `installer/` or `shared/`, also run `npm run test:installer` and `npm run test:cloudflare`. They need a
   Cloudflare account that is used for nothing else, and its token in the token file (see
   [docs/INSTALL.md](docs/INSTALL.md)). If you can't run them, say so in the pull request.

## How we write

- Explain the code in comments. Somebody who doesn't know the libraries should be able to follow it.
- People who never code will read the messages. Keep them short, plain and free of technical words.
- `installer/`, `shared/access/`, `shared/adapter/` and `shared/contract/bot-json.js` can't use anything that only Node has.
  They also run on a phone or on Cloudflare.
- Never write a real token, account number or bot name into the repo.

## Licence

Your change gets the licence of the folder it is in, see [LICENSING.md](LICENSING.md). For most of this repo that is
GPL-3.0-or-later together with the app store exception. For the three folders in `shared/` it is MIT.
