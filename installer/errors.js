/**
 * The errors that the installer expects and can explain.
 *
 * `code` is a fixed word, so that the app can show its own, translated text. `message` is plain English and is
 * what the command prints. Neither may ever contain a token.
 *
 * The codes:
 *   offline           Cloudflare or Telegram could not be reached
 *   cloudflare-token  Cloudflare doesn't accept the token, or the token lacks a permission
 *   cloudflare        Cloudflare refused a call for another reason
 *   bot-token         Telegram doesn't accept the bot token
 *   telegram          Telegram refused a call for another reason
 *   bot-in-use        the Telegram bot is already connected to another program
 *   bad-bot           the bot doesn't follow the contract, or Cloudflare can't run its code
 *   answers           an answer to a setup question is missing or doesn't fit
 *   not-installed     there is no such bot in this account, or its install was never finished
 *   older-version     the update would go back to an older version
 *   not-ready         the bot's public address didn't start working in time
 */
export class InstallerError extends Error {
  /**
   * @param {string} code one of the words above
   * @param {string} message what happened and what to do, in plain English
   */
  constructor(code, message) {
    super(message);
    this.name = 'InstallerError';
    this.code = code;
  }
}
