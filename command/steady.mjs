/**
 * Waits until a new public address on Cloudflare can be relied on.
 *
 * A new address first works in some of Cloudflare's data centres and not yet in others. On 28 December 2026, up to two
 * thirds of the requests still failed after the first good answer, and it took 26 to 30 seconds until all of them worked.
 * So one good answer proves little. This asks ten times at once, again and again, until many answers in a row are good.
 */

/** How many rounds in a row must be perfect. Eight rounds of ten requests take about four seconds. */
const ROUNDS = 8;

/**
 * @param {() => Promise<boolean>} isGood asks the address once. An error counts as a bad answer
 * @param {number} [limitMs] give up after this long
 * @returns {Promise<boolean>} false if the address never became reliable
 */
export async function waitUntilSteady(isGood, limitMs = 120_000) {
  const end = Date.now() + limitMs;
  for (let perfect = 0; perfect < ROUNDS;) {
    if (Date.now() > end) return false;
    const answers = await Promise.all(Array.from({ length: 10 }, () => isGood().catch(() => false)));
    perfect = answers.every(Boolean) ? perfect + 1 : 0; // one bad answer, and we start counting again
    await new Promise((done) => { setTimeout(done, 400); });
  }
  return true;
}
