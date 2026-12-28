/**
 * How the page makes web requests.
 *
 * The installer thinks that it can call everybody directly, as a program on a computer can. A web page can't. So this
 * file takes the installer's requests and sends each one the way that works:
 *
 *   to Telegram      directly, but written as a form
 *   to anywhere else through BotShelf's server, see relay.js
 */

/**
 * @param {string} initData Telegram's proof of who is looking at the page. The server checks it with every call
 * @param {typeof fetch} [send] makes web requests; only tests change it
 */
export function createSend(initData, send = (...call) => fetch(...call)) {
  const proof = { 'X-Telegram-Init-Data': initData };

  /**
   * Ask BotShelf's own server for something, and return its answer.
   * @param {string} name for example "new-bot"
   * @param {object} [question]
   */
  async function ask(name, question = {}) {
    const response = await send(`/api/${name}`, { method: 'POST', headers: proof, body: JSON.stringify(question) });
    const answer = await response.json();
    if (!response.ok) throw new Error(answer.errors[0].message);
    return answer;
  }

  /** Behaves like the browser's own `fetch`, so that the installer can use it. */
  function forInstaller(address, options = {}) {
    const url = new URL(address);
    if (url.hostname === 'api.telegram.org') {
      // For a request with JSON, a browser first asks the other side for permission, and Telegram doesn't answer that
      // question. For a form it doesn't ask, and Telegram accepts forms as well. Lists and yes/no values are written as
      // JSON inside the form, as Telegram wants it.
      const fields = Object.entries(JSON.parse(options.body ?? '{}'))
        .map(([name, value]) => [name, typeof value === 'string' ? value : JSON.stringify(value)]);
      return send(address, { method: 'POST', body: new URLSearchParams(fields) });
    }
    const ours = url.hostname === 'api.cloudflare.com'
      ? `/api/cloudflare${url.pathname.replace('/client/v4', '')}${url.search}`
      : `/api/bot?${new URLSearchParams({ at: address })}`;
    return send(ours, { ...options, headers: { ...options.headers, ...proof } });
  }

  return { ask, forInstaller };
}
