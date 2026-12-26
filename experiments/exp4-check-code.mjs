/**
 * Experiment 4: read the installed code back from Cloudflare and compare it with the files in this repo.
 *
 * This is what "Check code" in the app will do: prove that the bot running in someone's account is exactly
 * the published one. It only reads. The bot must be installed first (exp1b-bot.mjs install).
 *
 * References:
 *   https://developers.cloudflare.com/api/workers/deployments/methods/list/
 *   https://developers.cloudflare.com/api/workers/versions/methods/get/
 *
 * Usage: node experiments/exp4-check-code.mjs v1      (or v2, after the update)
 */

import { cloudflare } from './lib/cloudflare.mjs';
import { differences, packageBot } from './lib/package.mjs';
import { say, token } from './lib/tokens.mjs';
import { workers } from './lib/workers.mjs';

const NAME = 'otb-exp-hello';
const version = process.argv[2];
if (!['v1', 'v2'].includes(version)) throw new Error('Say which version should be installed: v1 or v2');

const cf = cloudflare();
const account = await cf.accountId();
const w = workers(cf, account);

let failures = 0;
function check(what, passed, detail = '') {
  if (!passed) failures += 1;
  say(`${passed ? 'ok  ' : 'FAIL'}  ${what}${passed ? '' : `  -> ${detail}`}`);
}

// The version uploaded last isn't always the one that runs. A "deployment" says which version gets the
// traffic; the newest deployment comes first in the list.
const { deployments } = await cf.call('GET', `/accounts/${account}/workers/scripts/${NAME}/deployments`);
const running = deployments[0].versions;
check('exactly one version gets all the traffic', running.length === 1 && running[0].percentage === 100, JSON.stringify(running));

const installed = await w.readVersion(NAME, running[0].version_id);
const expected = packageBot(version);
say(`      modules read back: ${installed.modules.map((m) => m.name).join(', ')}`);

const same = differences(expected, installed.modules);
check(`the running code is identical to ${version} in this repo, byte for byte`, same.length === 0, same.join('; '));
check('the start module is ours', installed.main_module === 'start.js', installed.main_module);

// A check that never complains proves nothing, so make sure that it notices changes.
const oneLetter = { ...expected, 'shared/access.js': expected['shared/access.js'].replace('stranger', 'strangeR') };
check('one changed letter is noticed', differences(oneLetter, installed.modules).join() === 'changed: shared/access.js');
const { 'tgcloud/lib/words.js': _, ...oneLess } = expected;
check('an extra module is noticed', differences(oneLess, installed.modules).join() === 'extra: tgcloud/lib/words.js');
const other = differences(packageBot(version === 'v1' ? 'v2' : 'v1'), installed.modules);
check('the other version of the bot is noticed', other.length > 0);
say(`      differences from the other version: ${other.join('; ')}`);

// The answer also lists the connections. The secrets must be named there without their values.
const answer = JSON.stringify(installed);
say(`      connections: ${installed.bindings.map((b) => `${b.name} (${b.type})`).join(', ')}`);
check('the bot token is not in the answer', !answer.includes(token('TELEGRAM_BOT_TOKEN')));
check('no secret comes with a value', installed.bindings.filter((b) => b.type === 'secret_text').every((b) => !b.text));

say(failures ? `\n${failures} FAILED` : '\nAll passed');
process.exitCode = failures ? 1 : 0;
