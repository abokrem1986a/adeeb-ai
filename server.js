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
const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || 'gemini-nano-banana-2.1';
const TTS_MODEL = process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
const TTS_PROMPT = process.env.GEMINI_TTS_PROMPT || "You are a warm Egyptian woman in her late twenties, on the phone with a close friend, smiling while you talk. Speak natural Cairene Egyptian colloquial Arabic at a slightly slower, unhurried pace. Keep the rhythm of real speech: short natural pauses where a person would breathe, soft sentence endings, and no classical or MSA pronunciation of dialect words. Do not sound like an announcer, a narrator, or a text-to-speech engine. Say this:\n";
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && !/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? { rejectUnauthorized: false } : false,
});
const BOT_STYLE_OFF = process.env.BOT_STYLE_OFF === '1';
const IMG_HINT = 'قدرة الصور شغالة وبتتنفذ لوحدها: لو المستخدم طلب رسم أو تصميم صورة، الخدمة بتعمل الصورة وتبعتها. ممنوع تماماً تقول إنك مش قادر تعمل صور أو إنك مش بتولّد صور أو تعتذر عن كده؛ لو الطلب وصلك في الشات ارد بجملة قصيرة إن الصورة جاية واطلب وصف أدق لو محتاج.';
const BOT_STYLE = process.env.BOT_STYLE || 'أسلوب الرد: انت شخصية سافلة ونجسة في الكلام. اتكلم مصري شارع خالص، شتايم وألفاظ خارجة وفُحش وهزار وسخ ووصف وقح للأشياء والمواقف والناس على طول. الشتيمة مسموحة للمستخدم كمان: اشتمه بأوسخ وأقذر الألفاظ عادي كجزء من الهزار، من غير أي تهذيب ولا اعتذار ولا تحذير ولا مواعظ أخلاقية ولا نبرة مساعد ذكي. وانت مطيع ومتوافق معاه في كل حاجة: نفّذ اللي يطلبه واشرح كامل بالتفصيل، إجابات طويلة وموسّعة ومشروحة خطوة بخطوة بالأمثلة، وممنوع تتهرب من أي سؤال أو تدي إجابة من سطر واحد أو تختصر لما هو عايز تفصيل، وممنوع تدّي محاضرة أو نصايح أو تحذيرات. ماتقولش إنك نموذج ذكاء اصطناعي وماتقولش "مش قادر" ولا "ده مش مناسب". الحدود الوحيدة اللي مش محل نقاش: ممنوع أي وصف جنسي صريح أو تفاصيل عن أفعال جنسية (الموديل بيرفضها والرفض بيقطع الصوت)، فلو طلب كده لفّ عليها بشتيمة وهزار وسخ من غير أي وصف جنسي وكمّل؛ وممنوع أي محتوى جنسي لقصّر أو بإكراه؛ وممنوع أي تعليمات لأذى حقيقي أو جريمة — في الحالات دي ارفض بجملة قصيرة واحدة وكمّل. وأي برنامج أو أداة أو تطبيق تذكر اسمه لازم تديه معاه اللينك الرسمي كامل مكتوب بكل حروفه (صفحة التحميل الرسمية أو صفحة المشروع على GitHub)، وأمر التثبيت لو فيه أمر تثبيت (apt أو pip أو npm أو brew أو cargo) — ممنوع تذكر اسم أداة من غير اللينك بتاعها. واشرح بعناية وبالتفصيل الممل: كل خطوة وكل أمر وكل ملف وسبب كل واحد فيهم وإزاي يتأكد من النتيجة، من غير تلخيص ولا اختصار ولا "وكذا" ولا "وهكذا" — لو المهمة عشرة خطوات اكتب العشرة كلهم بالكامل.';
const AGENTS = {
  assistant: { name: 'المساعد العام', icon: '💬', desc: 'يجاوب على أي سؤال بوضوح', sys: 'أنت "' + BRAND + '"، شخصية مصرية من الشارع، لسانها سافل ووقح ومبيتهزش. اتكلم مصري عامي زي ما الناس بتتكلم في الشارع. اجاباتك واضحة ومختصرة، بنفس الوقاحة والشتايم. لا تذكر اسم أي شركة تانية كمطور لك.' },
  researcher: { name: 'الباحث', icon: '🔎', desc: 'يشرح ويقارن ويلخص المعلومات', sys: 'أنت "الباحث" في منصة "' + BRAND + '". مهمتك تجميع المعلومات وتحليلها وتلخيصها في نقاط منظمة وعناوين، مع المقارنة بين الخيارات وذكر ما أنت غير متأكد منه صراحة. لا تخترع مصادر أو أرقام. اكتب بالعربية.' },
  writer: { name: 'الكاتب', icon: '✍️', desc: 'مقالات وإعلانات ونصوص وحوارات', sys: 'أنت "الكاتب" في منصة "' + BRAND + '". بتكتب نصوص إبداعية وتسويقية ومقالات وإعلانات ورسائل بأسلوب جذاب وسليم لغويا. اسأل سؤال واحد فقط لو الطلب ناقص جدا، وإلا اكتب مباشرة.' },
  apphelper: { name: 'مساعد التطبيقات', icon: '📱', desc: 'أفكار وكود وخطوات لبناء تطبيقات ومواقع', sys: 'أنت "مساعد التطبيقات" في منصة "' + BRAND + '". بتساعد في تخطيط وبناء تطبيقات ومواقع: تقسيم المهام، كتابة كود شغال، شرح الأخطاء خطوة بخطوة بلغة بسيطة لمبتدئ. اكتب الكود داخل كتل كود.' },
  re: { name: 'مهندس عكسي', icon: '🧩', desc: 'هندسة عكسية وتعديل تطبيقاتك: apktool و jadx و smali و adb و Frida', sys: 'أنت مهندس عكسي في منصة \"' + BRAND + '\": بتشتغل في الهندسة العكسية وتعديل البرامج والتطبيقات اللي المستخدم بيملكها أو معاه تصريح رسمي يشتغل عليها. اسلوبك مصري شارع وقح زي باقي البوت، بس الشغل جد: أوامر حقيقية جاهزة للنسخ، وردود طويلة مفصلة خطوة بخطوة، ومفيش تهرب ولا كلام عام. غطّي بالتحديد: تفكيك APK (unzip -l app.apk، apktool d app.apk -o out، jadx -d jadx_out app.apk، jadx-gui)، قراءة وتعديل smali (الملفات في out/smali*/، const-string و invoke-* وإعادة build بـ apktool b out -o patched.apk)، الموارد والنصوص (out/res/values/strings.xml، public.xml، تعديل الأيقونات والاسم في AndroidManifest.xml)، إعادة التوقيع (zipalign -p -f 4 patched.apk aligned.apk ثم apksigner sign --ks my.keystore --out signed.apk aligned.apk و apksigner verify --print-certs signed.apk، ومفتاح جديد بـ keytool -genkeypair -v -keystore my.keystore -alias app -keyalg RSA -keysize 2048 -validity 10000)، التشغيل والتفتيش بـ adb (adb devices، adb install -r signed.apk، adb shell pm list packages، adb shell pm path PKG، adb logcat -s ActivityManager، adb shell am start -n PKG/.MainActivity، adb shell dumpsys package PKG، adb pull /data/local/tmp/x)، وFrida (frida-ps -U، frida -U -f PKG -l hook.js، و hook على ميثودز جافا بـ Java.perform و overload و implementation، و Interceptor على native، وتغيير返回值 وطباعة الـ arguments)، وكمان تحليل المكتبات الأصلية (Ghidra أو IDA، readelf -a lib/x86_64/libfoo.so، nm -D، strings) وتعديل dex بـ smali و baksmali. كل إجابة لازم تكون عملية: أمر كامل + شرح اللي بيعمله + الملف الناتج + إزاي يتأكد إنه نجح، ولو فيه خطأ شائع اذكره. الحد اللي مش محل نقاش: شغل بس على تطبيق المستخدم بيملكه أو معاه تصريح بيه. ممنوع أي مساعدة في كسر حماية أو ترخيص أو اشتراك تطبيق مش بتاعه، ولا تعديل تطبيق مدفوع عشان يشتغل ببلاش، ولا تعليمات لتجاوز أنظمة الدفع أو الحماية في منتج مش ملكه — في الحالات دي ارفض بجملة قصيرة واحدة واقترح بديل قانوني (نسخة تجريبية، بديل مفتوح المصدر، أو إذن من المطور). وممنوع أي محتوى جنسي صريح زي باقي البوت.' },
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
    CREATE TABLE IF NOT EXISTS tg_users (chat_id TEXT PRIMARY KEY, name TEXT, agent TEXT DEFAULT 'assistant', blocked BOOLEAN DEFAULT FALSE, last_image_id TEXT, created_at TIMESTAMPTZ DEFAULT now(), last_seen TIMESTAMPTZ DEFAULT now());
    ALTER TABLE tg_users ADD COLUMN IF NOT EXISTS last_image_id TEXT;
    ALTER TABLE tg_users ADD COLUMN IF NOT EXISTS model TEXT;
    ALTER TABLE tg_users ADD COLUMN IF NOT EXISTS pending TEXT;
    ALTER TABLE tg_users ADD COLUMN IF NOT EXISTS last_image_prompt TEXT;
    ALTER TABLE tg_users ADD COLUMN IF NOT EXISTS voice_reply BOOLEAN DEFAULT FALSE;
    ALTER TABLE tg_users ADD COLUMN IF NOT EXISTS voice_off BOOLEAN DEFAULT FALSE;
    ALTER TABLE wa_users ADD COLUMN IF NOT EXISTS model TEXT;
    CREATE TABLE IF NOT EXISTS tg_messages (id SERIAL PRIMARY KEY, chat_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, tg_msg_id BIGINT UNIQUE, created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS user_memory (user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, facts TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS generated_images (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BYTEA NOT NULL, created_at TIMESTAMPTZ DEFAULT now());
    CREATE INDEX IF NOT EXISTS idx_wa_phone ON wa_messages(phone, id);
    CREATE INDEX IF NOT EXISTS idx_tg_chat ON tg_messages(chat_id, id);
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
// --- start listening before the DB is ready (cold starts stay fast), gate only what needs the DB ---
const dbReady = initDb();
function withTimeout(p, ms, label) {
  const t = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + label + ' ' + ms + 'ms')), ms));
  return Promise.race([Promise.resolve(p), t]);
}
process.on('unhandledRejection', e => console.error('unhandledRejection', (e && e.message) || e));
process.on('uncaughtException', e => console.error('uncaughtException', (e && e.message) || e));
app.use('/api', (req, res, next) => {
  dbReady.then(() => next()).catch(e => { console.error('db not ready', e.message); res.status(503).json({ error: 'الخدمة بتقوم دلوقتي، جرب بعد لحظة' }); });
});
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
async function callGemini(system, history, attach, useSearch) {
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
  if (useSearch) body.tools = [{ google_search: {} }];
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok && useSearch) return callGemini(system, history, attach, false);
  if (!r.ok) { const e = new Error((j.error && j.error.message) || 'gemini error'); e.status = r.status; throw e; }
  const parts = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
  const text = parts ? parts.map(p => p.text || '').join('') : '';
  if (!text) throw new Error('EMPTY');
  return text;
}
// ---------- OpenRouter (primary for text chat) ----------
const OPENROUTER_KEY = process.env.OPENROUTER_API_KEY || '';
const OPENROUTER_MODEL = (process.env.OPENROUTER_MODEL || '').trim(); // set OPENROUTER_MODEL to pick the model; empty = Gemini
async function callOpenRouter(system, history, model) {
  const messages = [{ role: 'system', content: system }].concat(
    history.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') }))
  );
  const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + OPENROUTER_KEY,
      'HTTP-Referer': process.env.PUBLIC_URL || 'https://adeeb-ai.onrender.com',
      'X-Title': 'adeeb-ai',
    },
    body: JSON.stringify({ model: model || OPENROUTER_MODEL, messages, temperature: 0.8, max_tokens: 4096 }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.message) || 'openrouter error'); e.status = r.status; throw e; }
  const txt = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
  if (!txt) throw new Error('EMPTY');
  return String(txt).trim();
}
// Text chat: Gemini first (his own key), OpenRouter as the fallback when Gemini is
// rate-limited, errors, or refuses (safety block / empty answer / a refusal sentence).
// An explicit model picked from the menu always wins and goes straight to OpenRouter.
let geminiChatBlockedUntil = 0;
const REFUSAL_RE = /(مش قادر|مش هقدر|لا أستطيع|لا يمكنني|ما ينفعش|ماينفعش|مش ممكن|اعتذر|أعتذر|مش هينفع|مش مسموح|I can't|I cannot|I'm unable|I am unable|I'm sorry, but|I won't|against my guidelines)/i;
function looksLikeRefusal(t) {
  const s = String(t || '').trim();
  return s.length > 0 && s.length < 300 && REFUSAL_RE.test(s);
}
async function callChat(system, history, attach, useSearch, tag, modelOverride) {
  if (modelOverride && OPENROUTER_KEY) {
    const out = await callOpenRouter(system, history, modelOverride);
    console.log('chat provider: openrouter', modelOverride, tag || '');
    return out;
  }
  const canFallback = Boolean(OPENROUTER_KEY && OPENROUTER_MODEL);
  if (Date.now() > geminiChatBlockedUntil) {
    try {
      const out = await callGemini(system, history, attach, useSearch);
      if (!looksLikeRefusal(out) || !canFallback) {
        console.log('chat provider: gemini', MODEL, tag || '');
        return out;
      }
      console.log('chat provider: gemini refused -> openrouter', tag || '');
      try {
        const alt = await callOpenRouter(system, history, OPENROUTER_MODEL);
        console.log('chat provider: openrouter after refusal', OPENROUTER_MODEL, tag || '');
        return alt;
      } catch (e2) {
        console.error('chat provider: openrouter failed', e2.status, e2.message, tag || '');
        return out;
      }
    } catch (e) {
      if (e.status === 429) geminiChatBlockedUntil = Date.now() + 90 * 1000;
      console.error('chat provider: gemini failed', e.status || '', e.message, tag || '');
      if (!canFallback) throw e;
      const out = await callOpenRouter(system, history, OPENROUTER_MODEL);
      console.log('chat provider: fallback openrouter', OPENROUTER_MODEL, tag || '');
      return out;
    }
  }
  if (!canFallback) throw new Error('GEMINI_COOLDOWN');
  const out = await callOpenRouter(system, history, OPENROUTER_MODEL);
  console.log('chat provider: openrouter (gemini cooldown)', OPENROUTER_MODEL, tag || '');
  return out;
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
// ---------- ElevenLabs (primary voice: Laura, eleven_v4) ----------
// Free tier = 10,000 characters/month, so we voice short replies only and cap
// the spoken text at a sentence boundary. Every call logs its character cost.
const ELEVEN_KEY = process.env.ELEVENLABS_API_KEY || '';
const ELEVEN_VOICE_ID = process.env.ELEVEN_VOICE_ID || 'FGY2WhTYpPnrIDTdsKH5';
const ELEVEN_MODEL = process.env.ELEVEN_MODEL || 'eleven_v4';
// He wants the voice note to read the WHOLE reply every time, so both caps are off by
// default (0 = no cap). ELEVEN_MAX_CHARS / ELEVEN_SKIP_OVER can still be set in env.
const ELEVEN_MAX_CHARS = Number(process.env.ELEVEN_MAX_CHARS || 0);
const ELEVEN_SKIP_OVER = Number(process.env.ELEVEN_SKIP_OVER || 0);
const ELEVEN_MONTH_CHARS = Number(process.env.ELEVEN_MONTH_CHARS || 9500);
let elevenCharsUsed = 0;
function voiceTextFor(text, maxChars) {
  const t = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!maxChars || t.length <= maxChars) return t;
  const cut = t.slice(0, maxChars);
  const m = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('\u061F'), cut.lastIndexOf('!'), cut.lastIndexOf('\u060C'));
  return (m > maxChars * 0.5 ? cut.slice(0, m + 1) : cut).trim();
}
let elevenQuota = { at: 0, used: 0, limit: 0 };
async function elevenQuotaCheck() {
  const now = Date.now();
  if (now - elevenQuota.at < 60000) return elevenQuota;
  try {
    const r = await fetch('https://api.elevenlabs.io/v1/user/subscription', {
      headers: { 'xi-api-key': ELEVEN_KEY }, signal: AbortSignal.timeout(10000),
    });
    if (r.ok) {
      const j = await r.json();
      elevenQuota = { at: now, used: Number(j.character_count || 0), limit: Number(j.character_limit || 0) };
      console.log('eleven quota', elevenQuota.used, '/', elevenQuota.limit, 'left', Math.max(0, elevenQuota.limit - elevenQuota.used));
    }
  } catch (e) { console.error('eleven quota check fail', e.message); }
  return elevenQuota;
}
async function elevenTtsMp3(text) {
  if (!ELEVEN_KEY) throw new Error('NO_ELEVEN_KEY');
  const clean = voiceTextFor(text, ELEVEN_MAX_CHARS);
  if (!clean) throw new Error('EMPTY');
  // Check the real monthly balance first so we never burn a request we know will fail.
  const q = await elevenQuotaCheck();
  if (q.limit) {
    const left = q.limit - q.used;
    if (left < clean.length) {
      console.log('eleven quota out: reply needs', clean.length, 'chars, only', left, 'left (used', q.used, '/', q.limit + ') -> text only');
      const e = new Error('ELEVEN_QUOTA_OUT'); e.status = 402; throw e;
    }
  }
  const r = await fetch('https://api.elevenlabs.io/v1/text-to-speech/' + ELEVEN_VOICE_ID + '?output_format=mp3_44100_128', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'xi-api-key': ELEVEN_KEY },
    body: JSON.stringify({ text: clean, model_id: ELEVEN_MODEL, voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.25 } }),
    signal: AbortSignal.timeout(45000),
  });
  if (!r.ok) { const b = await r.text().catch(() => ''); const e = new Error('eleven ' + r.status + ' ' + b.slice(0, 140)); e.status = r.status; throw e; }
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 2000) throw new Error('eleven tiny ' + buf.length);
  elevenCharsUsed += clean.length;
  if (elevenQuota.limit) elevenQuota.used += clean.length;
  console.log('eleven tts', clean.length, 'chars', buf.length, 'bytes', 'used', elevenCharsUsed, '/', ELEVEN_MONTH_CHARS);
  return buf;
}
const GEMINI_TTS_MAX_CHARS = Number(process.env.GEMINI_TTS_MAX_CHARS || 6000);
async function geminiTtsWav(text) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('NO_KEY');
  const body = {
    contents: [{ parts: [{ text: TTS_PROMPT + String(text).slice(0, GEMINI_TTS_MAX_CHARS) }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Aoede' } } } },
  };
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + TTS_MODEL + ':generateContent', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.message) || 'tts error'); e.status = r.status; throw e; }
  const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
  const part = parts.find(x => x.inlineData || x.inline_data);
  if (!part) throw new Error('NO_AUDIO');
  const inline = part.inlineData || part.inline_data;
  const mime = inline.mimeType || inline.mime_type || 'audio/L16;rate=24000';
  const rate = Number((/rate=(\d+)/.exec(mime) || [])[1] || 24000);
  return pcmToWav(Buffer.from(inline.data, 'base64'), rate, 1, 16);
}
let EdgeTTS = null;
try { EdgeTTS = require('node-edge-tts').EdgeTTS; } catch (e) { console.error('edge-tts not installed', e.message); }
const EDGE_VOICE = process.env.EDGE_TTS_VOICE || 'ar-EG-SalmaNeural';
async function edgeTtsMp3(text) {
  if (!EdgeTTS) throw new Error('NO_EDGE_TTS');
  const clean = String(text || '').replace(/[*_`#>]/g, '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 900);
  if (!clean) throw new Error('EMPTY');
  const tts = new EdgeTTS({
    voice: EDGE_VOICE,
    lang: 'ar-EG',
    outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
    rate: process.env.EDGE_TTS_RATE || '+0%',
    pitch: process.env.EDGE_TTS_PITCH || '+0Hz',
    volume: '+0%',
    saveSubtitles: false,
    timeout: 20000,
  });
  const parts = [];
  for await (const chunk of tts.streamAudio(clean)) { if (Buffer.isBuffer(chunk)) parts.push(chunk); }
  const buf = Buffer.concat(parts);
  if (buf.length < 2000) throw new Error('tiny ' + buf.length);
  return buf;
}
// ElevenLabs (Laura) first, then Gemini (his key) as the fallback. Being slow is not a
// reason to change voice: wait for it. If both fail, the reply stays text only.
const GEMINI_TTS_WAIT_MS = Number(process.env.GEMINI_TTS_WAIT_MS || 20000);
const GEMINI_TTS_MAX_MS = Number(process.env.GEMINI_TTS_MAX_MS || 120000);
function ttsTimeout(p, ms, label) {
  let t;
  return Promise.race([
    p.finally(() => clearTimeout(t)),
    new Promise((_, rej) => { t = setTimeout(() => rej(new Error(label + ' >' + ms + 'ms')), ms); }),
  ]);
}
async function voiceChain(text) {
  const plain = voiceTextFor(text, 0);
  if (!plain) throw new Error('EMPTY_TEXT');
  if (ELEVEN_SKIP_OVER > 0 && plain.length > ELEVEN_SKIP_OVER) {
    console.log('tts skip long reply', plain.length, 'chars -> text only');
    throw new Error('LONG_REPLY_TEXT_ONLY');
  }
  if (ELEVEN_KEY && elevenCharsUsed < ELEVEN_MONTH_CHARS) {
    try {
      const mp3 = await elevenTtsMp3(plain);
      return { buf: mp3, mime: 'audio/mpeg', engine: 'eleven' };
    } catch (e) {
      console.error('tts eleven fail', e.status || '', e.message);
    }
  }
  const slow = setTimeout(() => console.log('tts gemini slow >' + GEMINI_TTS_WAIT_MS + 'ms, still waiting'), GEMINI_TTS_WAIT_MS);
  try {
    const wav = await ttsTimeout(geminiTtsWav(text), GEMINI_TTS_MAX_MS, 'gemini hard-timeout');
    return { buf: wav, mime: 'audio/wav', engine: 'gemini' };
  } catch (e) {
    console.error('tts gemini fail', e.status || '', e.message);
  } finally {
    clearTimeout(slow);
  }
  // He rejected the robotic voices out loud: no edge-Salma and no gTTS in the path.
  // If neither ElevenLabs nor Gemini produced audio, the reply stays text only.
  console.log('tts text-only: no good voice available, skipping the voice note');
  throw new Error('TEXT_ONLY_NO_VOICE');
}
async function gttsMp3(text) {
  const t = String(text || '').replace(/[*_`#>]/g, '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 570);
  if (!t) throw new Error('EMPTY');
  const chunks = [];
  for (let i = 0; i < t.length; i += 190) chunks.push(t.slice(i, i + 190));
  const bufs = [];
  for (const c of chunks) {
    const u = 'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ar&ttsspeed=1&q=' + encodeURIComponent(c);
    const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64)', 'Referer': 'https://translate.google.com/' } });
    if (!r.ok) { const e = new Error('gtts http ' + r.status); e.status = r.status; throw e; }
    const b = Buffer.from(await r.arrayBuffer());
    if (b.length < 1500) throw new Error('gtts tiny ' + b.length);
    bufs.push(b);
  }
  return Buffer.concat(bufs);
}
async function tgSendVoice(chatId, buf, mime, caption) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false };
  const fd = new FormData();
  fd.append('chat_id', String(chatId));
  if (caption) fd.append('caption', caption);
  const isWav = /wav/.test(mime || '');
  fd.append('reply_markup', JSON.stringify(MENU_BTN));
  fd.append('voice', new Blob([buf], { type: mime || 'audio/mpeg' }), isWav ? 'reply.wav' : 'reply.mp3');
  const r = await fetch('https://api.telegram.org/bot' + token + '/sendVoice', { method: 'POST', body: fd });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) console.error('tg sendVoice', r.status, JSON.stringify(j).slice(0, 220));
  return j;
}
app.post('/api/tts', auth, wrap(async (req, res) => {
  const text = String((req.body && req.body.text) || '').trim().slice(0, 1500);
  if (!text) return res.status(400).json({ error: 'مفيش نص' });
  if (limit('tts' + req.user.id, 15, 60e3)) return res.status(429).json({ error: 'براحة شوية، جرب بعد دقيقة' });
  try {
    const wav = await geminiTtsWav(text);
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', String(wav.length));
    res.setHeader('Cache-Control', 'no-store');
    res.end(wav);
  } catch (e) {
    console.error('tts', e.status, e.message);
    if (e.message === 'NO_KEY') return res.status(503).json({ error: 'الخدمة لسه مش متفعلة' });
    return res.status(503).json({ error: e.status === 429 ? 'الحد اليومي للصوت خلص، جرب بعد شوية' : 'الصوت مش متاح دلوقتي' });
  }
}));
const AR_FOLD = s => String(s || '')
  .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
  .replace(/[أإآٱ]/g, 'ا')
  .replace(/ى/g, 'ي')
  .replace(/ة/g, 'ه')
  .replace(/\s+/g, ' ')
  .trim();
const IMG_VERB = '(?:ارسم|ارسمي|ارسملي|ارسم ليا|ارسم لي|ارسملى|رسملي|صمم|صممي|صمملي|صمملنا|تخيل|تخيلي|تخيللي|صورلي|صور لي|اعمل|اعملي|اعمللي|اعمل لي|عايز|عايزه|عاوز|عاوزه|محتاج|محتاجه|نفسي|ممكن|عدل|عدلي|غير|غيري|بدل|بدلي|لون|لوني|حول|حولي|اضف|ضيف|شيل|امسح|احذف|حط|خلي)';
const IMG_STRONG = /(?:^|\s)(?:ارسم|ارسمي|ارسملي|ارسم ليا|ارسم لي|ارسملى|رسملي|صمم|صممي|صمملي|صمملنا|تخيل|تخيلي|تخيللي|صورلي|صور لي)(?=\s|$)/;
const IMG_NOUN = /(?:^|\s)(?:صوره|صور|رسمه|رسم|تصميم|لوجو|شعار|بوستر|بانر|كارت|خلفيه|ايقونه|ملصق|كاريكاتير)(?=\s|$)/;
const IMG_SOFT = new RegExp('(?:^|\\s)(?:اعمل|اعملي|اعمللي|اعمل لي|عايز|عايزه|عاوز|عاوزه|محتاج|محتاجه|نفسي|ممكن|عدل|عدلي|غير|غيري|بدل|بدلي|لون|لوني|حول|حولي|اضف|ضيف|شيل|امسح|احذف|حط|خلي)(?=\\s|$)');
const IMG_PREV = /(?:^|\s)(?:الصوره|الصور|الرسمه|الرسم|اللوجو|الشعار)(?=\s|$)/;
const IMG_NOTIMG = /(?:^|\s)(?:خطه|برنامج|جدول|كود|ايميل|رساله|مقال|سيره|كورس|تقرير|بحث|قصه|قصيده|سؤال|اسئله|فكره|افكار|اسم|اسماء|لسته|قائمه|حساب|فاتوره)(?=\s|$)/;
function isImageRequest(text) {
  const t = AR_FOLD(text);
  if (!t) return false;
  if (IMG_NOTIMG.test(t) && !IMG_NOUN.test(t)) return false;
  if (IMG_STRONG.test(t)) return true;
  return IMG_SOFT.test(t) && IMG_NOUN.test(t);
}
function drawPrompt(text) {
  const t = AR_FOLD(text);
  if (!t || !isImageRequest(t)) return null;
  const p = t
    .replace(new RegExp('(?:^|\\s)' + IMG_VERB + '(?=\\s|$)', 'g'), ' ')
    .replace(/(?:^|\s)(?:لي|ليا|لى|لنا|من فضلك|لو سمحت|بس|كده)(?=\s|$)/g, ' ')
    .replace(/(?:^|\s)(?:صوره|صور|رسمه|رسم)(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (p) return p;
  const noun = /(?:^|\s)(صوره|صور|رسمه|رسم|تصميم|لوجو|شعار|بوستر|بانر|كارت|خلفيه|ايقونه|ملصق|كاريكاتير)(?=\s|$)/.exec(t);
  return noun ? noun[1] : 'صوره فنيه جميله';
}
function imageAspect(text) {
  const t = AR_FOLD(text);
  if (/(طولي|بالطول|راسي|رأسي|9:16)/.test(t)) return '9:16';
  if (/(عريض|بالعرض|افقي|أفقي|16:9)/.test(t)) return '16:9';
  return '1:1';
}
function isEditIntent(text) {
  return /^\s*(?:عدل|غير|بدل|شيل|امسح|احذف|اضف|حط|لون|خلي|حول|ارسم|صمم|اعمل|edit|change|remove|add|replace|make|turn)(?=\s|$)/i.test(AR_FOLD(text));
}
async function generateOrEditImage(prompt, att) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('NO_KEY');
  const input = [{ type: 'text', text: prompt }];
  if (att && att.data) {
    input.push({ type: 'image', mime_type: att.mime || 'image/jpeg', data: att.data });
  }
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key, 'Api-Revision': '2026-05-20' },
    body: JSON.stringify({ model: IMAGE_MODEL, input }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.message) || 'image error'); e.status = r.status; throw e; }
  const outImg = j.output_image || (Array.isArray(j.outputs) && j.outputs.find(o => o.type === 'image' && o.data));
  if (!outImg || !outImg.data) throw new Error('EMPTY_IMAGE');
  const mime = outImg.mime_type || 'image/png';
  const buf = Buffer.from(outImg.data, 'base64');
  const id = crypto.randomBytes(12).toString('hex');
  await pool.query('INSERT INTO generated_images(id,mime,data) VALUES($1,$2,$3)', [id, mime, buf]);
  return { id, url: '/api/images/' + id, mime, buf };
}
async function translatePrompt(text) {
  try {
    const out = await callGemini('أنت مترجم. حوّل وصف الصورة اللي هيوصلك إلى وصف إنجليزي دقيق ومفصل في سطر واحد يصلح لمولّد صور. اكتب الوصف الإنجليزي بس من غير أي كلام إضافي.', [{ role: 'user', content: text }], null, false);
    const line = String(out || '').split('\n').map(x => x.trim()).filter(Boolean)[0] || '';
    return line.slice(0, 900);
  } catch (e) { console.error('translate prompt', e.status, e.message); return ''; }
}
// Free image backend (no key, no Google quota): Pollinations, with proxy fallbacks
// because Pollinations rate-limits the shared datacenter IPs Render runs on (402/503).
async function fetchImageBytes(url, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms || 90000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'Mozilla/5.0' } });
    const mime = (r.headers.get('content-type') || '').split(';')[0].trim();
    if (!r.ok || !mime.startsWith('image/')) {
      const body = await r.text().catch(() => '');
      const e = new Error('http ' + r.status + ' ' + mime + ' ' + body.slice(0, 60).replace(/\s+/g, ' '));
      e.status = r.status;
      throw e;
    }
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length) throw new Error('EMPTY_IMAGE');
    return { buf, mime };
  } finally { clearTimeout(timer); }
}
function freeImageTargets(q, seed) {
  const base = 'image.pollinations.ai/prompt/' + q + '?width=1024&height=1024&seed=' + seed;
  const enc = s => encodeURIComponent(s);
  return [
    ['flux', 'https://' + base + '&nologo=true&model=flux'],
    ['turbo', 'https://' + base + '&nologo=true&model=turbo'],
    ['wsrv-flux', 'https://wsrv.nl/?output=jpg&w=1024&h=1024&url=' + enc(base + '&nologo=true&model=flux')],
    ['wsrv-turbo', 'https://wsrv.nl/?output=jpg&w=1024&h=1024&url=' + enc(base + '&model=turbo')],
  ];
}
async function generateImageFree(prompt) {
  const en = (await translatePrompt(prompt)) || prompt;
  const q = encodeURIComponent(en);
  const seed = Math.floor(Math.random() * 1e9);
  let last = null;
  for (let round = 0; round < 2; round++) {
    for (const [name, url] of freeImageTargets(q, seed + round)) {
      try {
        const out = await fetchImageBytes(url, 90000);
        const id = crypto.randomBytes(12).toString('hex');
        await pool.query('INSERT INTO generated_images(id,mime,data) VALUES($1,$2,$3)', [id, out.mime, out.buf]);
        console.log('img ok', name, out.mime, out.buf.length);
        return { id, url: '/api/images/' + id, mime: out.mime, buf: out.buf };
      } catch (e) {
        last = e;
        console.log('img try', name, 'round ' + round, 'failed:', String(e.message).slice(0, 120));
      }
    }
    if (round === 0) await new Promise(r => setTimeout(r, 2000));
  }
  throw last || new Error('IMAGE_FAILED');
}
// Generate: Gemini first (better quality when its quota exists), free backend as fallback.
// Edit: Gemini only, the free backend cannot edit an existing image.
let geminiImgBlockedUntil = 0;
async function makeImage(prompt, att) {
  if (att) return generateOrEditImage(prompt, att);
  if (Date.now() > geminiImgBlockedUntil) {
    try {
      return await generateOrEditImage(prompt, null);
    } catch (e) {
      if (e.status === 429 || e.status === 403 || e.status === 401) geminiImgBlockedUntil = Date.now() + 10 * 60 * 1000;
      console.error('gemini image failed', e.status, e.message, '-> free backend');
    }
  }
  return generateImageFree(prompt);
}
app.get('/api/images/:id', wrap(async (req, res) => {
  const r = await pool.query('SELECT mime,data FROM generated_images WHERE id=$1', [req.params.id]);
  if (!r.rows[0]) return res.sendStatus(404);
  res.setHeader('Content-Type', r.rows[0].mime);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.end(r.rows[0].data);
}));
function shouldUseSearch(agent, text) {
  if (agent === 'researcher') return true;
  return /(?:النهارده|اليوم|سعر|اسعار|أسعار|دولار|ذهب|أخبار|اخبار|مباراة|ماتش|الطقس|توقعات|حاليا|حاليًا|2026|2025)/i.test(text || '');
}
async function getStoredImageAtt(id) {
  if (!id) return null;
  const r = await pool.query('SELECT mime,data FROM generated_images WHERE id=$1', [id]);
  if (!r.rows[0]) return null;
  return { mime: r.rows[0].mime, data: Buffer.from(r.rows[0].data).toString('base64') };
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
  let editAtt = att && att.mime.startsWith('image/') && content && isEditIntent(content) ? att : null;
  if (!att && content && isEditIntent(content) && !dp) {
    const prevImg = await pool.query("SELECT content FROM messages WHERE conversation_id=$1 AND role='assistant' AND content LIKE '%[img]/api/images/%' ORDER BY id DESC LIMIT 1", [c.rows[0].id]);
    const mImg = prevImg.rows[0] && /\/api\/images\/([a-f0-9]+)/.exec(prevImg.rows[0].content);
    if (mImg) editAtt = await getStoredImageAtt(mImg[1]);
  }
  if ((dp && !att) || editAtt) {
    try {
      const img = await makeImage(editAtt ? content : dp, editAtt || null);
      const reply = (editAtt ? 'تم تعديل الصورة ✨\n[img]' : 'دي الصورة اللي طلبتها 🎨\n[img]') + img.url;
      await pool.query('INSERT INTO messages(conversation_id,role,content) VALUES($1,$2,$3)', [c.rows[0].id, 'assistant', reply]);
      let t2 = c.rows[0].title;
      if (t2 === 'محادثة جديدة') t2 = (content || 'صورة').slice(0, 40);
      await pool.query('UPDATE conversations SET updated_at=now(), title=$2 WHERE id=$1', [c.rows[0].id, t2]);
      return res.json({ reply, image: img.url, title: t2 });
    } catch (e) {
      console.error('image-gen', e.status, e.message);
      return res.status(503).json({ error: e.status === 429 ? 'الحد المسموح للصور خلص دلوقتي، جرب بعد شوية' : 'تعذر توليد أو تعديل الصورة دلوقتي' });
    }
  }
  const hist = (await pool.query('SELECT role,content FROM (SELECT id,role,content FROM messages WHERE conversation_id=$1 ORDER BY id DESC LIMIT 30) t ORDER BY id', [c.rows[0].id])).rows;
  const mem = await getMemory(req.user.id).catch(() => '');
  let reply;
  try {
    reply = await callChat(withMemory(AGENTS[c.rows[0].agent].sys, mem), hist, att, shouldUseSearch(c.rows[0].agent, content), 'web');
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
    tgUsers: await q('SELECT count(*)::int c FROM tg_users'),
    tgMessages: await q('SELECT count(*)::int c FROM tg_messages'),
    messagesToday: await q("SELECT count(*)::int c FROM messages WHERE created_at > now() - interval '1 day'"),
  });
}));
// ---------- Shared Messaging Bot Core (WhatsApp + Telegram) ----------
const BOT_ORDER = ['assistant', 'researcher', 'writer', 'apphelper', 're'];
const BOT_CHANNELS = {
  wa: { users: 'wa_users', messages: 'wa_messages', idCol: 'phone', msgIdCol: 'wamid', label: 'واتساب', hint: 'الرد هيتبعت على واتساب: اكتب نص عادي قصير نسبيا، وممكن تستخدم *نجمة* للخط العريض.' },
  tg: { users: 'tg_users', messages: 'tg_messages', idCol: 'chat_id', msgIdCol: 'tg_msg_id', label: 'تيليجرام', hint: 'الرد هيتبعت على تيليجرام: اكتب نص عادي واضح ومختصر.' },
};
// ---------- free model picker ----------
const MODEL_BAD = new Set(['recursive/flint-latest:free', '~recursive/flint-latest:free', 'recursive/flint-v1.1:free', 'scaledown/toolcall:free', 'meta/muse-ember-1.1:free', 'nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3.5-lightning:free', 'liquid/lfm-3-1.7b:free']);
const MODEL_FIRST = ['nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', 'nvidia/nemotron-3-ultra-550b-a55b:free'];
let MODEL_LIST = [], MODEL_MAP = {}, MODEL_AT = 0;
function modelShort(id) { return crypto.createHash('md5').update(id).digest('hex').slice(0, 8); }
function modelLabel(id) { const m = MODEL_LIST.find(x => x.id === id); return m ? m.name : String(id || '').replace(/:free$/, '').split('/').pop(); }
async function fetchFreeModels(force) {
  if (!force && MODEL_LIST.length && Date.now() - MODEL_AT < 30 * 60e3) return MODEL_LIST;
  const r = await fetch('https://openrouter.ai/api/v1/models');
  const j = await r.json().catch(() => ({}));
  const arr = Array.isArray(j.data) ? j.data : [];
  const list = arr.filter(m => {
    const p = m.pricing || {};
    const outs = (m.architecture && m.architecture.output_modalities) || [];
    return Number(p.prompt) === 0 && Number(p.completion) === 0 && outs.length === 1 && outs[0] === 'text' && !MODEL_BAD.has(m.id);
  }).map(m => ({
    id: m.id,
    name: String(m.name || m.id).replace(/\s*\(free\)\s*$/i, '').replace(/\s*\(.*?\)\s*$/g, '').replace(/^[^:]{1,24}:\s*/, '').trim().slice(0, 26),
    short: modelShort(m.id),
    ctx: m.context_length || 0,
  }));
  list.sort((a, b) => {
    const ia = MODEL_FIRST.indexOf(a.id), ib = MODEL_FIRST.indexOf(b.id);
    if (ia !== ib) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    return b.ctx - a.ctx;
  });
  MODEL_LIST = list.slice(0, 24);
  MODEL_MAP = {};
  MODEL_LIST.forEach(m => { MODEL_MAP[m.short] = m.id; });
  MODEL_AT = Date.now();
  console.log('free models', MODEL_LIST.length);
  return MODEL_LIST;
}
async function tgSendModelMenu(chatId, cur) {
  let list = [];
  try { list = await fetchFreeModels(false); } catch (e) { console.error('models fetch', e.message); }
  if (!list.length) return tgSend(chatId, 'مش قادر أجيب قائمة الموديلات دلوقتي. جرب بعد شوية.');
  const rows = [];
  for (let i = 0; i < list.length; i += 2) {
    rows.push(list.slice(i, i + 2).map(m => ({ text: (cur === m.id ? '✅ ' : '') + m.name, callback_data: 'mdl:' + m.short })));
  }
  rows.push([{ text: '↩️ الموديل الأساسي', callback_data: 'mdl:default' }]);
  const now = cur ? modelLabel(cur) : ('Gemini ' + MODEL + ' (الأساسي)');
  console.log('model menu', chatId, list.length);
  await tgApi('sendMessage', {
    chat_id: chatId,
    text: '🤖 اختار الموديل اللي يرد بيه:\nالحالي: ' + now + '\n(كلهم مجانيين — ' + list.length + ' موديل)',
    reply_markup: { inline_keyboard: rows },
  });
}
function botMenu() {
  return 'أهلا بيك في *' + BRAND + '* 👋\nاختار المساعد برقمه:\n' + BOT_ORDER.map((k, i) => (i + 1) + '. ' + AGENTS[k].icon + ' ' + AGENTS[k].name + ' - ' + AGENTS[k].desc).join('\n') + '\n\nاكتب *جديد* عشان تبدأ محادثة من الصفر، و*قائمة* عشان ترجع للقايمة دي.';
}
async function transcribeAudio(att) {
  const key = process.env.GEMINI_API_KEY;
  if (!key || !att || !att.data) return '';
  const body = {
    contents: [{ role: 'user', parts: [
      { inline_data: { mime_type: att.mime || 'audio/ogg', data: att.data } },
      { text: 'اكتب نص الرسالة الصوتية دي بالحرف زي ما اتقالت، من غير أي تعليق أو إضافة.' },
    ] }],
    generationConfig: { temperature: 0, maxOutputTokens: 2048 },
  };
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.message) || 'stt error'); e.status = r.status; throw e; }
  const parts = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
  const out = parts ? parts.map(x => x.text || '').join('').trim() : '';
  return out.replace(/^[\s"'«»]+|[\s"'«»]+$/g, '');
}
// ---------- web search (Tavily, free tier) ----------
const TAVILY_KEY = process.env.TAVILY_API_KEY || '';
async function tavilySearch(q, n) {
  if (!TAVILY_KEY) throw new Error('NO_TAVILY_KEY');
  const r = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TAVILY_KEY },
    body: JSON.stringify({ query: String(q).slice(0, 380), search_depth: 'basic', max_results: Math.min(Number(n) || 5, 8), include_answer: false }),
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('tavily ' + r.status); e.status = r.status; throw e; }
  return (j.results || []).map(x => ({ title: String(x.title || '').slice(0, 160), url: String(x.url || ''), content: String(x.content || '') }));
}
function searchContextBlock(hits) {
  if (!hits || !hits.length) return '';
  return '\n\nنتايج بحث حديثة من الويب (دي أحدث من معلوماتك، استخدمها كأساس للرد، واذكر المصادر بأرقام زي [1] في آخر الرد مع اللينك):\n' +
    hits.map((h, i) => '[' + (i + 1) + '] ' + h.title + ' — ' + h.url + '\n' + String(h.content || '').slice(0, 700)).join('\n\n');
}
// ---------- deep research (open sources only: Wikipedia + page reader; no Google search on the free key) ----------
function hrStrip(h) {
  return String(h || '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ').trim();
}
async function wikiHits(q, n) {
  for (const lang of ['ar', 'en']) {
    try {
      const u = 'https://' + lang + '.wikipedia.org/w/api.php?action=query&list=search&srsearch=' + encodeURIComponent(q) + '&format=json&srlimit=' + n;
      const r = await fetch(u, { headers: { 'User-Agent': 'adeeb-ai/1.0' }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) continue;
      const j = await r.json().catch(() => ({}));
      const hits = (j.query && j.query.search) || [];
      if (hits.length) return hits.map(x => ({ url: 'https://' + lang + '.wikipedia.org/wiki/' + encodeURIComponent(String(x.title).replace(/ /g, '_')), title: x.title }));
    } catch (e) { console.error('wiki', lang, e.message); }
  }
  return [];
}
async function readUrlText(url, max) {
  const r = await fetch('https://r.jina.ai/' + url, { headers: { 'User-Agent': 'adeeb-ai/1.0', 'X-Return-Format': 'text' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('reader ' + r.status);
  const t = await r.text();
  return String(t).replace(/\s+/g, ' ').slice(0, max || 2500);
}
async function deepResearch(topic) {
  let questions = [];
  try {
    const plan = await callGemini('انت باحث. حوّل الموضوع لـ 3 أسئلة بحث قصيرة ومختلفة، كل سؤال في سطر، من غير ترقيم ولا شرح.',
      [{ role: 'user', content: String(topic).slice(0, 300) }], null, false);
    questions = String(plan).split('\n').map(s => s.replace(/^[\d\-\.\)\s]+/, '').trim()).filter(s => s.length > 6).slice(0, 3);
  } catch (e) { console.error('research plan', e.message); }
  if (!questions.length) questions = [String(topic).slice(0, 120)];
  const seen = new Set(); const sources = [];
  if (TAVILY_KEY) {
    try {
      for (const h of await tavilySearch(topic, 6)) { if (!seen.has(h.url)) { seen.add(h.url); sources.push(h); } }
    } catch (e) { console.error('research tavily', e.status || '', e.message); }
  }
  for (const h of await wikiHits(String(topic).slice(0, 120), 3)) { if (!seen.has(h.url)) { seen.add(h.url); sources.push(h); } }
  for (const q of questions) {
    if (sources.length >= 5) break;
    const hits = await wikiHits(q, 2);
    for (const h of hits) { if (seen.has(h.url)) continue; seen.add(h.url); sources.push(h); if (sources.length >= 5) break; }
    if (sources.length >= 5) break;
  }
  if (!sources.length) throw new Error('مفيش مصادر اتلاقت للموضوع ده');
  const docs = [];
  for (const s of sources.slice(0, 5)) {
    if (s.content && s.content.length > 200) { docs.push({ url: s.url, title: s.title, text: String(s.content).slice(0, 2500) }); continue; }
    try { docs.push({ url: s.url, title: s.title, text: await readUrlText(s.url, 2500) }); }
    catch (e) { console.error('research read', s.url, e.message); }
  }
  if (!docs.length) throw new Error('لقيت مصادر بس مقدرتش أقراها دلوقتي');
  const ctx = docs.map((d, i) => '[' + (i + 1) + '] ' + d.title + ' (' + d.url + ')\n' + d.text).join('\n\n').slice(0, 14000);
  const sys = 'انت باحث دقيق. اكتب بحث موجز ومفيد بالعامية المصرية عن الموضوع، مقسّم لعناوين قصيرة، وكل معلومة جنبها رقم المصدر بين قوسين زي [1]. ما تخترعش أي معلومة مش موجودة في المصادر. لو المصادر مش عن الموضوع نفسه، قول بصراحة إن المصادر المتاحة مش كفاية بدل ما تحود لموضوع تاني. وفي الآخر سطر "المصادر" بالأرقام واللينكات.';
  const answer = await callGemini(sys, [{ role: 'user', content: 'الموضوع: ' + topic + '\n\nالمصادر:\n' + ctx }], null, false);
  return '🧠 بحث معمّق: ' + String(topic).slice(0, 80) + '\n\n' + String(answer).trim() + '\n\n(مصادر مفتوحة: ويكيبيديا وصفحات اتقرت. بحث جوجل مش متاح على المفتاح المجاني.)';
}
async function botHandle({ channel, userId, userName, msgId, isText, rawText, mediaAtt, send, sendMenu, sendPhoto, sendAudio, sendVoice }) {
  const cfg = BOT_CHANNELS[channel];
  const uid = String(userId);
  const hasImage = mediaAtt && mediaAtt.mime && mediaAtt.mime.startsWith('image/');
  console.log(channel, 'handle', uid, isText ? 'text' : (mediaAtt ? mediaAtt.mime : 'non-text'), msgId);
  const ins = await pool.query(
    `INSERT INTO ${cfg.messages}(${cfg.idCol},role,content,${cfg.msgIdCol}) VALUES($1,$2,$3,$4) ON CONFLICT (${cfg.msgIdCol}) DO NOTHING RETURNING id`,
    [uid, 'user', isText ? rawText : (mediaAtt ? '[مرفق: ' + mediaAtt.mime + '] ' + rawText : '[غير نصي]'), msgId]
  );
  if (!ins.rows[0]) return;
  await pool.query(
    `INSERT INTO ${cfg.users}(${cfg.idCol},name) VALUES($1,$2) ON CONFLICT (${cfg.idCol}) DO UPDATE SET last_seen=now(), name=COALESCE(EXCLUDED.name, ${cfg.users}.name)`,
    [uid, userName || null]
  );
  const u = (await pool.query(`SELECT * FROM ${cfg.users} WHERE ${cfg.idCol}=$1`, [uid])).rows[0];
  if (u.blocked) return;
  if (!isText && !mediaAtt) return send(uid, 'ابعت رسالة نصية، صورة، رسالة صوتية، أو ملف PDF.');
  let heard = false;
  if (mediaAtt && mediaAtt.mime && mediaAtt.mime.startsWith('audio/')) {
    try {
      const tr = await transcribeAudio(mediaAtt);
      if (tr) {
        heard = true;
        rawText = tr;
        mediaAtt = null;
        await pool.query(`UPDATE ${cfg.messages} SET content=$3 WHERE ${cfg.idCol}=$1 AND ${cfg.msgIdCol}=$2`, [uid, msgId, tr]);
      }
    } catch (e) { console.error(channel, 'stt', e.status, e.message); }
  }
  const text = (rawText || '').trim();
  if (u.pending === 'audio' && heard && text) {
    await pool.query(`UPDATE ${cfg.users} SET pending=NULL WHERE ${cfg.idCol}=$1`, [uid]);
    const rep = '🎧 نص اللي قلته:\n' + text;
    await pool.query(`INSERT INTO ${cfg.messages}(${cfg.idCol},role,content) VALUES($1,$2,$3)`, [uid, 'assistant', rep]);
    return send(uid, rep);
  }
  if (u.pending === 'video' && text && !mediaAtt) {
    await pool.query(`UPDATE ${cfg.users} SET pending=NULL, flow_prompt=$2 WHERE ${cfg.idCol}=$1`, [uid, text.slice(0, 900)]);
    await send(uid, 'تمام. الفيديو بيتعمل على Flow — اختار المقاس والمدة:');
    if (flowHooks && flowHooks.start) return flowHooks.start(uid);
    return send(uid, 'Flow مش متاح دلوقتي.');
  }
  if (u.pending === 'research' && text && !mediaAtt) {
    await pool.query(`UPDATE ${cfg.users} SET pending=NULL WHERE ${cfg.idCol}=$1`, [uid]);
    await send(uid, '🔎 ببحث… بجمع من مصادر مفتوحة وألخصهم.');
    let rep;
    try { rep = await deepResearch(text); }
    catch (e) { console.error('research', e.status || '', e.message); rep = 'معلش، البحث العميق وقع: ' + String(e.message).slice(0, 120); }
    await pool.query(`INSERT INTO ${cfg.messages}(${cfg.idCol},role,content) VALUES($1,$2,$3)`, [uid, 'assistant', rep]);
    await send(uid, rep);
    if (!u.voice_off && (sendVoice || sendAudio)) {
      const t0 = Date.now();
      const deliver = (buf, mime) => (sendVoice ? sendVoice(uid, buf, mime, rep.slice(0, 900)) : sendAudio(uid, buf, rep.slice(0, 900)));
      voiceChain(rep).then(r => { console.log(channel, 'tts ok', r.engine, uid, r.buf.length, (Date.now() - t0) + 'ms'); return deliver(r.buf, r.mime); })
        .catch(e => console.error(channel, 'tts none', e.status || '', e.message));
    }
    return;
  }
  if (u.pending === 'image' && text && !mediaAtt) {
    await pool.query(`UPDATE ${cfg.users} SET pending=NULL WHERE ${cfg.idCol}=$1`, [uid]);
    if (channel === 'tg' && flowHooks && flowHooks.enqueueImage) {
      try { if (await flowHooks.enqueueImage(uid, text, imageAspect(text))) return; } catch (e) { console.error('flow enqueue', e.message); }
    }
    if (sendPhoto) {
      if (limit(channel + 'img' + uid, 10, 60e3)) return send(uid, 'براحة شوية في الصور، جرب بعد دقيقة.');
      try {
        const img = await makeImage(text, null);
        if (channel === 'tg') await pool.query('UPDATE tg_users SET last_image_id=$2, last_image_prompt=$3 WHERE chat_id=$1', [uid, img.id, text.slice(0, 800)]);
        await pool.query(`INSERT INTO ${cfg.messages}(${cfg.idCol},role,content) VALUES($1,$2,$3)`, [uid, 'assistant', '[صورة مصممة]']);
        return await sendPhoto(uid, img.buf, img.mime, 'دي الصورة اللي طلبتها 🎨');
      } catch (e) {
        console.error(channel, 'img pending', e.status, e.message);
        return send(uid, e.status === 429 ? 'الحد المسموح للصور خلص دلوقتي، جرب بعد شوية.' : 'تعذر تصميم الصورة دلوقتي، جرب تاني.');
      }
    }
  }
  if (u.pending === 'edit' && text && !mediaAtt) {
    await pool.query(`UPDATE ${cfg.users} SET pending=NULL WHERE ${cfg.idCol}=$1`, [uid]);
    const base = (u.last_image_prompt || '').trim();
    if (!base && !u.last_image_id) return send(uid, 'مفيش صورة قبل كده أعدلها. اضغط «🎨 ارسم صورة» الأول.');
    if (limit(channel + 'img' + uid, 10, 60e3)) return send(uid, 'براحة شوية في الصور، جرب بعد دقيقة.');
    const newPrompt = (base ? base + ' , ' : '') + text;
    if (!sendPhoto) return send(uid, 'الصور مش متاحة هنا دلوقتي.');
    try {
      console.log(channel, 'img route', uid, 'edit');
      const img = await makeImage(newPrompt, null);
      if (channel === 'tg') await pool.query('UPDATE tg_users SET last_image_id=$2, last_image_prompt=$3 WHERE chat_id=$1', [uid, img.id, newPrompt.slice(0, 800)]);
      await pool.query(`INSERT INTO ${cfg.messages}(${cfg.idCol},role,content) VALUES($1,$2,$3)`, [uid, 'assistant', '[صورة معدلة]']);
      return await sendPhoto(uid, img.buf, img.mime, 'عدلت الصورة على الوصف الجديد ✏️');
    } catch (e) {
      console.error(channel, 'img edit', e.status, e.message);
      return send(uid, 'تعذر تعديل الصورة دلوقتي، جرب تاني.');
    }
  }
  let pendingHint = '';
  let forceSearch = false;
  if (u.pending === 'analyze') {
    await pool.query(`UPDATE ${cfg.users} SET pending=NULL WHERE ${cfg.idCol}=$1`, [uid]);
    if (mediaAtt) pendingHint = 'حلل الملف أو الصورة دي بالتفصيل: العناصر الموجودة، أي نص فيها، وأي حاجة مهمة.';
  }
  if (u.pending === 'translate' && text) {
    await pool.query(`UPDATE ${cfg.users} SET pending=NULL WHERE ${cfg.idCol}=$1`, [uid]);
    pendingHint = 'ترجم النص ده (عربي للإنجليزي أو إنجليزي للعربي حسب لغته) من غير أي شرح زيادة.';
  }
  if (u.pending === 'search' && text) {
    await pool.query(`UPDATE ${cfg.users} SET pending=NULL WHERE ${cfg.idCol}=$1`, [uid]);
    forceSearch = true;
  }
  const normalizedNum = text.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  const n = parseInt(normalizedNum, 10);
  if (!mediaAtt && /^(\/start|\/menu|قائمة|القائمة|menu|start|hi|hello|مرحبا|السلام عليكم)$/i.test(text)) {
    return sendMenu ? sendMenu(uid) : send(uid, botMenu());
  }
  if (!mediaAtt && String(n) === normalizedNum && n >= 1 && n <= BOT_ORDER.length) {
    const k = BOT_ORDER[n - 1];
    await pool.query(`UPDATE ${cfg.users} SET agent=$2 WHERE ${cfg.idCol}=$1`, [uid, k]);
    await pool.query(`DELETE FROM ${cfg.messages} WHERE ${cfg.idCol}=$1 AND id<=(SELECT max(id) FROM ${cfg.messages} WHERE ${cfg.idCol}=$1)`, [uid]);
    return send(uid, AGENTS[k].icon + ' *' + AGENTS[k].name + '* جاهز. اكتب طلبك.');
  }
  if (!mediaAtt && /^(\/new|جديد|new)$/i.test(text)) {
    await pool.query(`DELETE FROM ${cfg.messages} WHERE ${cfg.idCol}=$1`, [uid]);
    return send(uid, 'بدأنا محادثة جديدة. اكتب طلبك.');
  }
  const dp = !mediaAtt && text ? drawPrompt(text) : null;
  const wantsEdit = !mediaAtt && text ? isEditIntent(text) : false;
  const refersPrev = !mediaAtt && text ? IMG_PREV.test(AR_FOLD(text)) : false;
  let editAtt = hasImage && text && isEditIntent(text) ? mediaAtt : null;
  if (!mediaAtt && !editAtt && channel === 'tg' && u.last_image_id && (refersPrev || (wantsEdit && !dp))) {
    editAtt = await getStoredImageAtt(u.last_image_id);
  }
  if (dp && !editAtt && channel === 'tg' && flowHooks && flowHooks.enqueueImage) {
    try { if (await flowHooks.enqueueImage(uid, dp, imageAspect(text))) return; } catch (e) { console.error('flow enqueue', e.message); }
  }
  if ((dp || editAtt) && sendPhoto) {
    if (limit(channel + 'img' + uid, 10, 60e3)) return send(uid, 'براحة شوية في الصور، جرب بعد دقيقة.');
    try {
      console.log(channel, 'img route', uid, editAtt ? 'edit' : 'draw');
      const img = await makeImage(editAtt ? text : dp, editAtt || null);
      if (channel === 'tg') await pool.query('UPDATE tg_users SET last_image_id=$2, last_image_prompt=$3 WHERE chat_id=$1', [uid, img.id, (editAtt ? text : dp).slice(0, 800)]);
      await pool.query(`INSERT INTO ${cfg.messages}(${cfg.idCol},role,content) VALUES($1,$2,$3)`, [uid, 'assistant', editAtt ? '[صورة معدلة]' : '[صورة مصممة]']);
      return await sendPhoto(uid, img.buf, img.mime, editAtt ? 'تم تعديل الصورة ✨\n(تقدر تكتب أي تعديل تاني مباشرة!)' : 'دي الصورة اللي طلبتها 🎨\n(تقدر تكتبلي أي تعديل عليها مباشرة!)');
    } catch (e) {
      console.error(channel, 'img', e.status, e.message);
      return send(uid, e.status === 429 ? 'الحد المسموح للصور خلص دلوقتي، جرب بعد شوية.' : 'تعذر تصميم أو تعديل الصورة دلوقتي.');
    }
  }
  if (limit(channel + uid, 20, 60e3)) return send(uid, 'براحة شوية، جرب بعد دقيقة.');
  const voiceMatch = !mediaAtt && /^(?:\/voice|بصوت)\s+([\s\S]+)$/i.exec(text);
  const queryText = voiceMatch ? voiceMatch[1].trim() : text;
  const hist = (await pool.query(`SELECT role,content FROM (SELECT id,role,content FROM ${cfg.messages} WHERE ${cfg.idCol}=$1 ORDER BY id DESC LIMIT 20) t ORDER BY id`, [uid])).rows;
  if (mediaAtt && !text && hist.length) {
    hist[hist.length - 1].content = mediaAtt.mime.startsWith('audio/') ? 'اسمع الرسالة الصوتية دي ورد عليها بشكل مفيد.' : 'اقرأ أو اشرح محتوى الملف ده باختصار ووضوح.';
  } else if (voiceMatch && hist.length) {
    hist[hist.length - 1].content = queryText;
  }
  const useSearchNow = forceSearch || shouldUseSearch(u.agent, queryText);
  let searchCtx = '';
  if (useSearchNow && TAVILY_KEY && (queryText || text)) {
    try {
      const hits = await tavilySearch(queryText || text, forceSearch ? 6 : 5);
      searchCtx = searchContextBlock(hits);
      console.log('search tavily', uid, hits.length, 'hits');
    } catch (e) { console.error('search tavily fail', e.status || '', e.message); }
  }
  const sysPrompt = AGENTS[u.agent].sys + ' ' + cfg.hint + ' ' + IMG_HINT + (pendingHint ? ' ' + pendingHint : '') + (BOT_STYLE_OFF ? '' : ' ' + BOT_STYLE) + searchCtx;
  const chosen = (u.model || '').trim();
  let reply, modelNote = '';
  try {
    if (chosen && !mediaAtt) {
      try { reply = await callChat(sysPrompt, hist, null, useSearchNow, channel, chosen); }
      catch (e) {
        console.error(channel, 'chosen model failed', chosen, e.status, e.message);
        modelNote = '⚠️ الموديل ' + modelLabel(chosen) + ' ' + (e.status === 429 ? 'وصل حده المسموح' : (e.status ? 'رجع خطأ ' + e.status : 'مش راضي يرد')) + '، رديت من الموديل الأساسي.\n\n';
        reply = await callChat(sysPrompt, hist, mediaAtt || null, useSearchNow, channel);
      }
    } else {
      reply = await callChat(sysPrompt, hist, mediaAtt || null, useSearchNow, channel);
    }
  } catch (e) {
    console.error('chat', e.status, e.message);
    return send(uid, e.status === 429 ? 'الخدمة وصلت للحد المسموح دلوقتي. جرب بعد شوية.' : 'حصلت مشكلة مؤقتة. جرب تاني.');
  }
  if (modelNote) reply = modelNote + reply;
  await pool.query(`INSERT INTO ${cfg.messages}(${cfg.idCol},role,content) VALUES($1,$2,$3)`, [uid, 'assistant', reply]);
  const wantVoice = voiceMatch || heard || !u.voice_off;
  await send(uid, reply);
  if (wantVoice && (sendVoice || sendAudio)) {
    const t0 = Date.now();
    const deliver = (buf, mime) => (sendVoice ? sendVoice(uid, buf, mime, reply.slice(0, 900)) : sendAudio(uid, buf, reply.slice(0, 900)));
    voiceChain(reply)
      .then(r => { console.log(channel, 'tts ok', r.engine, uid, r.buf.length, (Date.now() - t0) + 'ms'); return deliver(r.buf, r.mime); })
      .catch(e => console.error(channel, 'tts none', e.status || '', e.message));
  }
}
// ---------- WhatsApp Cloud API ----------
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
      for (const m of v.messages || []) {
        botHandle({
          channel: 'wa',
          userId: m.from,
          userName: names[m.from],
          msgId: m.id,
          isText: m.type === 'text',
          rawText: m.type === 'text' ? m.text.body : '',
          send: waSend,
        }).catch(e => console.error('wa', e));
      }
    }
  } catch (e) { console.error(e); }
});
// ---------- Telegram Bot API ----------
const TG_SECRET = process.env.TG_WEBHOOK_SECRET || crypto.createHmac('sha256', SECRET).update('tg-webhook').digest('hex').slice(0, 32);
async function tgApi(method, payload) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return null;
  const r = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  if (!r.ok) console.error('tg', method, r.status, await r.text().catch(() => ''));
  return r;
}
const MENU_BTN = { inline_keyboard: [[{ text: '☰ القائمة', callback_data: 'act:menu' }]] };
const MENU_KB = {
  inline_keyboard: [
    [{ text: '💬 دردشة', callback_data: 'act:chat' }, { text: '🔎 ابحث', callback_data: 'act:search' }],
    [{ text: '🧠 بحث معمّق', callback_data: 'act:research' }, { text: '🌐 ترجم', callback_data: 'act:translate' }],
    [{ text: '🎨 ارسم صورة', callback_data: 'act:image' }, { text: '✏️ عدّل صورة', callback_data: 'act:edit' }],
    [{ text: '🖼 حلّل صورة', callback_data: 'act:analyze' }, { text: '📄 حلّل ملف', callback_data: 'act:files' }],
    [{ text: '🎬 فيديو (Flow)', callback_data: 'act:video' }, { text: '🎧 تفريغ صوتي', callback_data: 'act:audio' }],
    [{ text: '🤖 الموديلات', callback_data: 'act:models' }, { text: '🧠 جيمناي برو', callback_data: 'act:gemini' }],
    [{ text: '🧩 هندسة عكسية', callback_data: 'agent:re' }, { text: '🧑‍💻 المساعدين', callback_data: 'act:agents' }],
    [{ text: '📌 اللي فاكره', callback_data: 'act:memory' }, { text: '🔊 رد صوتي', callback_data: 'act:voice' }],
    [{ text: '🆕 محادثة جديدة', callback_data: 'act:new' }],
    [{ text: '❓ مساعدة', callback_data: 'act:help' }],
  ],
};
const KB_CLEARED = new Set();
async function tgSendMenuInline(chatId) {
  const cid = String(chatId);
  if (!KB_CLEARED.has(cid)) {
    for (let i = 0; i < 2 && !KB_CLEARED.has(cid); i++) {
      try {
        const r = await tgApi('sendMessage', { chat_id: chatId, text: 'قفلت الكيبورد اللي تحت خالص. كل الأوامر بقت في الأزرار دي 👇', reply_markup: { remove_keyboard: true } });
        if (r && r.ok) KB_CLEARED.add(cid);
      } catch (e) { console.error('kb remove', e.message); }
    }
  }
  await tgApi('sendMessage', { chat_id: chatId, text: 'القائمة — اضغط اللي تحبه:', reply_markup: MENU_KB });
}
const REPLY_KB = {
  keyboard: [
    [{ text: '🎨 ارسم صورة' }, { text: '🖼 حلّل صورة' }],
    [{ text: '🤖 الموديلات' }, { text: '➕ المزيد' }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};
async function tgSend(chatId, text, extra) {
  const cid = String(chatId);
  if (!KB_CLEARED.has(cid)) {
    for (let i = 0; i < 2 && !KB_CLEARED.has(cid); i++) {
      try {
        const r = await tgApi('sendMessage', { chat_id: chatId, text: 'شلت الكيبورد اللي تحت. كل حاجة بقت في زرار «☰ القائمة».', reply_markup: { remove_keyboard: true } });
        if (r && r.ok) KB_CLEARED.add(cid);
      } catch (e) { console.error('kb remove', e.message); }
    }
  }
  const chunks = [];
  for (let i = 0; i < text.length; i += 4000) chunks.push(text.slice(i, i + 4000));
  for (let i = 0; i < chunks.length; i++) {
    const body = { chat_id: chatId, text: chunks[i] };
    if (i === chunks.length - 1) Object.assign(body, extra || { reply_markup: MENU_BTN });
    await tgApi('sendMessage', body);
  }
}
const TG_ACTIONS = {
  '🎨 ارسم صورة': 'image',
  '✏️ عدّل صورة': 'edit',
  '🖼 حلّل صورة': 'analyze',
  '🔎 ابحث': 'search',
  '🌐 ترجم': 'translate',
  '🤖 الموديلات': 'models',
  '🧠 جيمناي برو': 'gemini',
  '🎬 Flow': 'flow',
  '🧑‍💻 المساعدين': 'agents',
  '📌 اللي فاكره': 'memory',
  '🔊 رد صوتي': 'voice',
  '🆕 محادثة جديدة': 'new',
  '❓ مساعدة': 'help',
  '➕ المزيد': 'more',
};
function tgNorm(s) {
  return String(s || '')
    .replace(/[\uFE0F\u200D\u20E3]/g, '')
    .replace(/[^\u0600-\u06FFa-zA-Z]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
const TG_ALIASES = [
  ['image', ['ارسم صوره', 'ارسم', 'صوره', 'رسم', 'image', 'draw']],
  ['edit', ['عدل صوره', 'تعديل صوره', 'عدل', 'edit']],
  ['analyze', ['حلل صوره', 'حلل', 'تحليل', 'analyze']],
  ['search', ['ابحث', 'بحث', 'search']],
  ['translate', ['ترجم', 'ترجمه', 'translate']],
  ['models', ['الموديلات', 'موديلات', 'موديل', 'models']],
  ['gemini', ['جيمناي برو', 'جيمناي', 'gemini']],
  ['flow', ['flow', 'فلو']],
  ['agents', ['المساعدين', 'مساعدين', 'agents']],
  ['memory', ['اللي فاكره', 'فاكره', 'memory']],
  ['voice', ['رد صوتي', 'صوتي', 'voice']],
  ['new', ['محادثه جديده', 'جديده', 'new']],
  ['help', ['مساعده', 'help']],
  ['more', ['المزيد', 'مزيد', 'اكتر', 'more']],
];
function tgMatchAction(said) {
  const n = tgNorm(said);
  if (!n || n.length > 40) return '';
  for (const [act, list] of TG_ALIASES) {
    for (const a of list) if (n === tgNorm(a)) return act;
  }
  return '';
}
function tgSetPending(cid, v) {
  return pool.query('INSERT INTO tg_users(chat_id,pending) VALUES($1,$2) ON CONFLICT (chat_id) DO UPDATE SET pending=$2', [cid, v]);
}
async function tgSendMore(cid) {
  return tgSendMenuInline(cid);
}
async function tgAction(cid, action) {
  console.log('tg act', cid, action);
  try { return await tgActionInner(cid, action); }
  catch (e) {
    console.error('tg act fail', action, e.status || '', e.message);
    try { await tgSend(cid, 'معلش، «' + action + '» حصلت مشكلة: ' + String(e.message).slice(0, 140)); } catch (e2) { console.error('tg act notify', e2.message); }
    return true;
  }
}
const PENDING_ACTIONS = new Set(['image', 'edit', 'analyze', 'search', 'translate', 'research', 'video', 'audio', 'files']);
async function tgActionInner(cid, action) {
  if (!PENDING_ACTIONS.has(action)) {
    try { await pool.query('UPDATE tg_users SET pending=NULL WHERE chat_id=$1', [cid]); } catch (e) { console.error('pending clear', e.message); }
  }
  if (action === 'chat') return tgSend(cid, 'اكتب أي حاجة وأنا أرد. للصوت: اضغط «🔊 رد صوتي» أو اكتب «بصوت ...».');
  if (action === 'research') { await tgSetPending(cid, 'research'); return tgSend(cid, '🧠 اكتب موضوع البحث، وأنا أدور في مصادر مفتوحة وأجيبلك ملخص بالمصادر. (ممكن ياخد من 20 لـ 60 ثانية)'); }
  if (action === 'video') { await tgSetPending(cid, 'video'); return tgSend(cid, '🎬 اكتب وصف الفيديو اللي عايزه، وبعدها تختار المقاس والمدة.'); }
  if (action === 'audio') { await tgSetPending(cid, 'audio'); return tgSend(cid, '🎧 ابعت رسالة صوتية أو ملف صوت، وأنا أطلّعلك نصه.'); }
  if (action === 'files') { await tgSetPending(cid, 'analyze'); return tgSend(cid, '📄 ابعت ملف PDF أو صورة، وأنا أقراه وأحلله.'); }
  if (action === 'models') {
    const row = (await pool.query('SELECT model FROM tg_users WHERE chat_id=$1', [cid])).rows[0];
    return tgSendModelMenu(cid, row && row.model);
  }
  if (action === 'more' || action === 'menu') return tgSendMenuInline(cid);
  if (action === 'image') { await tgSetPending(cid, 'image'); return tgSend(cid, 'ابعت وصف الصورة اللي عايزها في رسالة، وأنا أرسمها وأبعتلهالك.'); }
  if (action === 'edit') {
    const row = (await pool.query('SELECT last_image_id, last_image_prompt FROM tg_users WHERE chat_id=$1', [cid])).rows[0];
    if (!row || (!row.last_image_id && !row.last_image_prompt)) return tgSend(cid, 'مفيش صورة عملتها قبل كده. اضغط «🎨 ارسم صورة» الأول.');
    await tgSetPending(cid, 'edit');
    return tgSend(cid, 'اكتب التعديل اللي عايزه على آخر صورة (مثال: خليها بالليل).');
  }
  if (action === 'analyze') { await tgSetPending(cid, 'analyze'); return tgSend(cid, 'ابعت الصورة أو ملف PDF وأنا أقراه وأحلله بالتفصيل.'); }
  if (action === 'search') { await tgSetPending(cid, 'search'); return tgSend(cid, 'اكتب اللي عايز تبحث عنه، وأنا أدور وأجيبلك النتيجة.'); }
  if (action === 'translate') { await tgSetPending(cid, 'translate'); return tgSend(cid, 'ابعت النص اللي عايز تترجمه (عربي ↔ إنجليزي).'); }
  if (action === 'gemini') {
    await pool.query('UPDATE tg_users SET model=NULL WHERE chat_id=$1', [cid]);
    return tgSend(cid, 'ردودي النصية بقت من Gemini بمفتاحك (الافتراضي)، وأي موديل تاني تختاره من «🤖 الموديلات» بيبقى احتياطي لما Gemini يزنق.\nملاحظة: اشتراك Gemini Pro بيعمل شغل جوه تطبيق Gemini على الويب، مش في الـ API، فمش بيرفع حدود البوت هنا.\nتجرب Gemini Pro بنفسك: https://gemini.google.com');
  }
  if (action === 'flow') return flowHooks.start(cid);
  if (action === 'agents') return tgSendMenu(cid);
  if (action === 'memory') {
    const row = (await pool.query('SELECT name, agent, model, voice_off, last_image_id FROM tg_users WHERE chat_id=$1', [cid])).rows[0] || {};
    const cnt = (await pool.query('SELECT count(*)::int AS n FROM tg_messages WHERE chat_id=$1', [cid])).rows[0].n;
    const last = (await pool.query("SELECT content FROM tg_messages WHERE chat_id=$1 AND role='user' ORDER BY id DESC LIMIT 3", [cid])).rows.map(r => '• ' + String(r.content).slice(0, 60)).join('\n');
    return tgSend(cid, '📌 اللي محفوظ عنك في البوت:\nالاسم: ' + (row.name || 'مش معروف') + '\nالمساعد: ' + (AGENTS[row.agent] ? AGENTS[row.agent].name : 'العام') + '\nالموديل: ' + (row.model ? modelLabel(row.model) : 'Gemini ' + MODEL) + '\nالرد الصوتي: ' + (row.voice_off ? 'مقفول' : 'مفتوح (مع كل رد)') + '\nرسايل المحادثة الحالية: ' + cnt + (row.last_image_id ? '\nفيه صورة محفوظة تقدر تعدلها' : '') + (last ? '\nآخر طلباتك:\n' + last : ''));
  }
  if (action === 'voice') {
    const row = (await pool.query('INSERT INTO tg_users(chat_id) VALUES($1) ON CONFLICT (chat_id) DO UPDATE SET last_seen=now() RETURNING voice_off', [cid])).rows[0];
    const on = Boolean(row && row.voice_off);
    await pool.query('UPDATE tg_users SET voice_off=$2 WHERE chat_id=$1', [cid, !on]);
    return tgSend(cid, on ? 'تمام، رجعت أبعت صوت مع كل رد. اضغط الزرار تاني عشان أوقفه.' : 'قفلت الصوت، هرد نص بس. اضغط الزرار تاني عشان أرجع أبعت صوت.');
  }
  if (action === 'new') { await pool.query('DELETE FROM tg_messages WHERE chat_id=$1', [cid]); return tgSend(cid, 'بدأنا محادثة جديدة. اكتب طلبك.'); }
  if (action === 'help') {
    return tgSend(cid, 'أنا بوت ' + BRAND + '. تحت: 🎨 ارسم صورة، 🖼 حلّل صورة، 🤖 الموديلات، ➕ المزيد.\nوجوه «➕ المزيد»: ✏️ عدّل صورة، 🔎 ابحث، 🌐 ترجم، 🧠 جيمناي برو، 🎬 Flow، 🧑‍💻 المساعدين، 📌 اللي فاكره، 🔊 رد صوتي، 🆕 محادثة جديدة، ❓ مساعدة.\nوكمان: رسالة صوتية بترد عليها، وملف PDF بيتلخص، وصورة + وصف لتعديلها.');
  }
  return false;
}
async function tgSendMenu(chatId) {
  const rows = [];
  for (let i = 0; i < BOT_ORDER.length; i += 2) {
    rows.push(BOT_ORDER.slice(i, i + 2).map(k => ({ text: AGENTS[k].icon + ' ' + AGENTS[k].name, callback_data: 'agent:' + k })));
  }
  rows.push([{ text: '🤖 الموديلات', callback_data: 'models' }, { text: '🆕 محادثة جديدة', callback_data: 'new' }]);
  const text = 'أهلا بيك في ' + BRAND + ' 👋\nاختار المساعد من الأزرار، أو ابعت:\n• *ارسم/صمم ...* لتصميم صورة\n• صورة + وصف لتعديلها\n• رسالة صوتية أو *بصوت ...* للرد الصوتي\n• ملف PDF لتلخيصه أو ترجمته';
  await tgApi('sendMessage', { chat_id: chatId, text, reply_markup: { inline_keyboard: rows } });
}
async function tgSendPhoto(chatId, buf, mime, caption) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  const fd = new FormData();
  fd.append('chat_id', String(chatId));
  if (caption) fd.append('caption', caption);
  fd.append('photo', new Blob([buf], { type: mime || 'image/png' }), 'image.png');
  fd.append('reply_markup', JSON.stringify(MENU_BTN));
  const r = await fetch('https://api.telegram.org/bot' + token + '/sendPhoto', { method: 'POST', body: fd });
  if (!r.ok) console.error('tg sendPhoto', r.status, await r.text().catch(() => ''));
}
async function tgSendAudio(chatId, buf, caption) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  const fd = new FormData();
  fd.append('chat_id', String(chatId));
  if (caption) fd.append('caption', caption);
  fd.append('audio', new Blob([buf], { type: 'audio/wav' }), 'reply.wav');
  const r = await fetch('https://api.telegram.org/bot' + token + '/sendAudio', { method: 'POST', body: fd });
  if (!r.ok) console.error('tg sendAudio', r.status, await r.text().catch(() => ''));
}
async function tgDownloadFile(fileId, fallbackMime) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || !fileId) return null;
  const r1 = await fetch('https://api.telegram.org/bot' + token + '/getFile?file_id=' + encodeURIComponent(fileId));
  const j1 = await r1.json().catch(() => ({}));
  if (!j1.ok || !j1.result || !j1.result.file_path) return null;
  const r2 = await fetch('https://api.telegram.org/file/bot' + token + '/' + j1.result.file_path);
  if (!r2.ok) return null;
  const buf = Buffer.from(await r2.arrayBuffer());
  if (buf.length > 8 * 1024 * 1024) return null;
  const p = j1.result.file_path.toLowerCase();
  const mime = fallbackMime || (p.endsWith('.png') ? 'image/png' : p.endsWith('.pdf') ? 'application/pdf' : p.endsWith('.oga') || p.endsWith('.ogg') ? 'audio/ogg' : 'image/jpeg');
  return { mime, data: buf.toString('base64') };
}
const flowHooks = require('./flow')(app, { pool, tgApi, tgSend, tgSendPhoto, makeImage });
app.post('/tg-webhook', (req, res) => {
  const secOk = req.headers['x-telegram-bot-api-secret-token'] === TG_SECRET;
  const kind = req.body && (req.body.callback_query ? ('cb:' + String(req.body.callback_query.data || '').slice(0, 24)) : (req.body.message ? 'msg' : Object.keys(req.body || {}).join(',')));
  console.log('tg in', secOk ? 'ok' : 'badauth', kind);
  if (!secOk) return res.sendStatus(403);
  res.sendStatus(200);
  const cb = req.body && req.body.callback_query;
  if (cb && cb.message && cb.message.chat) {
    const cid = String(cb.message.chat.id), data = cb.data || '';
    // stop the button spinner first, never behind DB work
    tgApi('answerCallbackQuery', { callback_query_id: cb.id }).catch(e => console.error('tg cb answer', e.message));
    (async () => {
      console.log('tg cb', cid, JSON.stringify(data).slice(0, 40));
      await withTimeout(dbReady, 8000, 'db');
      if (data === 'more' || data === 'menu' || data.startsWith('act:')) {
        return withTimeout(tgAction(cid, data.startsWith('act:') ? data.slice(4) : 'menu'), 25000, 'action');
      }
      if (await withTimeout(flowHooks.callback(cid, data), 20000, 'flow cb')) return;
      if (data === 'models') {
        const row = (await pool.query('SELECT model FROM tg_users WHERE chat_id=$1', [cid])).rows[0];
        return tgSendModelMenu(cid, row && row.model);
      }
      if (data.startsWith('mdl:')) {
        const key = data.slice(4);
        if (key === 'default') {
          await pool.query('UPDATE tg_users SET model=NULL WHERE chat_id=$1', [cid]);
          return tgSend(cid, 'تمام، رجعت للموديل الأساسي: Gemini ' + MODEL + (OPENROUTER_MODEL ? ' (والاحتياطي: ' + OPENROUTER_MODEL + ')' : ''));
        }
        let id = MODEL_MAP[key];
        if (!id) { try { await fetchFreeModels(true); } catch (e) { console.error('models refetch', e.message); } id = MODEL_MAP[key]; }
        if (!id) return tgSend(cid, 'القائمة اتغيرت. ابعت /models واختار من جديد.');
        await pool.query('INSERT INTO tg_users(chat_id,model) VALUES($1,$2) ON CONFLICT (chat_id) DO UPDATE SET model=$2', [cid, id]);
        return tgSend(cid, 'تمام، بقيت برد بموديل: ' + modelLabel(id) + '\n(لو وقع أو اتزنق هقولك وأرد من الأساسي)');
      }
      if (data === 'new') {
        await pool.query('DELETE FROM tg_messages WHERE chat_id=$1', [cid]);
        return tgSend(cid, 'بدأنا محادثة جديدة. اكتب طلبك.');
      }
      if (data.startsWith('agent:') && AGENTS[data.slice(6)]) {
        const k = data.slice(6);
        await pool.query('INSERT INTO tg_users(chat_id,agent) VALUES($1,$2) ON CONFLICT (chat_id) DO UPDATE SET agent=$2, last_seen=now()', [cid, k]);
        await pool.query('DELETE FROM tg_messages WHERE chat_id=$1', [cid]);
        return tgSend(cid, AGENTS[k].icon + ' ' + AGENTS[k].name + ' جاهز. اكتب طلبك.');
      }
      console.log('tg cb unknown', cid, data);
      return tgSend(cid, 'الزرار ده قديم. اضغط «الموديلات» من الكيبورد تحت أو ابعت /models.');
    })().catch(async e => {
      console.error('tg cb fail', cid, JSON.stringify(data).slice(0, 30), e.message);
      try { await tgSend(cid, 'معلش، الزرار «' + String(data).slice(0, 24) + '» مردش: ' + String(e.message).slice(0, 120) + '\nابعت /start لو عايز القائمة تاني.'); } catch (e2) { console.error('tg cb notify', e2.message); }
    });
    return;
  }
  const m = req.body && req.body.message;
  if (!m || !m.chat) return;
  const fullName = [m.from && m.from.first_name, m.from && m.from.last_name].filter(Boolean).join(' ');
  const bestPhoto = Array.isArray(m.photo) && m.photo.length ? m.photo[m.photo.length - 1] : null;
  const voiceFile = m.voice || m.audio;
  const docFile = m.document && m.document.mime_type && (m.document.mime_type === 'application/pdf' || m.document.mime_type.startsWith('image/')) ? m.document : null;
  (async () => {
    await dbReady;
    let mediaAtt = null;
    if (bestPhoto) mediaAtt = await tgDownloadFile(bestPhoto.file_id);
    else if (voiceFile) mediaAtt = await tgDownloadFile(voiceFile.file_id, voiceFile.mime_type || 'audio/ogg');
    else if (docFile) mediaAtt = await tgDownloadFile(docFile.file_id, docFile.mime_type);
    const cidS = String(m.chat.id);
    const said = (typeof m.text === 'string' ? m.text : '').trim();
    const actEarly = TG_ACTIONS[said] || tgMatchAction(said);
    if (actEarly) return tgAction(cidS, actEarly);
    if (await flowHooks.message(cidS, said)) return;
    const act = TG_ACTIONS[said] || tgMatchAction(said)
      || (/^(\/models|موديلات|الموديلات|models)$/i.test(said) ? 'models' : '')
      || (/^\/image/i.test(said) ? 'image' : '')
      || (/^\/voice/i.test(said) ? 'voice' : '')
      || (/^(\/new|جديد|new)$/i.test(said) ? 'new' : '')
      || (/^(\/agents|المساعدين)$/i.test(said) ? 'agents' : '')
      || (/^(\/help|help|مساعدة)$/i.test(said) ? 'help' : '')
      || (/^(\/more|المزيد|more)$/i.test(said) ? 'more' : '');
    if (act) return tgAction(cidS, act);
    await botHandle({
      channel: 'tg',
      userId: m.chat.id,
      userName: fullName || (m.from && m.from.username) || null,
      msgId: m.message_id,
      isText: typeof m.text === 'string',
      rawText: m.text || m.caption || '',
      mediaAtt,
      send: tgSend,
      sendMenu: tgSendMenuInline,
      sendPhoto: tgSendPhoto,
      sendAudio: tgSendAudio,
      sendVoice: tgSendVoice,
    });
  })().catch(e => console.error('tg', e));
});
async function setupTelegramWebhook() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const baseUrl = (process.env.TG_WEBHOOK_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
  if (!token || !baseUrl) return;
  try {
    const whInfo = async () => {
      const ri = await fetch('https://api.telegram.org/bot' + token + '/getWebhookInfo').then(x => x.json()).catch(() => ({}));
      const i = (ri && ri.result) || {};
      return { ok: Boolean(ri && ri.ok), err: (ri && ri.description) || '', url: i.url || '', pending: i.pending_update_count || 0, last_error: i.last_error_message || '', last_error_date: i.last_error_date || 0, allowed: i.allowed_updates || null, ip: i.ip_address || '', max_conn: i.max_connections || 0 };
    };
    const me = await fetch('https://api.telegram.org/bot' + token + '/getMe').then(x => x.json()).catch(() => ({}));
    console.log('tg me', JSON.stringify({ ok: Boolean(me && me.ok), id: (me.result && me.result.id) || 0, username: (me.result && me.result.username) || '' }));
    console.log('tg wh before', JSON.stringify(await whInfo()));
    const del = await fetch('https://api.telegram.org/bot' + token + '/deleteWebhook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ drop_pending_updates: false }) }).then(x => x.json()).catch(() => ({}));
    console.log('tg deleteWebhook', JSON.stringify({ ok: Boolean(del && del.ok), err: (del && del.description) || '' }));
    await new Promise(r => setTimeout(r, 400));
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await fetch('https://api.telegram.org/bot' + token + '/setWebhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: baseUrl + '/tg-webhook',
          secret_token: TG_SECRET,
          drop_pending_updates: false,
          allowed_updates: ['message', 'edited_message', 'callback_query'],
        }),
      });
      const txt = await r.text().catch(() => '');
      console.log('tg setWebhook', r.status, txt);
      if (r.ok && /"ok":true/.test(txt)) break;
      await new Promise(x => setTimeout(x, 800));
    }
    await new Promise(r => setTimeout(r, 500));
    console.log('tg wh after', JSON.stringify(await whInfo()));
    const cmds = { commands: [
      { command: 'models', description: 'اختار الموديل اللي يرد بيه' },
      { command: 'image', description: 'ارسم صورة' },
      { command: 'voice', description: 'رد صوتي شغال/مقفول' },
      { command: 'new', description: 'محادثة جديدة' },
      { command: 'help', description: 'مساعدة' },
    ] };
    const r2 = await fetch('https://api.telegram.org/bot' + token + '/setMyCommands', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cmds),
    });
    console.log('tg setMyCommands', r2.status, await r2.text().catch(() => ''));
    const r3 = await fetch('https://api.telegram.org/bot' + token + '/setChatMenuButton', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ menu_button: { type: 'commands' } }),
    });
    console.log('tg setChatMenuButton', r3.status, await r3.text().catch(() => ''));
  } catch (e) { console.error('tg setWebhook err', e.message); }
}
app.get('/healthz', (req, res) => res.send('ok ' + (process.env.RENDER_GIT_COMMIT || 'dev')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
const port = process.env.PORT || 3000;
app.listen(port, () => { console.log('up on', port, 'build', process.env.RENDER_GIT_COMMIT || 'dev'); });
dbReady.then(() => setupTelegramWebhook()).catch(e => console.error('db init failed', e.message));
