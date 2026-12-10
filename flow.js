// Flow video jobs for the Telegram bot.
//
// Why a queue: the bot runs on a 512 MB free instance and cannot host a browser.
// Flow needs a real signed-in browser session, and that session only lives in
// Instinct's cloud browser. So the bot owns the request and the delivery:
//   1. he presses 🎬 Flow, types a prompt, picks shape + length
//   2. the job is stored in flow_jobs and he gets an immediate acknowledgement
//   3. an Instinct worker drives Flow, downloads the finished clip from the
//      signed flow-content URL, and POSTs it to /api/flow/result with the
//      x-flow-secret header
//   4. this module sends the clip into his chat with sendVideo
const crypto = require('crypto');

module.exports = function registerFlow(app, deps) {
  const { pool, tgApi, tgSend } = deps;
  const SECRET = process.env.FLOW_SECRET || '';
  const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';

  const ready = pool.query(`
    CREATE TABLE IF NOT EXISTS flow_jobs (
      id SERIAL PRIMARY KEY,
      chat_id BIGINT NOT NULL,
      prompt TEXT NOT NULL,
      aspect TEXT NOT NULL DEFAULT '16:9',
      seconds INT NOT NULL DEFAULT 8,
      status TEXT NOT NULL DEFAULT 'pending',
      video_url TEXT,
      error TEXT,
      created_at TIMESTAMPTZ DEFAULT now(),
      claimed_at TIMESTAMPTZ,
      finished_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_flow_jobs_status ON flow_jobs(status, id);
    ALTER TABLE tg_users ADD COLUMN IF NOT EXISTS flow_prompt TEXT;
  `).catch(e => console.error('flow tables', e.message));

  const SHAPE_KB = {
    reply_markup: {
      inline_keyboard: [
        [{ text: '🖥 عريض 16:9 · 8 ث', callback_data: 'flw:16:9:8' }, { text: '📱 طولي 9:16 · 8 ث', callback_data: 'flw:9:16:8' }],
        [{ text: '🖥 عريض 16:9 · 6 ث', callback_data: 'flw:16:9:6' }, { text: '📱 طولي 9:16 · 6 ث', callback_data: 'flw:9:16:6' }],
      ],
    },
  };

  function authed(req) {
    const got = String(req.headers['x-flow-secret'] || '');
    if (!SECRET || got.length !== SECRET.length) return false;
    return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(SECRET));
  }

  async function sendVideoFile(chatId, buf, caption) {
    if (!TOKEN) return { ok: false, error: 'no token' };
    const fd = new FormData();
    fd.append('chat_id', String(chatId));
    fd.append('supports_streaming', 'true');
    if (caption) fd.append('caption', caption);
    fd.append('video', new Blob([buf], { type: 'video/mp4' }), 'flow.mp4');
    const r = await fetch('https://api.telegram.org/bot' + TOKEN + '/sendVideo', { method: 'POST', body: fd });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) console.error('flow sendVideo', r.status, JSON.stringify(j).slice(0, 300));
    return j;
  }

  async function queueDepth() {
    const r = await pool.query("SELECT count(*)::int AS n FROM flow_jobs WHERE status IN ('pending','processing')");
    return r.rows[0].n;
  }

  // ---------- Telegram side ----------
  const hooks = {
    async start(chatId) {
      await ready;
      await pool.query("INSERT INTO tg_users(chat_id,pending) VALUES($1,'flow_prompt') ON CONFLICT (chat_id) DO UPDATE SET pending='flow_prompt'", [chatId]);
      await tgSend(chatId, '🎬 اكتب وصف الفيديو اللي عايزه في رسالة واحدة (عربي عادي)، وأنا أبعته لـ Google Flow وأرجّعلك الفيديو هنا.\nكل فيديو بياخد حوالي دقيقة ونص.');
      return true;
    },

    async message(chatId, said) {
      if (!said) return false;
      await ready;
      if (said === '🎬 Flow' || /^\/flow\b/i.test(said)) return hooks.start(chatId);
      const row = (await pool.query('SELECT pending FROM tg_users WHERE chat_id=$1', [chatId])).rows[0];
      if (row && row.pending === 'flow_prompt') {
        const prompt = String(said).trim().slice(0, 900);
        if (!prompt) return false;
        await pool.query("UPDATE tg_users SET pending=NULL, flow_prompt=$2 WHERE chat_id=$1", [chatId, prompt]);
        await tgSend(chatId, 'اختار شكل الفيديو ومدته:', SHAPE_KB);
        return true;
      }
      return false;
    },

    async callback(chatId, data) {
      if (!data.startsWith('flw:')) return false;
      await ready;
      const [, asp, secs] = data.split(':');
      const aspect = asp === '9:16' ? '9:16' : '16:9';
      const seconds = secs === '6' ? 6 : 8;
      const row = (await pool.query('SELECT flow_prompt FROM tg_users WHERE chat_id=$1', [chatId])).rows[0];
      const prompt = (row && row.flow_prompt) || '';
      if (!prompt) {
        await tgSend(chatId, 'مفيش وصف محفوظ. اضغط 🎬 Flow وابعت الوصف من جديد.');
        return true;
      }
      const ins = await pool.query(
        'INSERT INTO flow_jobs(chat_id,prompt,aspect,seconds) VALUES($1,$2,$3,$4) RETURNING id',
        [chatId, prompt, aspect, seconds]);
      const id = ins.rows[0].id;
      const ahead = await queueDepth();
      console.log('flow job', id, chatId, aspect, seconds);
      await tgSend(chatId, 'بدأت ✅\nالفيديو بياخد حوالي دقيقة ونص، ولو فيه طلبات قبلك بياخد شوية أكتر.\nهيوصلك هنا كفيديو أول ما يخلص — مش محتاج تعمل حاجة.' +
        (ahead > 1 ? '\n(فيه ' + (ahead - 1) + ' طلب قبلك في الطابور)' : ''));
      return true;
    },
  };

  // ---------- Worker API ----------
  app.get('/api/flow/pending', async (req, res) => {
    if (!authed(req)) return res.status(403).json({ error: 'no' });
    await ready;
    const r = await pool.query("SELECT id,chat_id,prompt,aspect,seconds,created_at FROM flow_jobs WHERE status='pending' ORDER BY id LIMIT 5");
    res.json({ jobs: r.rows });
  });

  app.post('/api/flow/claim', async (req, res) => {
    if (!authed(req)) return res.status(403).json({ error: 'no' });
    await ready;
    const id = Number((req.body || {}).id);
    if (!id) return res.status(400).json({ error: 'id' });
    const r = await pool.query("UPDATE flow_jobs SET status='processing', claimed_at=now() WHERE id=$1 AND status='pending' RETURNING id,chat_id,prompt,aspect,seconds", [id]);
    if (!r.rows.length) return res.status(409).json({ error: 'not pending' });
    res.json({ job: r.rows[0] });
  });

  app.post('/api/flow/result', async (req, res) => {
    if (!authed(req)) return res.status(403).json({ error: 'no' });
    await ready;
    const { id, video_url: url, caption } = req.body || {};
    const jid = Number(id);
    if (!jid || !url) return res.status(400).json({ error: 'id and video_url' });
    const job = (await pool.query('SELECT id,chat_id,prompt FROM flow_jobs WHERE id=$1', [jid])).rows[0];
    if (!job) return res.status(404).json({ error: 'no job' });
    try {
      const r = await fetch(url, { redirect: 'follow' });
      if (!r.ok) throw new Error('download ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 20000) throw new Error('too small: ' + buf.length);
      if (buf.length > 45 * 1024 * 1024) throw new Error('too big: ' + buf.length);
      const sent = await sendVideoFile(job.chat_id, buf, (caption || 'فيديو Flow').slice(0, 900));
      if (!sent || !sent.ok) throw new Error('telegram: ' + JSON.stringify(sent).slice(0, 200));
      await pool.query("UPDATE flow_jobs SET status='done', video_url=$2, finished_at=now(), error=NULL WHERE id=$1", [jid, url]);
      console.log('flow delivered', jid, buf.length);
      return res.json({ ok: true, bytes: buf.length });
    } catch (e) {
      await pool.query("UPDATE flow_jobs SET status='failed', error=$2, finished_at=now() WHERE id=$1", [jid, String(e.message).slice(0, 300)]);
      await tgSend(job.chat_id, 'الفيديو اتعمل بس مش عارف أوصّله هنا: ' + String(e.message).slice(0, 200));
      return res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/flow/fail', async (req, res) => {
    if (!authed(req)) return res.status(403).json({ error: 'no' });
    await ready;
    const { id, error } = req.body || {};
    const jid = Number(id);
    if (!jid) return res.status(400).json({ error: 'id' });
    const job = (await pool.query("UPDATE flow_jobs SET status='failed', error=$2, finished_at=now() WHERE id=$1 RETURNING chat_id", [jid, String(error || 'فشل').slice(0, 300)])).rows[0];
    if (job) await tgSend(job.chat_id, 'معلش، الفيديو ده مطلعش: ' + String(error || 'خطأ غير معروف').slice(0, 200) + '\nجرب تاني بعد شوية أو غيّر الوصف.');
    res.json({ ok: true });
  });

  // enqueue without Telegram (admin/worker helper: lets a request be queued and acknowledged)
  app.post('/api/flow/enqueue', async (req, res) => {
    if (!authed(req)) return res.status(403).json({ error: 'no' });
    await ready;
    const { chat_id: chatId, prompt, aspect, seconds } = req.body || {};
    if (!chatId || !prompt) return res.status(400).json({ error: 'chat_id and prompt' });
    const asp = aspect === '9:16' ? '9:16' : '16:9';
    const secs = Number(seconds) === 6 ? 6 : 8;
    const ins = await pool.query('INSERT INTO flow_jobs(chat_id,prompt,aspect,seconds) VALUES($1,$2,$3,$4) RETURNING id', [chatId, String(prompt).slice(0, 900), asp, secs]);
    await tgSend(chatId, 'بدأت ✅\nالفيديو بياخد حوالي دقيقة ونص، وهيوصلك هنا كفيديو أول ما يخلص.');
    res.json({ job: { id: ins.rows[0].id, chat_id: chatId, aspect: asp, seconds: secs } });
  });

  app.get('/api/flow/jobs', async (req, res) => {
    if (!authed(req)) return res.status(403).json({ error: 'no' });
    await ready;
    const r = await pool.query('SELECT id,chat_id,status,aspect,seconds,left(prompt,60) AS prompt,error,created_at,finished_at FROM flow_jobs ORDER BY id DESC LIMIT 20');
    res.json({ jobs: r.rows });
  });

  console.log('flow module ready', SECRET ? '(secret set)' : '(NO SECRET - worker API disabled)');
  return hooks;
};
