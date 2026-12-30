/**
 * Gives a new Telegram bot its look: the picture and the two texts that people see in Telegram.
 *
 *   The description is in the middle of the empty chat, before somebody presses "Start". Telegram allows 512 characters.
 *   The short description is on the bot's profile page, and beside the link when somebody shares the bot. Telegram allows 120.
 *
 * All of it is decoration. So nothing here may stop an install: whatever fails is left out, and the bot works all the same.
 *
 * Only the bot token can change the look, and it is there only during an install. An update can't do this.
 *
 * References:
 *   https://core.telegram.org/bots/api#setmyprofilephoto
 *   https://core.telegram.org/bots/api#setmydescription
 *   https://core.telegram.org/bots/api#setmyshortdescription
 */

/**
 * @typedef {object} Look
 * @property {Blob | null} picture a JPG file
 * @property {{ language: string, description: string, short: string }[]} texts one entry for each language. An empty text as `language` means:
 *   for everybody whose language isn't in the list
 * @property {string} mark something that is in every description of ours. By that we recognise our own text, see below
 */

/**
 * Give a bot its look, but never replace anything that its owner has chosen.
 *
 * The owner may have used the bot before, or may have changed it in BotFather. So we set the picture only if there is none, and the texts
 * only if there are none or if they are our own. Our own ones may be outdated: the same Telegram bot can get a different bot from the shelf.
 *
 * @param {ReturnType<import('./telegram.js').createTelegram>} telegram
 * @param {number} id the bot's own number
 * @param {Look} look
 */
export async function giveLook(telegram, id, { picture, texts, mark }) {
  /** Set all texts of one kind. `get`, `set` and `field` are Telegram's names for it. */
  async function write(get, set, field, textOf) {
    const present = (await telegram[get]({}))[field];
    if (present !== '' && !present.includes(mark)) return;
    for (const one of texts) {
      const language = one.language ? { language_code: one.language } : {};
      // Telegram allows only few changes of these texts in a short time. So a repeated install doesn't set them once more.
      if ((await telegram[get](language))[field] !== textOf(one)) await telegram[set]({ [field]: textOf(one), ...language });
    }
  }
  /** Set the picture. Telegram gives a list of all pictures that the bot has. We need only their number. */
  async function paint() {
    if (picture && (await telegram.getUserProfilePhotos({ user_id: id, limit: 1 })).total_count === 0) await telegram.setMyProfilePhoto(picture);
  }
  // The three don't depend on each other, so they run at the same time. "allSettled" waits for all of them and never fails.
  await Promise.allSettled([
    write('getMyDescription', 'setMyDescription', 'description', ({ description }) => description),
    write('getMyShortDescription', 'setMyShortDescription', 'short_description', ({ short }) => short),
    paint(),
  ]);
}
