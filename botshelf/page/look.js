/**
 * What a new bot looks like in Telegram: the robot from the shelf as its picture, and what it does, who helped to create it and where its code
 * is. installer/look.js gives it to the bot.
 */

import { sourceOf } from './catalog.js';
import { LANGUAGES, wordsFor } from './language.js';

/** So many letters may the short description have: https://core.telegram.org/bots/api#setmyshortdescription. The long one has room enough. */
const SHORT = 120;

/**
 * Write the texts for the profile of a bot, in every language that we have. Telegram then shows each visitor the right one.
 *
 * @param {{ id: string, description: string }} bot what its bot.json says
 * @param {string} maker the username of the master bot, without "@"
 * @returns {{ texts: { language: string, description: string, short: string }[], mark: string }} see installer/look.js
 */
export function textsOf({ id, description }, maker) {
  return {
    texts: LANGUAGES.map((language) => {
      const { t } = wordsFor(language);
      const helped = t('Created with the help of @{maker}', { maker });
      const both = `${helped}\n${t('Code: {address}', { address: sourceOf(id) })}`;
      return {
        // The empty text stands for everybody whose language we don't have. They get English.
        language: language === 'en' ? '' : language,
        description: `${t(description)}\n\n${helped}\n${t('The code of this bot: {address}', { address: sourceOf(id) })}`,
        // Only a master bot and a bot with very long names together don't fit. Half an address would be worth nothing, so it is left out then.
        short: both.length <= SHORT ? both : helped,
      };
    }),
    // Every text of ours names the master bot, in every language.
    mark: `@${maker}`,
  };
}
