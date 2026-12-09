// Telegram bot front door for adeeb-ai.
// Same logic as the WhatsApp path: agents menu, per-user history, memory, images, files, voice.
const TG_API = 'https://api.telegram.org/bot';

const ORDER = ['assistant', 'researcher', 'writer', 'apphelper'];
const MAX_INLINE = 18 * 1024 * 1024; // Telegram bot download cap is 20 MB

module.exports = function register(app, deps) {
  const { pool, callGemini, AGENTS, BRAND } = deps;
  const TOKEN = process.env.TELEGRAM_BOT_TOKEN || process.env.TG_TOKEN || '';
  const SECRET = process.env.TG_SECRET || '';
  const BASE_URL = (process.env.TG_WEBHOOK_URL || process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
  const WEBHOOK_PATH = '/tg-webhook';

  async function ensureTables() {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS tg_users (
        chat_id BIGINT PRIMARY KEY, name TEXT, agent TEXT DEFAULT 'assistant',
        blocked BOOLEAN DEFAULT FALSE, created_at TIMESTAMPTZ DEFAULT now(), last_seen TIMESTAMPTZ DEFAULT now());
      CREATE TABLE IF NOT EXISTS tg_messages (
        id SERIAL PRIMARY KEY, chat_id BIGINT NOT NULL, role TEXT NOT NULL,
        content TEXT NOT NULL, msgid TEXT UNIQUE, created_at TIMESTAMPTZ DEFAULT now());
      CREATE TABLE IF NOT EXISTS tg_memory (
        chat_id BIGINT PRIMARY KEY, facts TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ DEFAULT now());
      CREATE INDEX IF NOT EXISTS idx_tg_chat ON tg_messages(chat_id, id);
    `);
  }

  const ready = ensureTables().catch(e => console.error('tg tables', e.message));

  async function api(method, payload) {
    const r = await fetch(TG_API + TOKEN + '/' + method, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload || {}),
    });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) console.error('tg api', method, r.status, JSON.stringify(j).slice(0, 300));
    return j;
  }

  async function send(chatId, text) {
    const t = String(text || '').trim() || '...';
    for (let i = 0; i < t.length; i += 3900) {
      await api('sendMessage', { chat_id: chatId, text: t.slice(i, i + 3900), disable_web_page_preview: true });
    }
  }

  function menu() {
    return 'أهلا بيك في *' + BRAND + '* 👋\nاختار المساعد برقمه:\n' +
      ORDER.map((k, i) => (i + 1) + '. ' + AGENTS[k].icon + ' ' + AGENTS[k].name + ' - ' + AGENTS[k].desc).join('\n') +
      '\n\nاكتب *جديد* عشان تبدأ محادثة من الصفر، و*قائمة* عشان ترجع للقايمة دي.\nوممكن تبعت صورة أو ملف أو رسالة صوتية.';
  }

  const limitMap = new Map();
  function limited(key, max, windowMs) {
    const now = Date.now(), arr = (limitMap.get(key) || []).filter(t => now - t < windowMs);
    if (arr.length >= max) { limitMap.set(key, arr); return true; }
    arr.push(now); limitMap.set(key, arr); return false;
  }

  async function getMemory(chatId) {
    const r = await pool.query('SELECT facts FROM tg_memory WHERE chat_id=$1', [chatId]);
    return (r.rows[0] && r.rows[0].facts) || '';
  }

  async function refreshMemory(chatId) {
    const rows = (await pool.query(
      'SELECT role,content FROM (SELECT id,role,content FROM tg_messages WHERE chat_id=$1 ORDER BY id DESC LIMIT 40) t ORDER BY id',
      [chatId])).rows;
    if (rows.length < 6) return;
    const cur = await getMemory(chatId);
    const prompt = 'المحادثات دي بين المستخدم والمساعد:\n' +
      rows.map(r => (r.role === 'user' ? 'المستخدم: ' : 'المساعد: ') + String(r.content).slice(0, 500)).join('\n') +
      '\n\nالحقائق المعروفة عن المستخدم حالياً:\n' + (cur || '(لا شيء)') +
      '\n\nحدّث قائمة الحقائق الثابتة عن المستخدم (اسمه، شغله، مدينته، اهتماماته، طلباته المتكررة). اكتب 12 نقطة كحد أقصى، كل نقطة في سطر يبدأ بـ "- "، بالعربية، من غير أي كلام إضافي.';
    const out = await callGemini('أنت بتستخرج حقائق ثابتة عن المستخدم فقط، ومفيش تخمين.', [{ role: 'user', content: prompt }]);
    await pool.query(
      'INSERT INTO tg_memory(chat_id,facts,updated_at) VALUES($1,$2,now()) ON CONFLICT (chat_id) DO UPDATE SET facts=$2, updated_at=now()',
      [chatId, String(out).slice(0, 4000)]);
  }

  async function downloadFile(fileId) {
    const info = await api('getFile', { file_id: fileId });
    if (!info.ok) throw new Error('NO_FILE');
    const url = 'https://api.telegram.org/file/bot' + TOKEN + '/' + info.result.file_path;
    const r = await fetch(url);
    if (!r.ok) throw new Error('DL_' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_INLINE) throw new Error('TOO_BIG');
    return buf;
  }

  function attachFor(mime, buf) {
    return { mime, data: buf.toString('base64') };
  }

  async function ask(chatId, agent, text, attach) {
    const hist = (await pool.query(
      'SELECT role,content FROM (SELECT id,role,content FROM tg_messages WHERE chat_id=$1 ORDER BY id DESC LIMIT 20) t ORDER BY id',
      [chatId])).rows;
    const mem = await getMemory(chatId);
    let sys = AGENTS[agent].sys + ' الرد هيتبعت على تيليجرام: اكتب نص عادي قصير نسبيا، وممكن تستخدم *نجمة* للخط العريض.';
    if (mem) sys += '\n\nحقائق ثابتة عن المستخدم من محادثات سابقة (استخدمها لما تكون مناسبة، من غير ما تكررها كل رد):\n' + mem;
    const history = hist.concat([{ role: 'user', content: text }]);
    const reply = await callGemini(sys, history, attach);
    await pool.query('INSERT INTO tg_messages(chat_id,role,content) VALUES($1,$2,$3)', [chatId, 'assistant', reply]);
    await send(chatId, reply);
  }

  async function onMessage(msg) {
    const chatId = msg.chat.id;
    const name = [msg.from && msg.from.first_name, msg.from && msg.from.last_name].filter(Boolean).join(' ').slice(0, 80) || null;
    const msgid = String(msg.message_id) + ':' + chatId;
    const ins = await pool.query(
      'INSERT INTO tg_messages(chat_id,role,content,msgid) VALUES($1,$2,$3,$4) ON CONFLICT (msgid) DO NOTHING RETURNING id',
      [chatId, 'user', msg.text || msg.caption || ('[' + Object.keys(msg).find(k => ['photo', 'voice', 'audio', 'document', 'video'].includes(k)) + ']'), msgid]);
    if (!ins.rows[0]) return;
    await pool.query(
      'INSERT INTO tg_users(chat_id,name) VALUES($1,$2) ON CONFLICT (chat_id) DO UPDATE SET last_seen=now(), name=COALESCE(EXCLUDED.name, tg_users.name)',
      [chatId, name]);
    const u = (await pool.query('SELECT agent,blocked FROM tg_users WHERE chat_id=$1', [chatId])).rows[0] || {};
    if (u.blocked) return;
    const agent = u.agent || 'assistant';

    const text = (msg.text || '').trim();
    if (text) {
      const low = text.toLowerCase();
      if (/^\/start\b|^\/menu\b|^(قائمة|القائمة|menu|start|hi|hello|مرحبا|السلام عليكم)$/i.test(text)) return send(chatId, menu());
      const digits = text.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
      const n = parseInt(digits, 10);
      if (String(n) === digits && n >= 1 && n <= ORDER.length) {
        const k = ORDER[n - 1];
        await pool.query('UPDATE tg_users SET agent=$2 WHERE chat_id=$1', [chatId, k]);
        await pool.query('DELETE FROM tg_messages WHERE chat_id=$1', [chatId]);
        return send(chatId, AGENTS[k].icon + ' *' + AGENTS[k].name + '* جاهز. اكتب طلبك.');
      }
      if (/^(جديد|new)$/i.test(text)) {
        await pool.query('DELETE FROM tg_messages WHERE chat_id=$1', [chatId]);
        return send(chatId, 'بدأنا محادثة جديدة. اكتب طلبك.');
      }
      if (limited('tg' + chatId, 20, 60e3)) return send(chatId, 'براحة شوية، جرب بعد دقيقة.');
      try { await ask(chatId, agent, text, null); }
      catch (e) { console.error('tg gemini', e.status, e.message); await send(chatId, e.status === 429 ? 'الخدمة وصلت للحد المسموح دلوقتي. جرب بعد شوية.' : 'حصلت مشكلة مؤقتة. جرب تاني.'); }
      if (Math.random() < 0.15) refreshMemory(chatId).catch(() => {});
      return;
    }

    // media
    let fileId = null, mime = null, fallback = null;
    if (msg.photo && msg.photo.length) { fileId = msg.photo[msg.photo.length - 1].file_id; mime = 'image/jpeg'; fallback = 'شوف الصورة دي وقولي رأيك فيها بالتفصيل.'; }
    else if (msg.voice) { fileId = msg.voice.file_id; mime = msg.voice.mime_type || 'audio/ogg'; fallback = 'اسمع الرسالة الصوتية دي ورد عليّ على اللي فيها.'; }
    else if (msg.audio) { fileId = msg.audio.file_id; mime = msg.audio.mime_type || 'audio/mpeg'; fallback = 'اسمع الصوت ده ورد عليّ على اللي فيه.'; }
    else if (msg.document) {
      fileId = msg.document.file_id;
      mime = msg.document.mime_type || 'application/octet-stream';
      fallback = 'اقرأ الملف ده ولخصه ورد على اللي فيه.';
    }
    if (!fileId) return send(chatId, 'مش بقدر أستقبل النوع ده حاليا. ابعت نص، أو صورة، أو ملف، أو رسالة صوتية.');
    if (!/^(image\/|audio\/|application\/pdf|text\/)/.test(mime)) return send(chatId, 'الملف ده نوعه مش مدعوم حاليا (' + mime + '). ابعت PDF أو صورة أو نص.');

    if (limited('tg' + chatId, 20, 60e3)) return send(chatId, 'براحة شوية، جرب بعد دقيقة.');
    let buf;
    try { buf = await downloadFile(fileId); }
    catch (e) {
      if (e.message === 'TOO_BIG') return send(chatId, 'الملف كبير جدا عليّ (الحد 20 ميجا). ابعت نسخة أصغر.');
      console.error('tg dl', e.message);
      return send(chatId, 'مقدرتش أحمّل الملف. جرب تبعته تاني.');
    }
    const caption = (msg.caption || '').trim();
    const prompt = caption || fallback;
    try {
      if (/^text\//.test(mime)) await ask(chatId, agent, prompt + '\n\nمحتوى الملف:\n' + buf.toString('utf8').slice(0, 100000), null);
      else await ask(chatId, agent, prompt, attachFor(mime, buf));
    } catch (e) {
      console.error('tg gemini media', e.status, e.message);
      await send(chatId, e.status === 429 ? 'الخدمة وصلت للحد المسموح دلوقتي. جرب بعد شوية.' : 'حصلت مشكلة في معالجة الملف. جرب تاني.');
    }
  }

  function handleUpdate(req, res) {
    res.sendStatus(200);
    const upd = req.body || {};
    const msg = upd.message || upd.edited_message || (upd.callback_query && upd.callback_query.message);
    if (!msg || !msg.chat) return;
    ready.then(() => onMessage(msg)).catch(e => console.error('tg handle', e.message));
  }

  // Path-secret route (works with a manually set webhook URL).
  app.post('/tg/:secret', (req, res) => {
    if (!SECRET || req.params.secret !== SECRET) return res.sendStatus(403);
    handleUpdate(req, res);
  });

  // Standard Telegram webhook route, guarded by the secret header Telegram sends.
  app.post(WEBHOOK_PATH, (req, res) => {
    const got = req.get('x-telegram-bot-api-secret-token') || '';
    if (!SECRET || got !== SECRET) return res.sendStatus(403);
    handleUpdate(req, res);
  });

  app.get('/tg/health', (req, res) => res.json({
    ok: true, token: Boolean(TOKEN), secret: Boolean(SECRET), webhook: Boolean(BASE_URL), path: WEBHOOK_PATH,
  }));

  function setupTelegramWebhook() {
    const url = BASE_URL + WEBHOOK_PATH;
    return api('setWebhook', {
      url,
      secret_token: SECRET,
      allowed_updates: ['message', 'edited_message'],
      drop_pending_updates: false,
    }).then(j => { if (j && j.ok) console.log('tg webhook set', url); })
      .catch(e => console.error('tg setWebhook', e.message));
  }

  if (TOKEN && BASE_URL && SECRET) {
    ready.then(setupTelegramWebhook);
  } else {
    console.log('tg disabled (missing TELEGRAM_BOT_TOKEN|TG_TOKEN / TG_SECRET / TG_WEBHOOK_URL|PUBLIC_URL)');
  }
};
