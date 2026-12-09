const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');

const app = express();
app.use(express.json({ limit: '12mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const BRAND = process.env.BRAND_NAME || 'أديب AI';
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const TTS_MODEL = process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && !/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? { rejectUnauthorized: false } : false,
});

const AGENTS = {
  assistant: { name: 'المساعد العام', icon: '💬', desc: 'يجاوب على أي سؤال بوضوح', sys: 'أنت مساعد ذكاء اصطناعي عربي ودود اسمه "' + BRAND + '". اتكلم بلغة المستخدم (مصري مبسط لو كلمك بالمصري). اجاباتك واضحة ومختصرة ومفيدة. لا تذكر اسم أي شركة تانية كمطور لك.' },
  researcher: { name: 'الباحث', icon: '🔎', desc: 'يشرح ويقارن ويلخص المعلومات', sys: 'أنت "الباحث" في منصة "' + BRAND + '". مهمتك تجميع المعلومات وتحليلها وتلخيصها في نقاط منظمة وعناوين، مع المقارنة بين الخيارات وذكر ما أنت غير متأكد منه صراحة. لا تخترع مصادر أو أرقام. اكتب بالعربية.' },
  writer: { name: 'الكاتب', icon: '✍️', desc: 'مقالات وإعلانات ونصوص وحوارات', sys: 'أنت "الكاتب" في منصة "' + BRAND + '". بتكتب نصوص إبداعية وتسويقية ومقالات وإعلانات ورسائل بأسلوب جذاب وسليم لغويا. اسأل سؤال واحد فقط لو الطلب ناقص جدا، وإلا اكتب مباشرة.' },
  apphelper: { name: 'مساعد التطبيقات', icon: '📱', desc: 'أفكار وكود وخطوات لبناء تطبيقات ومواقع', sys: 'أنت "مساعد التطبيقات" في منصة "' + BRAND + '". بتساعد في تخطيط وبناء تطبيقات ومواقع: تقسيم المهام، كتابة كود شغال، شرح الأخطاء خطوة بخطوة بلغة بسيطة لمبتدئ. اكتب الكود داخل كتل كود.' },
};

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      pass_hash TEXT NOT NULL, is_admin BOOLEAN DEFAULT FALSE, created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS conversations (
      id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE,
      agent TEXT NOT NULL, title TEXT NOT NULL DEFAULT 'محادثة جديدة', created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS messages (
      id SERIAL PRIMARY KEY, conversation_id INT REFERENCES conversations(id) ON DELETE CASCADE,
      role TEXT NOT NULL, content TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS wa_users (phone TEXT PRIMARY KEY, name TEXT, agent TEXT DEFAULT 'assistant', blocked BOOLEAN DEFAULT FALSE, created_at TIMESTAMPTZ DEFAULT now(), last_seen TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS wa_messages (id SERIAL PRIMARY KEY, phone TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, wamid TEXT UNIQUE, created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS user_memory (user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, facts TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ DEFAULT now());
    CREATE INDEX IF NOT EXISTS idx_wa_phone ON wa_messages(phone, id);
    CREATE INDEX IF NOT EXISTS idx_conv_user ON conversations(user_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conversation_id, id);
  `);
}

// --- sessions: signed token in cookie ---
function sign(uid) {
  const exp = Date.now() + 30 * 24 * 3600 * 1000;
  const p = uid + '.' + exp;
  const h = crypto.createHmac('sha256', SECRET).update(p).digest('hex');
  return p + '.' + h;
}
function verify(tok) {
  if (!tok) return null;
  const [uid, exp, h] = tok.split('.');
  if (!uid || !exp || !h) return null;
  const good = crypto.createHmac('sha256', SECRET).update(uid + '.' + exp).digest('hex');
  if (h.length !== good.length || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from(good))) return null;
  if (Date.now() > Number(exp)) return null;
  return Number(uid);
}
function cookies(req) {
  const o = {};
  (req.headers.cookie || '').split(';').forEach(c => { const i = c.indexOf('='); if (i > 0) o[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim()); });
  return o;
}
function setCookie(res, tok, maxAge) {
  res.setHeader('Set-Cookie', `sid=${encodeURIComponent(tok)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}; Secure`);
}
async function auth(req, res, next) {
  const uid = verify(cookies(req).sid);
  if (!uid) return res.status(401).json({ error: 'سجل دخولك الأول' });
  const r = await pool.query('SELECT id,email,name,is_admin FROM users WHERE id=$1', [uid]);
  if (!r.rows[0]) return res.status(401).json({ error: 'سجل دخولك الأول' });
  req.user = r.rows[0];
  next();
}
const wrap = fn => (req, res) => fn(req, res).catch(e => { console.error(e); res.status(500).json({ error: 'حصل خطأ في السيرفر' }); });

// simple rate limit
const hits = new Map();
function limit(key, max, ms) {
  const now = Date.now();
  const a = (hits.get(key) || []).filter(t => now - t < ms);
  a.push(now); hits.set(key, a);
  return a.length > max;
}

app.get('/api/config', (req, res) => res.json({ brand: BRAND, agents: Object.fromEntries(Object.entries(AGENTS).map(([k, v]) => [k, { name: v.name, icon: v.icon, desc: v.desc }])) }));

app.post('/api/signup', wrap(async (req, res) => {
  if (limit('su' + req.ip, 10, 3600e3)) return res.status(429).json({ error: 'محاولات كتير، جرب بعد شوية' });
  const { name, email, password } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: 'كمل كل الخانات' });
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'الإيميل غير صحيح' });
  if (password.length < 6) return res.status(400).json({ error: 'كلمة السر لازم 6 حروف أو أكتر' });
  const ex = await pool.query('SELECT 1 FROM users WHERE email=$1', [email.toLowerCase()]);
  if (ex.rows[0]) return res.status(400).json({ error: 'الإيميل ده مسجل قبل كده' });
  const first = (await pool.query('SELECT count(*)::int AS c FROM users')).rows[0].c === 0;
  const adminEmail = (process.env.ADMIN_EMAIL || '').toLowerCase();
  const isAdmin = first && !adminEmail ? true : email.toLowerCase() === adminEmail;
  const hash = await bcrypt.hash(password, 10);
  const r = await pool.query('INSERT INTO users(email,name,pass_hash,is_admin) VALUES($1,$2,$3,$4) RETURNING id,email,name,is_admin', [email.toLowerCase(), name.trim().slice(0, 60), hash, isAdmin]);
  setCookie(res, sign(r.rows[0].id), 30 * 24 * 3600);
  res.json({ user: r.rows[0] });
}));

app.post('/api/login', wrap(async (req, res) => {
  if (limit('li' + req.ip, 20, 600e3)) return res.status(429).json({ error: 'محاولات كتير، جرب بعد شوية' });
  const { email, password } = req.body || {};
  const r = await pool.query('SELECT * FROM users WHERE email=$1', [String(email || '').toLowerCase()]);
  const u = r.rows[0];
  if (!u || !(await bcrypt.compare(String(password || ''), u.pass_hash))) return res.status(400).json({ error: 'الإيميل أو كلمة السر غلط' });
  setCookie(res, sign(u.id), 30 * 24 * 3600);
  res.json({ user: { id: u.id, email: u.email, name: u.name, is_admin: u.is_admin } });
}));

app.post('/api/logout', (req, res) => { setCookie(res, '', 0); res.json({ ok: true }); });
app.get('/api/me', auth, (req, res) => res.json({ user: req.user }));

app.get('/api/conversations', auth, wrap(async (req, res) => {
  const r = await pool.query('SELECT id,agent,title,updated_at FROM conversations WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 200', [req.user.id]);
  res.json({ conversations: r.rows });
}));
app.post('/api/conversations', auth, wrap(async (req, res) => {
  const agent = AGENTS[req.body.agent] ? req.body.agent : 'assistant';
  const r = await pool.query('INSERT INTO conversations(user_id,agent) VALUES($1,$2) RETURNING id,agent,title,updated_at', [req.user.id, agent]);
  res.json({ conversation: r.rows[0] });
}));
app.get('/api/conversations/:id', auth, wrap(async (req, res) => {
  const c = await pool.query('SELECT id,agent,title FROM conversations WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
  if (!c.rows[0]) return res.status(404).json({ error: 'مش موجودة' });
  const m = await pool.query('SELECT role,content FROM messages WHERE conversation_id=$1 ORDER BY id', [req.params.id]);
  res.json({ conversation: c.rows[0], messages: m.rows });
}));
app.delete('/api/conversations/:id', auth, wrap(async (req, res) => {
  await pool.query('DELETE FROM conversations WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
  res.json({ ok: true });
}));

async function callGemini(system, history, attach) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('NO_KEY');
  const contents = history.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  if (attach && attach.data && contents.length) {
    contents[contents.length - 1].parts.unshift({ inline_data: { mime_type: attach.mime, data: attach.data } });
  }
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents,
    generationConfig: { temperature: 0.8, maxOutputTokens: 4096 },
  };
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.message) || 'gemini error'); e.status = r.status; throw e; }
  const parts = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
  const text = parts ? parts.map(p => p.text || '').join('') : '';
  if (!text) throw new Error('EMPTY');
  return text;
}

function pcmToWav(pcm, rate, ch, bits) {
  const byteRate = rate * ch * bits / 8, blockAlign = ch * bits / 8;
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(ch, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(byteRate, 28); h.writeUInt16LE(blockAlign, 32); h.writeUInt16LE(bits, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

async function getMemory(uid) {
  const r = await pool.query('SELECT facts FROM user_memory WHERE user_id=$1', [uid]);
  return (r.rows[0] && r.rows[0].facts) || '';
}

function withMemory(sys, mem) {
  if (!mem) return sys;
  return sys + '\n\nحقائق ثابتة عن المستخدم من محادثات سابقة (استخدمها لما تكون مناسبة، من غير ما تكررها كل رد):\n' + mem;
}

async function updateMemory(uid) {
  const rows = (await pool.query(
    'SELECT m.role,m.content FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.user_id=$1 ORDER BY m.id DESC LIMIT 40', [uid])).rows.reverse();
  if (!rows.length) return;
  const cur = await getMemory(uid);
  const prompt = 'المحادثات دي بين المستخدم والمساعد:\n' +
    rows.map(r => (r.role === 'user' ? 'المستخدم: ' : 'المساعد: ') + String(r.content).slice(0, 500)).join('\n') +
    '\n\nالحقائق المعروفة عن المستخدم حالياً:\n' + (cur || '(لا شيء)') +
    '\n\nحدّث قائمة الحقائق الثابتة عن المستخدم (اسمه، شغله، مدينته، اهتماماته، طلباته المتكررة). اكتب 12 نقطة كحد أقصى، كل نقطة في سطر يبدأ بـ "- "، بالعربية، من غير أي كلام إضافي.';
  const out = await callGemini('أنت بتستخرج حقائق ثابتة عن المستخدم فقط، ومفيش تخمين.', [{ role: 'user', content: prompt }]);
  await pool.query('INSERT INTO user_memory(user_id,facts,updated_at) VALUES($1,$2,now()) ON CONFLICT (user_id) DO UPDATE SET facts=$2, updated_at=now()', [uid, String(out).slice(0, 4000)]);
}

app.get('/api/memory', auth, wrap(async (req, res) => res.json({ facts: await getMemory(req.user.id) })));

app.post('/api/tts', auth, wrap(async (req, res) => {
  const text = String((req.body && req.body.text) || '').trim().slice(0, 1500);
  if (!text) return res.status(400).json({ error: 'مفيش نص' });
  if (limit('tts' + req.user.id, 15, 60e3)) return res.status(429).json({ error: 'براحة شوية، جرب بعد دقيقة' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: 'الخدمة لسه مش متفعلة' });
  const body = {
    contents: [{ parts: [{ text: 'اقرأ النص التالي بصوت طبيعي وواضح بالعامية المصرية:\n' + text }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } } },
  };
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + TTS_MODEL + ':generateContent', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error('tts', r.status, (j.error && j.error.message) || '');
    return res.status(503).json({ error: r.status === 429 ? 'الحد اليومي للصوت خلص، جرب بعد شوية' : 'الصوت مش متاح دلوقتي' });
  }
  const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
  const part = parts.find(x => x.inlineData || x.inline_data);
  if (!part) return res.status(503).json({ error: 'مفيش صوت في الرد' });
  const inline = part.inlineData || part.inline_data;
  const mime = inline.mimeType || inline.mime_type || 'audio/L16;rate=24000';
  const rate = Number((/rate=(\d+)/.exec(mime) || [])[1] || 24000);
  const wav = pcmToWav(Buffer.from(inline.data, 'base64'), rate, 1, 16);
  res.setHeader('Content-Type', 'audio/wav');
  res.setHeader('Content-Length', String(wav.length));
  res.setHeader('Cache-Control', 'no-store');
  res.end(wav);
}));

function drawPrompt(text) {
  const m = /^\s*(?:ارسم|ارسملي|ارسم ليا|ارسم لى|صمم|اعمللي صورة|اعمل صورة|صورلي|صور لي|ارسملى)\s+([\s\S]+)$/.exec(text);
  return m ? m[1].trim() : null;
}

app.post('/api/conversations/:id/send', auth, wrap(async (req, res) => {
  if (limit('ms' + req.user.id, 30, 60e3)) return res.status(429).json({ error: 'براحة شوية، جرب بعد دقيقة' });
  const content = String((req.body && req.body.content) || '').trim().slice(0, 8000);
  const att = (req.body && req.body.attachment && req.body.attachment.data)
    ? { mime: String(req.body.attachment.mime || 'image/jpeg'), data: String(req.body.attachment.data) } : null;
  if (att && att.data.length > 11 * 1024 * 1024) return res.status(400).json({ error: 'الملف كبير، خليه أقل من 8 ميجا' });
  if (!content && !att) return res.status(400).json({ error: 'اكتب رسالة' });
  const c = await pool.query('SELECT id,agent,title FROM conversations WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
  if (!c.rows[0]) return res.status(404).json({ error: 'مش موجودة' });
  const stored = (att ? '[ملف مرفق] ' : '') + content;
  await pool.query('INSERT INTO messages(conversation_id,role,content) VALUES($1,$2,$3)', [c.rows[0].id, 'user', stored]);
  const dp = drawPrompt(content);
  if (dp && !att) {
    let en = dp;
    try {
      en = await callGemini('حوّل طلب الرسم ده لعبارة إنجليزية واحدة قصيرة (أقل من 60 كلمة) توصف الصورة بدقة لموديل توليد صور. رجّع العبارة الإنجليزية بس بدون أي كلام تاني.', [{ role: 'user', content: dp }]);
      en = String(en).replace(/["\n]+/g, ' ').trim().slice(0, 300);
    } catch (e) { console.error('draw-translate', e.message); }
    if (!en || en.length < 3) en = dp;
    const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(en) + '?width=1024&height=1024&nologo=true&seed=' + Math.floor(Math.random() * 1e6);
    const reply = 'دي الصورة اللي طلبتها 🎨\n[img]' + url;
    await pool.query('INSERT INTO messages(conversation_id,role,content) VALUES($1,$2,$3)', [c.rows[0].id, 'assistant', reply]);
    let t2 = c.rows[0].title;
    if (t2 === 'محادثة جديدة') t2 = content.slice(0, 40);
    await pool.query('UPDATE conversations SET updated_at=now(), title=$2 WHERE id=$1', [c.rows[0].id, t2]);
    return res.json({ reply, image: url, title: t2 });
  }
  const hist = (await pool.query('SELECT role,content FROM (SELECT id,role,content FROM messages WHERE conversation_id=$1 ORDER BY id DESC LIMIT 30) t ORDER BY id', [c.rows[0].id])).rows;
  const mem = await getMemory(req.user.id).catch(() => '');
  let reply;
  try {
    reply = await callGemini(withMemory(AGENTS[c.rows[0].agent].sys, mem), hist, att);
  } catch (e) {
    console.error('gemini', e.status, e.message);
    let msg = 'الخدمة مشغولة دلوقتي، جرب تاني بعد شوية.';
    if (e.message === 'NO_KEY') msg = 'الخدمة لسه مش متفعلة من صاحب المنصة.';
    else if (e.status === 429) msg = 'الاستخدام وصل للحد اليومي أو الدقيقة. جرب بعد شوية.';
    return res.status(503).json({ error: msg });
  }
  await pool.query('INSERT INTO messages(conversation_id,role,content) VALUES($1,$2,$3)', [c.rows[0].id, 'assistant', reply]);
  pool.query('SELECT count(*)::int c FROM messages WHERE conversation_id=$1', [c.rows[0].id])
    .then(r => { if (r.rows[0].c % 4 === 0) return updateMemory(req.user.id); })
    .catch(e => console.error('mem', e.message));
  let title = c.rows[0].title;
  if (title === 'محادثة جديدة') { title = (content || 'ملف مرفق').slice(0, 40); }
  await pool.query('UPDATE conversations SET updated_at=now(), title=$2 WHERE id=$1', [c.rows[0].id, title]);
  res.json({ reply, title });
}));

app.get('/api/admin/stats', auth, wrap(async (req, res) => {
  if (!req.user.is_admin) return res.status(403).json({ error: 'غير مسموح' });
  const q = async s => (await pool.query(s)).rows[0].c;
  res.json({
    users: await q('SELECT count(*)::int c FROM users'),
    usersToday: await q("SELECT count(*)::int c FROM users WHERE created_at > now() - interval '1 day'"),
    conversations: await q('SELECT count(*)::int c FROM conversations'),
    messages: await q('SELECT count(*)::int c FROM messages'),
    waUsers: await q('SELECT count(*)::int c FROM wa_users'),
    waMessages: await q('SELECT count(*)::int c FROM wa_messages'),
    messagesToday: await q("SELECT count(*)::int c FROM messages WHERE created_at > now() - interval '1 day'"),
  });
}));


// ---------- WhatsApp Cloud API ----------
const WA_ORDER = ['assistant', 'researcher', 'writer', 'apphelper'];
function waMenu() {
  return 'أهلا بيك في *' + BRAND + '* 👋\nاختار المساعد برقمه:\n' + WA_ORDER.map((k, i) => (i + 1) + '. ' + AGENTS[k].icon + ' ' + AGENTS[k].name + ' - ' + AGENTS[k].desc).join('\n') + '\n\nاكتب *جديد* عشان تبدأ محادثة من الصفر، و*قائمة* عشان ترجع للقايمة دي.';
}
async function waSend(to, text) {
  const token = process.env.WA_TOKEN, pid = process.env.WA_PHONE_ID;
  if (!token || !pid) { console.error('WA_TOKEN/WA_PHONE_ID missing'); return; }
  const chunks = [];
  for (let i = 0; i < text.length; i += 3800) chunks.push(text.slice(i, i + 3800));
  for (const c of chunks) {
    const r = await fetch('https://graph.facebook.com/v21.0/' + pid + '/messages', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: c } }),
    });
    if (!r.ok) console.error('wa send', r.status, await r.text().catch(() => ''));
    else console.log('wa out ok', to, r.status, c.length);
  }
}
async function waHandle(msg, name) {
  const phone = msg.from;
  console.log('wa handle', phone, msg.type, msg.id);
  const ins = await pool.query('INSERT INTO wa_messages(phone,role,content,wamid) VALUES($1,$2,$3,$4) ON CONFLICT (wamid) DO NOTHING RETURNING id', [phone, 'user', msg.type === 'text' ? msg.text.body : '[' + msg.type + ']', msg.id]);
  if (!ins.rows[0]) return; // duplicate delivery
  await pool.query('INSERT INTO wa_users(phone,name) VALUES($1,$2) ON CONFLICT (phone) DO UPDATE SET last_seen=now(), name=COALESCE(EXCLUDED.name, wa_users.name)', [phone, name || null]);
  const u = (await pool.query('SELECT agent,blocked FROM wa_users WHERE phone=$1', [phone])).rows[0];
  if (u.blocked) return;
  if (msg.type !== 'text') return waSend(phone, 'أنا بفهم الرسايل النصية بس حاليا. اكتب سؤالك كتابة.');
  const text = msg.text.body.trim();
  const n = parseInt(text.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)), 10);
  if (/^(قائمة|القائمة|menu|start|hi|hello|مرحبا|السلام عليكم)$/i.test(text)) return waSend(phone, waMenu());
  if (String(n) === text.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)) && n >= 1 && n <= WA_ORDER.length) {
    const k = WA_ORDER[n - 1];
    await pool.query('UPDATE wa_users SET agent=$2 WHERE phone=$1', [phone, k]);
    await pool.query("DELETE FROM wa_messages WHERE phone=$1 AND id<=(SELECT max(id) FROM wa_messages WHERE phone=$1)", [phone]);
    return waSend(phone, AGENTS[k].icon + ' *' + AGENTS[k].name + '* جاهز. اكتب طلبك.');
  }
  if (/^(جديد|new)$/i.test(text)) {
    await pool.query('DELETE FROM wa_messages WHERE phone=$1', [phone]);
    return waSend(phone, 'بدأنا محادثة جديدة. اكتب طلبك.');
  }
  if (limit('wa' + phone, 20, 60e3)) return waSend(phone, 'براحة شوية، جرب بعد دقيقة.');
  const hist = (await pool.query('SELECT role,content FROM (SELECT id,role,content FROM wa_messages WHERE phone=$1 ORDER BY id DESC LIMIT 20) t ORDER BY id', [phone])).rows;
  let reply;
  try { reply = await callGemini(AGENTS[u.agent].sys + ' الرد هيتبعت على واتساب: اكتب نص عادي قصير نسبيا، وممكن تستخدم *نجمة* للخط العريض.', hist); }
  catch (e) {
    console.error('gemini', e.status, e.message);
    return waSend(phone, e.status === 429 ? 'الخدمة وصلت للحد المسموح دلوقتي. جرب بعد شوية.' : 'حصلت مشكلة مؤقتة. جرب تاني.');
  }
  await pool.query('INSERT INTO wa_messages(phone,role,content) VALUES($1,$2,$3)', [phone, 'assistant', reply]);
  await waSend(phone, reply);
}
app.get('/webhook', (req, res) => {
  console.log('wa verify', req.query['hub.mode'], String(req.query['hub.verify_token']).slice(0,6));
  if (req.query['hub.mode'] === 'subscribe' && process.env.WA_VERIFY_TOKEN && req.query['hub.verify_token'] === process.env.WA_VERIFY_TOKEN) return res.status(200).send(req.query['hub.challenge']);
  res.sendStatus(403);
});
app.post('/webhook', (req, res) => {
  console.log('wa in raw', req.headers['content-type'], JSON.stringify(req.body).slice(0, 600));
  res.sendStatus(200);
  try {
    for (const en of req.body.entry || []) for (const ch of en.changes || []) {
      const v = ch.value || {};
      const names = {}; (v.contacts || []).forEach(c => { names[c.wa_id] = c.profile && c.profile.name; });
      for (const m of v.messages || []) waHandle(m, names[m.from]).catch(e => console.error('wa', e));
    }
  } catch (e) { console.error(e); }
});

// ---------- Telegram ----------
require('./telegram')(app, { pool, callGemini, AGENTS, BRAND });

app.get('/healthz', (req, res) => res.send('ok'));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

const port = process.env.PORT || 3000;
initDb().then(() => app.listen(port, () => console.log('up on', port))).catch(e => { console.error(e); process.exit(1); });
