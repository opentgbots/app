/**
 * The cleanup program. At removal it takes the place of the bot, keeps the bot's token, and tells Telegram
 * to stop sending messages. This is needed because the phone forgot the token after the install.
 */

export default {
  async fetch(request, env) {
    // Only the installer knows CLEANUP_CODE, so nobody else can disconnect the bot.
    if (request.method !== 'POST' || request.headers.get('X-Cleanup-Code') !== env.CLEANUP_CODE) {
      return new Response('cleanup: refused', { status: 403 });
    }
    // https://core.telegram.org/bots/api#deletewebhook
    const response = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/deleteWebhook`, { method: 'POST' });
    const answer = await response.json();
    return Response.json({ disconnected: answer.ok === true, reason: answer.description });
  },
};
