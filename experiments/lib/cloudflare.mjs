/**
 * All calls to Cloudflare go through this one small module, so that a change on their side is fixed in one
 * place. Reference: https://developers.cloudflare.com/api/
 */

import { hide, redact, token } from './tokens.mjs';

const API = 'https://api.cloudflare.com/client/v4';

/** An error answer from Cloudflare, with its error codes kept so callers can react to a specific one. */
export class CloudflareError extends Error {
  /**
   * @param {string} call which call failed, for example "PUT /accounts/…/workers/subdomain"
   * @param {number} status the HTTP status, for example 403
   * @param {{ code: number, message: string }[]} errors Cloudflare's own list of errors
   */
  constructor(call, status, errors) {
    const list = errors.map((e) => `${e.code}: ${e.message}`).join('; ') || 'no details given';
    super(redact(`Cloudflare refused ${call} with status ${status} (${list})`));
    this.status = status;
    this.codes = errors.map((e) => e.code);
  }
}

/**
 * Make a set of functions that call Cloudflare with one particular token.
 *
 * @param {string} tokenName which token from the secrets file to use
 */
export function cloudflare(tokenName = 'CLOUDFLARE_ACCOUNT_TOKEN') {
  const bearer = token(tokenName);

  /**
   * Make one call.
   *
   * @param {string} method 'GET', 'POST', 'PUT', 'PATCH' or 'DELETE'
   * @param {string} path the part after /client/v4
   * @param {object} [body] data to send, as JSON
   * @returns {Promise<any>} the `result` part of the answer
   */
  async function call(method, path, body) {
    const response = await fetch(API + path, {
      method,
      headers: {
        // "Bearer" means: whoever carries this token may act. That's why it must stay secret.
        Authorization: `Bearer ${bearer}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    // Every Cloudflare answer has the same shape: { success, result, errors, messages }. If something in
    // between answers with a web page instead, reading it as JSON fails and we fall back to an empty answer.
    const answer = await response.json().catch(() => ({}));
    if (!response.ok || answer.success === false) {
      throw new CloudflareError(`${method} ${path}`, response.status, answer.errors ?? []);
    }
    return answer.result;
  }

  /**
   * Find the account number, which almost every call needs in its address. The person installing a bot
   * shouldn't have to look it up, so we ask Cloudflare which accounts this token can see.
   *
   * @returns {Promise<string>}
   */
  async function accountId() {
    const typedIn = token('CLOUDFLARE_ACCOUNT_ID', { optional: true });
    if (typedIn) return typedIn;
    const accounts = await call('GET', '/accounts');
    if (accounts.length !== 1) {
      throw new Error(`Expected this token to see exactly one account, but it sees ${accounts.length}.`);
    }
    hide(accounts[0].id, 'account number');
    // An account's name usually contains its owner's e-mail address, so it is hidden as well.
    hide(accounts[0].name, 'account name');
    return accounts[0].id;
  }

  return { call, accountId };
}
