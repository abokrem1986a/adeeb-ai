'use strict';
const { scrubSecrets } = require('./security');

/**
 * Telegram long-polling bridge for running Adeeb AI locally on Windows
 * without needing Render, a public domain, or a credit card.
 */
async function startTelegramPolling({ token, secretToken, localPort = 3000 }) {
  if (!token) return;
  const baseApi = `https://api.telegram.org/bot${token}`;

  try {
    await fetch(`${baseApi}/deleteWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ drop_pending_updates: false }),
      signal: AbortSignal.timeout(10000),
    });
    console.log('[TG-Polling] Webhook cleared; starting local getUpdates loop...');
  } catch (e) {
    console.error('[TG-Polling] deleteWebhook warning:', scrubSecrets(e.message));
  }

  let offset = 0;
  while (true) {
    try {
      const resp = await fetch(`${baseApi}/getUpdates?offset=${offset}&timeout=25`, {
        signal: AbortSignal.timeout(35000),
      });
      const data = await resp.json().catch(() => ({}));
      if (data && data.ok && Array.isArray(data.result)) {
        for (const upd of data.result) {
          offset = Math.max(offset, upd.update_id + 1);
          await fetch(`http://127.0.0.1:${localPort}/tg-webhook`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-telegram-bot-api-secret-token': secretToken || '',
            },
            body: JSON.stringify(upd),
            signal: AbortSignal.timeout(15000),
          }).catch(err => console.error('[TG-Polling] local dispatch:', scrubSecrets(err.message)));
        }
      }
    } catch (err) {
      console.error('[TG-Polling] poll error:', scrubSecrets(err.message));
      await new Promise(r => setTimeout(r, 3000));
    }
  }
}

module.exports = { startTelegramPolling };
