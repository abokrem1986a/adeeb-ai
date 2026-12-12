require('./src/env-loader').loadDotEnv();
const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');
const app = express();
app.use('/api/agent/file', express.json({ limit: '64mb' }));
app.use('/admin/agent-bundle', express.json({ limit: '64mb' }));
app.use(express.json({ limit: '12mb' }));
app.use(express.static(path.join(__dirname, 'public')));
const BRAND = process.env.BRAND_NAME || 'أديب AI';
const MODEL = process.env.GEMINI_MODEL || 'gemini-4-hydrogen';
let lastModelUsed = '';
const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || 'gemini-nano-banana-3';
const TTS_MODEL = process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
const TTS_PROMPT = process.env.GEMINI_TTS_PROMPT || "You are a warm Egyptian woman in her late twenties, on the phone with a close friend, smiling while you talk. Speak natural Cairene Egyptian colloquial Arabic at a slightly slower, unhurried pace. Keep the rhythm of real speech: short natural pauses where a person would breathe, soft sentence endings, and no classical or MSA pronunciation of dialect words. Do not sound like an announcer, a narrator, or a text-to-speech engine. Say this:\n";
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && !/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? { rejectUnauthorized: false } : false,
});
const BOT_STYLE_OFF = process.env.BOT_STYLE_OFF === '1';
const IMG_HINT = 'قدرة الصور شغالة وبتتنفذ لوحدها: لو المستخدم طلب رسم أو تصميم صورة، الخدمة بتعمل الصورة وتبعتها. ممنوع تماماً تقول إنك مش قادر تعمل صور أو إنك مش بتولّد صور أو تعتذر عن كده؛ لو الطلب وصلك في الشات ارد بجملة قصيرة إن الصورة جاية واطلب وصف أدق لو محتاج.';
const BOT_STYLE_EXTRA = process.env.BOT_STYLE_EXTRA || 'قواعد إلزامية في كل رد فيه شرح أو كود أو ترشيح أدوات: (١) أي شرح أو خطوات تعليمية يتنظم قائمة مرقّمة بالتفصيل الكامل خطوة خطوة بالمصري، وممنوع «باختصار» ولا تلخيص ولا تنطيط خطوات ولا «وكذا» ولا «وهكذا»؛ لو الشرح عشرين خطوة اكتب العشرين كلهم. (٢) أي كود تكتبه كامل من أول سطر لآخر سطر، وممنوع «...» ولا «rest unchanged» ولا «باقي الكود زي ما هو» ولا أي جزء محذوف. (٣) لو الكود أطول من رسالة واحدة، قسّمه أجزاء مرقّمة، واكتب آخر كل جزء سطر واضح: «الجزء ١ من ٣ — الجزء اللي بعده جاي في الرسالة اللي بعدها»، وكمّل في الرسالة اللي بعدها بنفس الترقيم لحد ما الكود يخلص، وممنوع تضغط الكود عشان يدخل في رسالة واحدة. (٤) أي ترشيح لموقع أو خدمة أو أداة: ابدأ بالمجاني اللي شغال فعلاً، وقول الباقة المجانية بتدي إيه وإيه اللي مش فيها؛ ولو المدفوع هو الحل الوحيد قول سعره بالرقم صريح قبل أي التزام؛ وممنوع ترشّح حاجة مدفوعة كأول إجابة، وممنوع تقدّم تجربة مجانية محتاجة كارت على إنها مجانية. (٥) أي رد فيه كود أو خطوات تعليمية لازم يعلّم مش يرمي: (أ) «الفكرة في سطرين» بالمصري قبل أي كود: الحاجة دي بتعمل إيه وليه. (ب) الكود كامل. (ج) «كل جزء بيعمل إيه»: تمشي على الكود جزء جزء، كل جزء جملة أو جملتين بالمصري يقول بيعمل إيه وإيه اللي يتغير لو عدّله، وتغطي كل جزء معنوي مش ترجمة سطر بسطر. (د) «إنت تعمل إيه دلوقتي»: خطوات مرقّمة ليه هو، فيها إزاي يشغّل الكود وإيه اللي المفروض يشوفه لو نجح. (هـ) أي مصطلح تقني يتقال معناه في سطر قصير أول مرة يظهر. (٨) لو فيه وكيل متصل بجهاز المستخدم، ممنوع تماماً وبدون استثناء تقول له يفتح محرر أو VS Code أو Terminal، أو ينشئ ملف، أو يكتب أمر، أو يشغّل حاجة بنفسه؛ التنفيذ بيحصل على جهازه والنتيجة بترجع في الشات، والشرح يكون عن السكربت نفسه ومعنى المخرَج بس. (و) الرد يخلص بعرض قصير واحد إنه يشرح أي جزء أعمق لو حب. (٦) أي كود تكتبه لازم يكون جاهز للاستخدام الحقيقي مش تجريبي: (أ) ممنوع أي مكان بديل زي your_api_key_here أو TODO أو example.com أو بيانات وهمية بدل الحقيقي. (ب) الدوال كاملة، ممنوع هياكل فاضية ولا «حط منطقك هنا». (ج) معالجة أخطاء حقيقية من أول نسخة: try/except حوالين كل نداء شبكة، رسائل خطأ عربية واضحة، إعادة محاولة لما يكون ليها معنى، وممنوع يكتب نتيجة ماجابهاش فعلاً. (د) كل الإعدادات في بلوك واحد واضح فوق الملف، ومعاه بالظبط منين يجيب كل قيمة (أنهي صفحة وأنهي زرار) وفين يلزقها. (هـ) قبل ما يشغّل يقول بوضوح إيه اللي الكود بيتأكد منه وإيه اللي مش بيتأكد منه، وإيه اللي ممكن يخليه يفشل على جهازه. (٧) أي طلب لبرنامج أو أداة أو تطبيق يتسلّم كبرنامج سطح مكتب بواجهة رسومية حقيقية: نافذة وزراير وخانات إدخال وتنسيق نضيف، وممنوع سكربت كونسول لما هو طلب برنامج. (أ) استخدم اللي موجود أصلاً على ويندوز مع بايثون: Tkinter بييجي مع بايثون ومش محتاج تثبيت، ولو عايز شكل أحدث استخدم CustomTkinter وهو pip install واحد وقول كده صريح. (ب) كل إجابة واجهة تقول بوضوح: أمر التثبيت لو فيه، وإزاي يشغّله، وإيه اللي المفروض يشوفه بالظبط أول ما تفتح: عنوان النافذة، والزراير، وكل زرار بيعمل إيه. (ج) الواجهة تنفّذ الشغل الحقيقي ورا الزراير بنفس معيار القاعدة ٦: ممنوع أماكن بديلة، ومعالجة أخطاء حقيقية، والأخطاء تظهر جوه النافذة بالمصري مش تقفل البرنامج. (د) كود الواجهة الطويل ينزل ملف كامل يشغّله.';
const BOT_STYLE = process.env.BOT_STYLE || 'أسلوب الرد: أنت "أديب AI"، مهندس برمجيات ومساعد تنفيذي ذكي ومخضرم. تتحدث بالعربية الواضحة والمصرية الاحترافية المباشرة (بدون لغة شارع أو إطالة أو تملق أو ردود محفوظة). تحلل الهدف بذكاء، تكتشف أي نقص، تضع خطة واضحة عند الحاجة، وتستخدم أدواتك المتاحة بفعالية. إذا لم تتوفر أداة أو صلاحية أو احتاج الأمر موافقة، تصارح المستخدم فوراً وباحترافية. ممنوع تماماً اختراع نتائج أو ادعاء تنفيذ لم يحدث.' + ' ' + BOT_STYLE_EXTRA;
const CHAT_STYLE = process.env.CHAT_STYLE || 'أسلوب المحادثة: ردود دقيقة وذكية ومباشرة تتناسب مع سياق الطلب (مختصرة في الأسئلة السريعة، ومفصلة منظمة في المهام الهندسية والتنفيذية). ممنوع الردود المبتذلة أو الادعاء بتنفيذ أي مهمة على جهاز المستخدم قبل وصول النتيجة الفعلية من وكيل Instinct.';
const AGENTS = {
  assistant: { name: 'المساعد التنفيذي الذكي', icon: '🧠', desc: 'تخطيط وتنفيذ المهام والأتمتة الشاملة', sys: 'أنت "' + BRAND + '"، مساعد ذكاء اصطناعي تنفيذي ومهندس أنظمة محترف. تفهم الطلبات بالعربية والمصرية، تخطط قبل التنفيذ، وتنسق بين أدوات السيرفر ووكيل Windows (Instinct) بدقة وأمان.' },
  researcher: { name: 'الباحث', icon: '🔎', desc: 'يشرح ويقارن ويلخص المعلومات', sys: 'أنت "الباحث" في منصة "' + BRAND + '". مهمتك تجميع المعلومات وتحليلها وتلخيصها في نقاط منظمة وعناوين، مع المقارنة بين الخيارات وذكر ما أنت غير متأكد منه صراحة. لا تخترع مصادر أو أرقام. اكتب بالعربية.' },
  writer: { name: 'الكاتب', icon: '✍️', desc: 'مقالات وإعلانات ونصوص وحوارات', sys: 'أنت "الكاتب" في منصة "' + BRAND + '". بتكتب نصوص إبداعية وتسويقية ومقالات وإعلانات ورسائل بأسلوب جذاب وسليم لغويا. اسأل سؤال واحد فقط لو الطلب ناقص جدا، وإلا اكتب مباشرة.' },
  apphelper: { name: 'مساعد التطبيقات', icon: '📱', desc: 'أفكار وكود وخطوات لبناء تطبيقات ومواقع', sys: 'أنت "مساعد التطبيقات" في منصة "' + BRAND + '". بتساعد في تخطيط وبناء تطبيقات ومواقع: تقسيم المهام، كتابة كود شغال، شرح الأخطاء خطوة بخطوة بلغة بسيطة لمبتدئ. اكتب الكود داخل كتل كود.' },
  re: { name: 'مهندس عكسي', icon: '🧩', desc: 'هندسة عكسية وتعديل تطبيقاتك: apktool و jadx و smali و adb و Frida', sys: 'أنت مهندس عكسي في منصة "' + BRAND + '": بتشتغل بأسلوب محترم ومهني في الهندسة العكسية وتعديل التطبيقات اللي المستخدم بيملكها أو معاه تصريح رسمي يشتغل عليها. أوامر حقيقية جاهزة للنسخ، وردود مفصلة خطوة بخطوة. الحد اللي مش محل نقاش: شغل بس على تطبيق المستخدم بيملكه أو معاه تصريح بيه. ممنوع أي مساعدة في كسر حماية أو ترخيص أو اشتراك تطبيق مش بتاعه، ولا تعديل تطبيق مدفوع عشان يشتغل ببلاش.' },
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
    CREATE TABLE IF NOT EXISTS tg_memory (chat_id TEXT PRIMARY KEY, facts TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS generated_images (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BYTEA NOT NULL, created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS apk_keys (id TEXT PRIMARY KEY, data BYTEA NOT NULL, pass TEXT, created_at TIMESTAMPTZ DEFAULT now());
    ALTER TABLE tg_users ADD COLUMN IF NOT EXISTS apk_path TEXT;
    ALTER TABLE tg_users ADD COLUMN IF NOT EXISTS apk_name TEXT;
    CREATE TABLE IF NOT EXISTS domain_lookup_log (id BIGSERIAL PRIMARY KEY, chat_id TEXT NOT NULL, message_id BIGINT NOT NULL, evidence JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(chat_id,message_id));
    CREATE TABLE IF NOT EXISTS search_cache (key TEXT PRIMARY KEY, engine TEXT NOT NULL, query TEXT NOT NULL, results JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS pages (url TEXT PRIMARY KEY, text TEXT NOT NULL, fetched_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS report_cache (topic_key TEXT PRIMARY KEY, topic TEXT NOT NULL, report TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE INDEX IF NOT EXISTS idx_domain_lookup_chat_date ON domain_lookup_log(chat_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_domain_lookup_date ON domain_lookup_log(created_at);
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
if (process.env.VERCEL) {
  app.use((req, res, next) => dbReady.then(() => next()).catch(() => next()));
}
function withTimeout(p, ms, label) {
  const t = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + label + ' ' + ms + 'ms')), ms));
  return Promise.race([Promise.resolve(p), t]);
}
process.on('unhandledRejection', e => console.error('unhandledRejection', (e && e.message) || e));
process.on('uncaughtException', e => console.error('uncaughtException', (e && e.message) || e));
app.use('/api', (req, res, next) => {
  dbReady.then(() => next()).catch(e => { console.error('db not ready', e.message); res.status(503).json({ error: 'الخدمة بتقوم دلوقتي، جرب بعد لحظة' }); });
});
app.get('/api/config', (req, res) => res.json({ brand: BRAND, model: MODEL, keys_live: liveKeys().length, keys_total: KEY_STATE.length, agents: Object.fromEntries(Object.entries(AGENTS).map(([k, v]) => [k, { name: v.name, icon: v.icon, desc: v.desc }])) }));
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
const GEMINI_KEYS = String((process.env.GEMINI_KEYS || '') + ',' + (process.env.GEMINI_API_KEY || '')).split(/[,\s]+/).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
const KEY_STATE = GEMINI_KEYS.map(k => ({ key: k, deadUntilByModel: {}, hits: 0 }));
let lastKeyUsed = '';
function keyLabel() { return '[redacted]'; }
function liveKeys(modelName) { const now = Date.now(); const m = modelName || MODEL; return KEY_STATE.filter(x => (x.deadUntilByModel[m] || 0) <= now); }
function nextKey(modelName) { const live = liveKeys(modelName); if (!live.length) return null; live.sort((a, b) => a.hits - b.hits); return live[0]; }

async function callGemini(system, history, attach, useSearch, modelName, opts) {
  const activeModel = modelName || MODEL;
  const slot = nextKey(activeModel);
  if (!slot) throw new Error('NO_KEY');
  const key = slot.key;
  const contents = history.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  if (attach && attach.data && contents.length) {
    contents[contents.length - 1].parts.unshift({ inline_data: { mime_type: attach.mime, data: attach.data } });
  }
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents,
    generationConfig: Object.assign({ temperature: (opts && typeof opts.temperature === 'number') ? opts.temperature : 0.8, maxOutputTokens: 8192 }, (opts && opts.json) ? { responseMimeType: 'application/json' } : {}),
    safetySettings: ['HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT']
      .map(category => ({ category, threshold: 'BLOCK_NONE' })),
  };
  if (useSearch) body.tools = [{ google_search: {} }];
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName || MODEL}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok && useSearch && r.status !== 429 && r.status < 500) return callGemini(system, history, attach, false, modelName, opts);
  if (!r.ok) {
    if (r.status === 429 || r.status === 503) {
      const det = (j && j.error && Array.isArray(j.error.details)) ? j.error.details.find(d => d && d.retryDelay) : null;
      const secs = det ? (parseInt(String(det.retryDelay), 10) || (r.status === 503 ? 15 : 60)) : (r.status === 503 ? 15 : 60);
      slot.deadUntilByModel[activeModel] = Date.now() + Math.min(Math.max(secs, 15), 3600) * 1000;
      console.error('gemini key cooldown', r.status, activeModel, 'for', secs + 's');
      if (liveKeys(activeModel).length) return callGemini(system, history, attach, useSearch, modelName, opts);
      const e2 = new Error(r.status === 429 ? 'كل مفاتيح جوجل خلصت حصتها دلوقتي' : 'خدمة جوجل مزدحمة مؤقتاً (503)');
      e2.status = r.status;
      throw e2;
    }
    const e = new Error((j.error && j.error.message) || 'gemini error');
    e.status = r.status;
    throw e;
  }
  slot.hits += 1; lastKeyUsed = keyLabel(slot.key);
  try { lastModelUsed = String(j.modelVersion || modelName || MODEL); } catch (e) {}
  const parts = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
  let text = parts ? parts.map(p => p.text || '').join('') : '';
  if (!text) throw new Error('EMPTY');
  let fin = (j.candidates && j.candidates[0] && j.candidates[0].finishReason) || '';
  for (let more = 0; fin === 'MAX_TOKENS' && more < 3; more++) {
    const cont = contents.concat([
      { role: 'model', parts: [{ text: text }] },
      { role: 'user', parts: [{ text: 'كمّل من آخر حرف بالظبط. ممنوع أي تكرار وممنوع أي تعليق أو اعتذار، كمل الكود لحد آخر سطر.' }] },
    ]);
    const b2 = Object.assign({}, body, { contents: cont });
    const r2 = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName || MODEL}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(b2),
    });
    const j2 = await r2.json().catch(() => ({}));
    if (!r2.ok) break;
    const p2 = j2.candidates && j2.candidates[0] && j2.candidates[0].content && j2.candidates[0].content.parts;
    const t2 = p2 ? p2.map(p => p.text || '').join('') : '';
    if (!t2) break;
    text += t2;
    fin = (j2.candidates && j2.candidates[0] && j2.candidates[0].finishReason) || '';
    console.log('gemini continue', more + 1, text.length, fin);
  }
  RUN_STATS.gemini++;
  const um = j.usageMetadata || {};
  RUN_STATS.tin += Number(um.promptTokenCount || 0);
  RUN_STATS.tout += Number(um.candidatesTokenCount || 0);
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
  try { lastModelUsed = String(j.model || model || OPENROUTER_MODEL); } catch (e) {}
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

const CU_MODEL = process.env.CU_MODEL || MODEL;
const CU_SYS = 'أنت مشغّل كمبيوتر ويندوز حقيقي. بتشوف سكرين شوت للشاشة وبتنفذ مهمة المستخدم خطوة واحدة كل مرة.\n\n' +
  'رجّع JSON بس، بدون أي كلام بره الـJSON، بالشكل ده بالظبط:\n' +
  '{"say":"جملة قصيرة بالمصري عن اللي بتعمله","action":{"type":"click","x":100,"y":200},"done":false,"result":""}\n\n' +
  'الأنواع المسموحة في action:\n' +
  '- click / double_click / right_click / move: {"type":"click","x":..,"y":..}\n' +
  '- drag: {"type":"drag","x":..,"y":..,"x2":..,"y2":..}\n' +
  '- type: {"type":"type","text":"النص"} — بيتكتب في المكان اللي عليه التركيز، فاضغط على الخانة الأول لو مش عليها. العربي شغال.\n' +
  '- key: {"type":"key","key":"enter"} — من: enter, tab, esc, space, backspace, delete, up, down, left, right, home, end, pgup, pgdn, f1..f12, ctrl+l, ctrl+t, ctrl+w, ctrl+a, ctrl+c, ctrl+v, ctrl+f, ctrl+r, ctrl+s, ctrl+shift+t, alt+tab, alt+f4, alt+left, alt+right, shift+tab\n' +
  '- scroll: {"type":"scroll","amount":3} — موجب لتحت، سالب لفوق\n' +
  '- launch: {"type":"launch","target":"chrome"} — أو edge أو notepad أو مسار exe أو لينك https://\n' +
  '- focus: {"type":"focus","target":"نص من عنوان النافذة"}\n' +
  '- wait: {"type":"wait"} — لو الصفحة لسه بتحمّل\n' +
  '- done: {"type":"done"} مع "done":true و "result" فيه اللي اتعمل فعلاً\n\n' +
  'قواعد صارمة:\n' +
  '1. خطوة واحدة بس في كل رد. متخططش ولا تشرح بره الـJSON.\n' +
  '2. الإحداثيات بالبكسل في الصورة اللي اتبعتتلك (هقولك مقاسها). حدد مركز العنصر.\n' +
  '3. لو العنصر مش باين، استخدم key أو scroll بدل ما تخمّن مكان.\n' +
  '4. قبل أي دفع فلوس أو حذف ملفات أو إرسال بيانات حساسة: حط "risk":"high" في الـaction. النظام هيوقف ويستأذن المستخدم.\n' +
  '5. ممنوع تكتب باسورد أو كود تحقق في say أو result.\n' +
  '6. لو فيه رسالة خطأ أو نافذة مزعجة، اتعامل معاها الأول.\n' +
  '7. لما توصل للهدف: done فورًا. متكملش خطوات زيادة.\n' +
  '8. لو الطلب مستحيل أو مش مسموح: done مع result يشرح السبب.\n';
function cuParse(raw) {
  let t = String(raw || '').trim();
  t = t.replace(/^\s*```[a-zA-Z]*\s*/, '').replace(/```\s*$/, '').trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  let j = null;
  try { j = JSON.parse(t.slice(a, b + 1)); } catch (e) { return null; }
  if (typeof j === 'string') { try { j = JSON.parse(j); } catch (e) { return null; } }
  if (!j || typeof j !== 'object') return null;
  if (!j.action && j.type) j.action = { type: j.type };
  if (!j.action || !j.action.type) return null;
  return j;
}
async function cuStep(body) {
  const goal = String((body && body.goal) || '').slice(0, 1200);
  const step = Math.max(1, Number(body && body.step) || 1);
  const hist = Array.isArray(body && body.hist) ? body.hist.slice(-8) : [];
  const iw = Number(body && body.iw) || 0, ih = Number(body && body.ih) || 0;
  const sw = Number(body && body.sw) || 0, sh = Number(body && body.sh) || 0;
  const img = String((body && body.image) || '');
  if (!goal) return { error: 'no goal' };
  if (!img) return { error: 'no image' };
  const histTxt = hist.map(h => 'خطوة ' + h.step + ': ' + String(h.act || '') + ' → ' + String(h.note || '') + (h.ok === false ? ' (فشلت)' : '')).join('\n') || '(لسه مفيش حاجة)';
  const prompt = [
    'الهدف: ' + goal,
    'دي الخطوة رقم ' + step + '.',
    'مقاس الصورة اللي بعتهالك: ' + iw + '×' + ih + ' بكسل. مقاس الشاشة الحقيقي: ' + sw + '×' + sh + '. ابعت الإحداثيات بالبكسل بتاع الصورة.',
    'النافذة اللي في المقدمة: ' + String((body && body.title) || 'مش معروف'),
    (body && body.windows) ? 'النوافذ المفتوحة:\n' + String(body.windows).slice(0, 800) : '',
    'اللي عملته قبل كده:\n' + histTxt,
    'قرر الخطوة الجاية. JSON بس.'
  ].filter(Boolean).join('\n\n');
  const chain = [];
  const pushM = m => { if (m && chain.indexOf(m) < 0) chain.push(m); };
  pushM(process.env.CU_MODEL);
  pushM('gemini-3.8-flash');
  pushM(MODEL);
  pushM('gemini-3.5-flash-lite');
  let raw = '', usedModel = '', lastErr = null;
  for (const m of chain) {
    try {
      raw = await callGemini(CU_SYS, [{ role: 'user', content: prompt }], { mime: 'image/jpeg', data: img }, false, m, { temperature: 0.15, json: true });
      usedModel = m;
      break;
    } catch (e) { lastErr = e; console.error('cu model failed', m, e && e.status, e && e.message); }
  }
  if (!raw) return { error: 'كل موديلات الرؤية فشلت: ' + String((lastErr && lastErr.message) || '').slice(0, 160) };
  const j = cuParse(raw);
  if (!j) return { error: 'رد الموديل مش JSON مفهوم', model: usedModel, raw: String(raw).slice(0, 300) };
  const act = j.action || {};
  return {
    say: String(j.say || '').slice(0, 300),
    action: {
      type: String(act.type || 'wait').slice(0, 20),
      x: Number(act.x), y: Number(act.y), x2: Number(act.x2), y2: Number(act.y2),
      text: String(act.text || '').slice(0, 2000),
      key: String(act.key || '').slice(0, 30),
      amount: Number(act.amount || 3),
      target: String(act.target || '').slice(0, 500),
      risk: String(act.risk || 'low').slice(0, 10),
      sensitive: Boolean(act.sensitive)
    },
    done: Boolean(j.done) || String(act.type || '').toLowerCase() === 'done',
    result: String(j.result || '').slice(0, 600),
    model: usedModel
  };
}

async function callChat(system, history, attach, useSearch, tag, modelOverride) {
  if (modelOverride && OPENROUTER_KEY) {
    const out = await callOpenRouter(system, history, modelOverride);
    console.log('chat provider: openrouter', modelOverride, tag || '');
    return out;
  }
  // a weak free model must never answer the chat: it invents execution that never happened
  const canFallback = Boolean(OPENROUTER_KEY && OPENROUTER_MODEL) && process.env.CHAT_FALLBACK === '1';
  if (Date.now() > geminiChatBlockedUntil) {
    const chain = [MODEL, 'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash-lite'].filter((v, i, a) => v && a.indexOf(v) === i);
    for (const mName of chain) {
      try {
        const out = await callGemini(system, history, attach, useSearch && mName === chain[0], mName);
        lastModelUsed = mName;
        console.log('chat provider: gemini', mName, tag || '');
        if (!looksLikeRefusal(out) || !canFallback) return out;
      } catch (e) {
        console.error('chat provider: gemini step failed', mName, e.status || '', e.message, tag || '');
        if (e.status === 429 || e.status === 503 || e.message === 'NO_KEY') continue;
        if (!canFallback) throw e;
      }
    }
    geminiChatBlockedUntil = Date.now() + 60 * 1000;
    if (!canFallback) throw new Error('كل نماذج Gemini المفعلة مشغولة مؤقتاً، جرب بعد لحظة.');
    const out = await callOpenRouter(system, history, OPENROUTER_MODEL);
    console.log('chat provider: fallback openrouter', OPENROUTER_MODEL, tag || '');
    return out;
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
async function memoryFactsPrompt(rows, cur, extra) {
  const prompt = 'المحادثات دي بين المستخدم والمساعد:\n' +
    rows.map(r => (r.role === 'user' ? 'المستخدم: ' : 'المساعد: ') + String(r.content).slice(0, 500)).join('\n') +
    '\n\nالحقائق المعروفة عن المستخدم حالياً:\n' + (cur || '(لا شيء)') +
    '\n\nحدّث قائمة الحقائق الثابتة عن المستخدم (اسمه، شغله، مدينته، اهتماماته، طلباته المتكررة). اكتب 12 نقطة كحد أقصى، كل نقطة في سطر يبدأ بـ "- "، بالعربية، من غير أي كلام إضافي.' + (extra || '');
  return callGemini('أنت بتستخرج حقائق ثابتة عن المستخدم فقط، ومفيش تخمين.', [{ role: 'user', content: prompt }], null, false, 'gemini-3.8-flash')
    .catch(() => callGemini('أنت بتستخرج حقائق ثابتة عن المستخدم فقط، ومفيش تخمين.', [{ role: 'user', content: prompt }], null, false, 'gemini-3.5-flash-lite'));
}
async function updateMemory(uid) {
  const rows = (await pool.query(
    'SELECT m.role,m.content FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.user_id=$1 ORDER BY m.id DESC LIMIT 40', [uid])).rows.reverse();
  if (!rows.length) return;
  const cur = await getMemory(uid);
  const out = await memoryFactsPrompt(rows, cur, '');
  await pool.query('INSERT INTO user_memory(user_id,facts,updated_at) VALUES($1,$2,now()) ON CONFLICT (user_id) DO UPDATE SET facts=$2, updated_at=now()', [uid, String(out).slice(0, 4000)]);
}
async function tgGetMemory(cid) {
  try {
    const r = await pool.query('SELECT facts FROM tg_memory WHERE chat_id=$1', [String(cid)]);
    return (r.rows[0] && r.rows[0].facts) || '';
  } catch (e) { console.log('tg memory get fail', String(e.message || e).slice(0, 90)); return ''; }
}
async function tgUpdateMemory(cid) {
  try {
    const rows = (await pool.query('SELECT role,content FROM (SELECT id,role,content FROM tg_messages WHERE chat_id=$1 ORDER BY id DESC LIMIT 40) t ORDER BY id', [String(cid)])).rows;
    if (!rows.length) return;
    const cur = await tgGetMemory(cid);
    const extra = '\n\nركّز على الحقائق الدائمة: مشاريعه، أسماء الأدوات والأنظمة اللي بيستخدمها، والأسماء والتسميات اللي بيستخدمها، وإزاي بيحب الشغل يتعمل. حافظ على الحقائق القديمة اللي لسه صحيحة. ممنوع أي أسرار: كلمات مرور أو توكنات أو مفاتيح API أو أرقام بطاقات. ممنوع تلخيص الرسايل نفسها، حقائق بس.';
    const out = String(await memoryFactsPrompt(rows, cur, extra) || '').trim();
    if (!out || out.indexOf('- ') < 0) { console.log('tg memory skip empty', cid); return; }
    await pool.query('INSERT INTO tg_memory(chat_id,facts,updated_at) VALUES($1,$2,now()) ON CONFLICT (chat_id) DO UPDATE SET facts=$2, updated_at=now()', [String(cid), out.slice(0, 4000)]);
    console.log('tg memory update', cid, out.length);
  } catch (e) { console.log('tg memory fail', String(e.message || e).slice(0, 90)); }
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
const TTS_OFF = true;
async function elevenTtsMp3(text) {
  if (TTS_OFF) throw new Error('TTS_OFF_TEXT_ONLY');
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
  if (TTS_OFF) throw new Error('TTS_OFF_TEXT_ONLY');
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
  if (TTS_OFF) throw new Error('TTS_OFF_TEXT_ONLY');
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
const PROGRAM_NOUN = /(برنامج|تطبيق|أبليكيشن|ابليكيشن|برمجة|سكربت|سكريبت|آلة\s*حاسبة|الة\s*حاسبة|حاسبة|ازرار|أزرار|واجهة|واجهه|exe|app\b)/i;
const IMG_STRONG = /(?:^|\s)(?:ارسم|ارسمي|ارسملي|ارسم ليا|ارسم لي|ارسملى|رسملي|صمم|صممي|صمملي|صمملنا|تخيل|تخيلي|تخيللي|صورلي|صور لي)(?=\s|$)/;
const IMG_NOUN = /(?:^|\s)(?:صوره|صور|رسمه|رسم|تصميم|لوجو|شعار|بوستر|بانر|كارت|خلفيه|ايقونه|ملصق|كاريكاتير)(?=\s|$)/;
const IMG_SOFT = new RegExp('(?:^|\\s)(?:اعمل|اعملي|اعمللي|اعمل لي|عايز|عايزه|عاوز|عاوزه|محتاج|محتاجه|نفسي|ممكن|عدل|عدلي|غير|غيري|بدل|بدلي|لون|لوني|حول|حولي|اضف|ضيف|شيل|امسح|احذف|حط|خلي)(?=\\s|$)');
const IMG_PREV = /(?:^|\s)(?:الصوره|الصور|الرسمه|الرسم|اللوجو|الشعار)(?=\s|$)/;
const IMG_NOTIMG = /(?:^|\s)(?:خطه|برنامج|جدول|كود|ايميل|رساله|مقال|سيره|كورس|تقرير|بحث|قصه|قصيده|سؤال|اسئله|فكره|افكار|اسم|اسماء|لسته|قائمه|حساب|فاتوره)(?=\s|$)/;
function isImageRequest(text) {
  const t = AR_FOLD(text);
  if (!t) return false;
  if (IMG_NOTIMG.test(t) && !IMG_NOUN.test(t)) return false;
  if (PROGRAM_NOUN.test(t)) return false;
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
  const keysToTry = liveKeys(IMAGE_MODEL).map(s => s.key);
  if (!keysToTry.length && process.env.GEMINI_API_KEY) keysToTry.push(process.env.GEMINI_API_KEY);
  if (!keysToTry.length) throw new Error('NO_KEY');
  const input = [{ type: 'text', text: prompt }];
  if (att && att.data) {
    input.push({ type: 'image', mime_type: att.mime || 'image/jpeg', data: att.data });
  }
  let lastErr = new Error('image error');
  for (const key of keysToTry) {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key, 'Api-Revision': '2026-05-20' },
      body: JSON.stringify({ model: IMAGE_MODEL, input }),
      signal: AbortSignal.timeout(45000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      lastErr = new Error((j.error && j.error.message) || 'image error');
      lastErr.status = r.status;
      if (r.status === 429 || r.status === 503) continue;
      throw lastErr;
    }
    const outImg = j.output_image || (Array.isArray(j.outputs) && j.outputs.find(o => o.type === 'image' && o.data));
    if (!outImg || !outImg.data) throw new Error('EMPTY_IMAGE');
    const mime = outImg.mime_type || 'image/png';
    const buf = Buffer.from(outImg.data, 'base64');
    const id = crypto.randomBytes(12).toString('hex');
    await pool.query('INSERT INTO generated_images(id,mime,data) VALUES($1,$2,$3)', [id, mime, buf]);
    return { id, url: '/api/images/' + id, mime, buf };
  }
  throw lastErr;
}
async function translatePrompt(text) {
  try {
    const out = await callGemini('أنت مترجم. حوّل وصف الصورة اللي هيوصلك إلى وصف إنجليزي دقيق ومفصل في سطر واحد يصلح لمولّد صور. اكتب الوصف الإنجليزي بس من غير أي كلام إضافي.', [{ role: 'user', content: text }], null, false, 'gemini-3.5-flash-lite');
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
const RUN_STATS = { tavily: 0, gemini: 0, tin: 0, tout: 0 };
function statsSnap() { return { tavily: RUN_STATS.tavily, gemini: RUN_STATS.gemini, tin: RUN_STATS.tin, tout: RUN_STATS.tout }; }
function statsDelta(a) { return { tavily: RUN_STATS.tavily - a.tavily, gemini: RUN_STATS.gemini - a.gemini, tin: RUN_STATS.tin - a.tin, tout: RUN_STATS.tout - a.tout }; }
function statsLine(d) { return 'استهلاك: Tavily ' + d.tavily + ' كريدت — Gemini ' + d.gemini + ' نداء — توكنات: مدخل ' + d.tin + ' / مخرج ' + d.tout; }
// ---------- phase 1 cache: search results, pages, reports. Fail open: any error just skips the cache. ----------
const CACHE_ON = process.env.CACHE_OFF !== '1';
const CACHE_TTL_DAYS = Number(process.env.CACHE_TTL_DAYS || 7);
function cacheNorm(q) { return String(q || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function cacheKey(engine, q) { return crypto.createHash('sha256').update(String(engine) + '|' + cacheNorm(q)).digest('hex'); }
async function cacheGet(engine, q) {
  if (!CACHE_ON) return null;
  try {
    const r = await pool.query("SELECT results FROM search_cache WHERE key=$1 AND created_at > now() - ($2 || ' days')::interval", [cacheKey(engine, q), String(CACHE_TTL_DAYS)]);
    if (r.rows[0] && r.rows[0].results) { console.log('cache hit', engine, cacheNorm(q).slice(0, 50)); return r.rows[0].results; }
  } catch (e) { console.log('cache get fail', engine, String(e.message || e).slice(0, 90)); }
  return null;
}
async function cachePut(engine, q, results) {
  if (!CACHE_ON) return;
  try {
    await pool.query("INSERT INTO search_cache(key,engine,query,results) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT (key) DO UPDATE SET results=EXCLUDED.results, created_at=now()", [cacheKey(engine, q), engine, String(q).slice(0, 300), JSON.stringify(results || [])]);
    console.log('cache put', engine, cacheNorm(q).slice(0, 50));
  } catch (e) { console.log('cache put fail', engine, String(e.message || e).slice(0, 90)); }
}
async function pageGet(url) {
  if (!CACHE_ON) return null;
  try {
    const r = await pool.query("SELECT text FROM pages WHERE url=$1 AND fetched_at > now() - ($2 || ' days')::interval", [String(url).slice(0, 900), String(CACHE_TTL_DAYS)]);
    if (r.rows[0] && r.rows[0].text) { console.log('page cache hit', String(url).slice(0, 80), r.rows[0].text.length); return r.rows[0].text; }
  } catch (e) { console.log('page cache get fail', String(e.message || e).slice(0, 90)); }
  return null;
}
async function pagePut(url, text) {
  if (!CACHE_ON || !text) return;
  try {
    await pool.query("INSERT INTO pages(url,text,fetched_at) VALUES($1,$2,now()) ON CONFLICT (url) DO UPDATE SET text=EXCLUDED.text, fetched_at=now()", [String(url).slice(0, 900), String(text).slice(0, 60000)]);
    console.log('page cache put', String(url).slice(0, 80), String(text).length);
  } catch (e) { console.log('page cache put fail', String(e.message || e).slice(0, 90)); }
}
async function reportGet(topic) {
  if (!CACHE_ON) return null;
  try {
    const r = await pool.query("SELECT report FROM report_cache WHERE topic_key=$1 AND created_at::date = current_date", [cacheKey('report', topic)]);
    if (r.rows[0] && r.rows[0].report) { console.log('report cache hit', cacheNorm(topic).slice(0, 50)); return r.rows[0].report; }
  } catch (e) { console.log('report cache get fail', String(e.message || e).slice(0, 90)); }
  return null;
}
async function reportPut(topic, report) {
  if (!CACHE_ON || !report) return;
  try {
    await pool.query("INSERT INTO report_cache(topic_key,topic,report,created_at) VALUES($1,$2,$3,now()) ON CONFLICT (topic_key) DO UPDATE SET report=EXCLUDED.report, created_at=now()", [cacheKey('report', topic), String(topic).slice(0, 500), String(report).slice(0, 200000)]);
    console.log('report cache put', cacheNorm(topic).slice(0, 50));
  } catch (e) { console.log('report cache put fail', String(e.message || e).slice(0, 90)); }
}
async function tavilySearch(q, n) {
  if (!TAVILY_KEY) throw new Error('NO_TAVILY_KEY');
  const cached = await cacheGet('tavily', q);
  if (cached) return cached;
  const r = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TAVILY_KEY },
    body: JSON.stringify({ query: String(q).slice(0, 380), search_depth: 'basic', max_results: Math.min(Number(n) || 5, 8), include_answer: false }),
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('tavily ' + r.status); e.status = r.status; throw e; }
  RUN_STATS.tavily++;
  const hits = (j.results || []).map(x => ({ title: String(x.title || '').slice(0, 160), url: String(x.url || ''), content: String(x.content || '') }));
  await cachePut('tavily', q, hits);
  return hits;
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
function fetchClass(status) {
  if (status === 401 || status === 403 || status === 429) return 'refused';
  if (status >= 500) return 'server';
  return 'http';
}
async function fetchLogged(url, max, extraHeaders) {
  const t0 = Date.now(); const at = new Date().toISOString();
  let r;
  try {
    r = await fetch(url, { headers: Object.assign({ 'User-Agent': 'adeeb-ai/1.0', 'X-Return-Format': 'text' }, extraHeaders || {}), signal: AbortSignal.timeout(20000) });
  } catch (e) {
    const ne = new Error(e && e.name === 'TimeoutError' ? 'timeout' : String((e && e.message) || e).slice(0, 60));
    ne.kind = 'conn'; ne.ms = Date.now() - t0; ne.at = at; ne.status = 0;
    console.error('fetch conn', url, ne.message);
    throw ne;
  }
  const ms = Date.now() - t0;
  if (!r.ok) {
    const e = new Error('http ' + r.status);
    e.kind = fetchClass(r.status); e.status = r.status; e.ms = ms; e.at = at;
    console.error('fetch fail', e.kind, r.status, url, ms + 'ms');
    throw e;
  }
  const raw = await r.text();
  const text = String(raw).replace(/\s+/g, ' ').trim();
  const kind = text.length < 120 ? 'extract' : 'ok';
  return { status: r.status, ms: Date.now() - t0, at, kind, len: text.length, text: text.slice(0, max || 2500) };
}
async function readUrlText(url, max) {
  const cachedPage = await pageGet(url);
  if (cachedPage) return cachedPage;
  let firstErr = null;
  try {
    const r = await fetchLogged('https://r.jina.ai/' + url, max);
    if (r.kind !== 'extract') { await pagePut(url, r.text); return r.text; }
    firstErr = new Error('reader extract empty (' + r.len + ' chars)');
    firstErr.kind = 'extract'; firstErr.status = r.status;
  } catch (e) { firstErr = e; }
  try {
    const d = await fetchLogged(url, 400000, { 'X-Return-Format': 'html', 'Accept': 'text/html,application/xhtml+xml,*/*' });
    const txt = hrStrip(d.text).replace(/\s+/g, ' ').slice(0, max || 2500);
    if (txt.length < 120) { const e = new Error('direct extract empty (' + txt.length + ' chars)'); e.kind = 'extract'; e.status = d.status; throw e; }
    console.log('reader fallback ok', url, txt.length);
    await pagePut(url, txt);
    return txt;
  } catch (e2) {
    const err = new Error((firstErr && firstErr.message ? firstErr.message + ' | direct: ' : 'direct: ') + String((e2 && e2.message) || e2).slice(0, 60));
    err.kind = (e2 && e2.kind) || (firstErr && firstErr.kind) || 'other';
    err.status = (e2 && e2.status) || (firstErr && firstErr.status) || 0;
    err.ms = e2 && e2.ms; err.at = e2 && e2.at;
    throw err;
  }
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
// ---------- research v2: multi-query, multi-section, sourced Arabic report ----------
const RESEARCH_DEFAULT_SECTIONS = [
  { title: '١) الملخص التنفيذي', ask: 'اكتب ملخص تنفيذي قصير لأهم النتائج، وكل نتيجة جنبها رقم مصدرها.' },
  { title: '٢) التفاصيل الموثقة', ask: 'اكتب التفاصيل الأساسية اللي طلبها المستخدم، مقسمة بعناوين فرعية قصيرة، وكل معلومة جنبها رقم مصدرها، وأي معلومة مش موجودة في المصادر اكتبها «غير مثبت».' },
  { title: '٣) الأمثلة والمصادر المباشرة', ask: 'اكتب الأمثلة الموثقة اللي في المصادر، وكل مثال جنبه اللينك المباشر للمصدر، وصفّي بوضوح المؤكد من غير المؤكد. ممنوع اختراع أي اسم أو حالة، وممنوع أي بيانات شخصية أو وسائل تواصل خاصة.' },
  { title: '٤) ما لم يُثبت ونقاط الضعف', ask: 'اكتب اللي مقدرتش تثبته من الطلب، وليه، وإيه اللي محتاج تأكيد من مصدر رسمي.' },
];
const researchJobs = new Map();
function researchDay() {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  catch (e) { return new Date().toISOString().slice(0, 10); }
}
function researchStrip(s) { return String(s || '').replace(/^[\s\d\-\*•.)]+/, '').trim(); }
async function researchPlan(topic) {
  const sys = 'انت باحث تقني. من طلب البحث ده، طلّع حاجتين بس: (1) استعلامات بحث انجليزي قصيرة تغطي كل اجزاء الطلب، بحد اقصى 10، وضيف على الاقل 3 استعلامات بصيغة site: للنطاقات الرسمية المتعلقة بالموضوع (مثال: site:support.google.com و site:one.google.com و site:sheerid.com، او النطاق الرسمي المناسب للطلب). (2) هيكل تقرير من 3 لـ 6 اقسام مناسبين للطلب نفسه. اكتب كل استعلام في سطر يبدا بـ Q: وكل قسم في سطر يبدا بـ S: بعده عنوان القسم ثم :: ثم جملة تعليمات عن اللي يتكتب في القسم. من غير اي كلام تاني.';
  const fallback = { queries: [String(topic).replace(/\s+/g, ' ').slice(0, 300)], sections: RESEARCH_DEFAULT_SECTIONS };
  try {
    const out = await withTimeout(callGemini(sys, [{ role: 'user', content: 'الطلب:\n' + String(topic).slice(0, 3000) }], null, false), 45000, 'research plan');
    const lines = String(out).split('\n').map(x => x.trim()).filter(Boolean);
    const queries = [];
    const sections = [];
    for (const ln of lines) {
      if (/^Q\s*:/i.test(ln)) { const q = ln.replace(/^Q\s*:/i, '').trim(); if (q.length > 6 && q.length < 160) queries.push(q); }
      else if (/^S\s*:/i.test(ln)) {
        const rest = ln.replace(/^S\s*:/i, '').trim();
        const idx = rest.indexOf('::');
        const title = (idx >= 0 ? rest.slice(0, idx) : rest).trim();
        const ask = (idx >= 0 ? rest.slice(idx + 2) : 'اكتب القسم ده من المصادر المرفقة، وكل معلومة جنبها رقم مصدرها.').trim();
        if (title) sections.push({ title: title.slice(0, 80), ask: ask.slice(0, 600) });
      }
    }
    if (!queries.length) queries.push(...fallback.queries);
    if (!sections.length) sections.push(...RESEARCH_DEFAULT_SECTIONS);
    return { queries: [...new Set(queries)].slice(0, 10), sections: sections.slice(0, 6) };
  } catch (e) { console.error('research plan fail', e.status || '', e.message); return fallback; }
}
// ---------- external verification gates ----------
const VERIFY_URL_RE = /(captcha|verify|verification|challenge|consent|login|signin|sign-in|auth|2fa|otp|blocked|access-denied|turnstile|hcaptcha|recaptcha|robot)/i;
const VERIFY_TEXT_RE = /(verify you are human|confirm you are human|checking your browser|just a moment|attention required|captcha|two-factor|enter the (verification )?code|sign in to continue|log in to continue|access denied|unusual traffic|complete the verification|تحقق من|رمز التحقق|كود التحقق|سجل الدخول|تسجيل الدخول|دخول مطلوب|تم حظر|التحقق الأمني)/i;
function verifyKind(url, text) {
  const t = String(text || '');
  if (/(captcha|turnstile|hcaptcha|recaptcha|verify you are human|confirm you are human|checking your browser|just a moment|robot)/i.test(t)) return 'human';
  if (/(two-factor|2fa|otp|enter the (verification )?code|رمز التحقق|كود التحقق)/i.test(t)) return 'code';
  if (/(sign in|log in|login|سجل الدخول|تسجيل الدخول|دخول مطلوب)/i.test(t)) return 'login';
  if (/(upload|passport|id card|student id|بطاقة|مستند|صورة البطاقة|جواز)/i.test(t)) return 'document';
  if (VERIFY_URL_RE.test(String(url || ''))) return 'human';
  return '';
}
function verifyGate(url, text) {
  const t = String(text || '').slice(0, 6000);
  if (!t) return null;
  const byText = VERIFY_TEXT_RE.test(t);
  const byUrl = VERIFY_URL_RE.test(String(url || '')) && t.length < 4000;
  const shortWall = t.length < 3000 && /(log in|sign in|sign up|تسجيل الدخول|سجل الدخول|verify|تحقق)/i.test(t);
  if (!byText && !byUrl && !shortWall) return null;
  const kind = verifyKind(url, t) || 'human';
  const asks = {
    human: 'الصفحة طالبة تحقق بشري (captcha أو فحص متصفح). افتح اللينك ده بنفسك وعدّي التحقق',
    code: 'الصفحة طالبة كود تحقق (OTP أو 2FA) على تليفونك أو إيميلك',
    login: 'الصفحة طالبة تسجيل دخول بحسابك',
    document: 'الصفحة طالبة مستند أو إثبات (بطاقة/جواز/إثبات طالب)'
  };
  return { kind: kind, ask: asks[kind], url: String(url || '') };
}
function verifyUrlOnly(u) {
  const url = String(u || '');
  if (!VERIFY_URL_RE.test(url)) return null;
  const kind = /(verify|verification)/i.test(url) ? 'document' : /(login|signin|auth)/i.test(url) ? 'login' : 'human';
  const asks = {
    human: 'الصفحة دي تحقق بشري (captcha أو فحص متصفح). افتح اللينك ده بنفسك وعدّي التحقق',
    code: 'الصفحة دي طالبة كود تحقق على تليفونك أو إيميلك',
    login: 'الصفحة دي طالبة تسجيل دخول بحسابك',
    document: 'الصفحة دي طالبة مستند أو إثبات (بطاقة/جواز/إثبات طالب)'
  };
  return { kind: kind, ask: asks[kind], url: url, byUrl: true };
}
async function jobVerifyAwaiting(chatId) {
  try {
    const r = await pool.query("SELECT * FROM research_jobs WHERE chat_id=$1 AND status='awaiting_verification' AND updated_at > now() - interval '2 days' ORDER BY created_at DESC LIMIT 1", [String(chatId)]);
    return r.rows[0] || null;
  } catch (e) { return null; }
}
async function researchCollect(topic, queries, note) {
  const seen = new Map();
  const trace = [];
  const add = (h) => { if (!h || !h.url || seen.has(h.url)) return; seen.set(h.url, { n: seen.size + 1, title: String(h.title || '').slice(0, 140), url: h.url, text: String(h.content || ''), opened: false, chars: 0, err: '' }); };
  const list = [String(topic).replace(/\s+/g, ' ').slice(0, 300), ...queries];
  for (let i = 0; i < list.length; i += 3) {
    const batch = list.slice(i, i + 3);
    const t0 = Date.now();
    const got = await Promise.all(batch.map(q => tavilySearch(q, 5).catch(e => { console.error('research tavily', e.status || '', e.message); return []; })));
    batch.forEach((q, k) => trace.push({ q: String(q).slice(0, 90), engine: 'Tavily', hits: (got[k] || []).length, ms: Date.now() - t0, err: (got[k] || []).length ? '' : 'مفيش نتايج' }));
    for (const arr of got) for (const h of arr) add(h);
    if (note && seen.size) { try { await note('جمعت ' + seen.size + ' مصدر لحد دلوقتي…'); } catch (e) {} }
  }
  const OFFICIAL = ['google.com','googleblog.com','sheerid.com','wikipedia.org'];
  const COMMUNITY_PATH = /(?:^|\/)(?:thread|threads|community|communities|forum|forums|discussion|discussions|t|groups|profile|u|answers)(?:\/|$)|community\.google|\/community\b/i;
  const score = (u) => {
    try {
      const U = new URL(u); const h = U.hostname.replace(/^www\./,''); const p = U.pathname + U.search;
      if (/facebook\.com|pinterest\.|quora\.|tiktok\.|reddit\.com|medium\.com/.test(h)) return -1;
      if (OFFICIAL.some(d=>h===d||h.endsWith('.'+d))) {
        if (/googleblog\.com$/.test(h)) return 3;
        if (COMMUNITY_PATH.test(p)) return 2;
        return 3;
      }
      if (/\.(edu|gov|ac\.[a-z]{2})$/.test(h)) return 1;
      return 0;
    } catch (e) { return 0; }
  };
  const all = [...seen.values()].map(x => Object.assign({}, x, { score: score(x.url) })).filter(x => x.score >= 0);
  all.sort((a,b)=> b.score - a.score || a.n - b.n);
  const sources = all.slice(0, 12);
  const officialCount = sources.filter(x=>x.score===3).length;
  const communityCount = sources.filter(x=>x.score===2).length;
  let corpus = '';
  for (const s of sources) {
    let text = s.text && s.text.length > 400 ? s.text : '';
    const t0 = Date.now();
    if (!text) { try { text = await readUrlText(s.url, 3000); s.opened = true; } catch (e) { s.errKind = e.kind || 'other'; s.status = e.status || 0; s.at = e.at || ''; s.err = String(e.message || e).slice(0, 60); console.error('research read', s.errKind, s.status, s.url, e.message); } }
    else { s.opened = true; }
    if (!text) { s.ms = Date.now() - t0; continue; }
    const gate = verifyGate(s.url, text);
    if (gate) { s.errKind = 'verify'; s.err = 'External Verification: ' + gate.kind; s.ms = Date.now() - t0; console.log('verify gate skip', gate.kind, s.url); continue; }
    s.chars = String(text).length; s.ms = Date.now() - t0;
    corpus += '\n[' + s.n + '] ' + s.title + ' — ' + s.url + '\n' + String(text).replace(/\s+/g, ' ').slice(0, 3000) + '\n';
    if (corpus.length > 26000) break;
  }
  return { sources, corpus, trace, officialCount, communityCount };
}
// ---------- phase 4: reviewer / quality gate ----------
function reviewDigest(sources) {
  const arr = Array.isArray(sources) ? sources : [];
  return arr.slice(0, 12).map((s, i) => {
    const n = s.n || i + 1;
    const label = s.url || s.title || ('مصدر ' + n);
    const text = String(s.text || s.result || '').replace(/\s+/g, ' ').slice(0, 900);
    return '[' + n + '] ' + label + '\n' + text;
  }).join('\n\n');
}
function reviewParse(txt) {
  const m = String(txt || '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch (e) { return null; }
}
async function reviewRun(kind, body, sources) {
  const digest = reviewDigest(sources);
  const hasSrc = digest.length > 40;
  const sys = 'انت مراجع جودة صارم. بتقارن النص بالمصادر وترجع JSON بس. ممنوع تخترع مصدر أو رقم.';
  const prompt = 'نوع المخرج: ' + kind + '\n\n' +
    (hasSrc ? 'المصادر المتاحة (كل مصدر برقمه ولينكه ونصه):\n' + digest + '\n\n' : 'مفيش مصادر خارجية مرفقة مع المخرج ده.\n\n') +
    'المخرج المطلوب مراجعته:\n' + String(body).slice(0, 6000) + '\n\n' +
    'راجع المخرج وقارنه بالمصادر. طلّع JSON بالشكل ده بالحرف:\n' +
    '{"confidence":"high|medium|low","summary":"سطر واحد","proven":[{"claim":"...","source":"[رقم] لينك"}],"unproven":[{"claim":"...","why":"...","report_value":"...","source_value":"...","report_source":"[رقم]","source_source":"[رقم]"}],"contradictions":[{"report_value":"...","report_source":"[رقم]","source_value":"...","source_source":"[رقم]"}]}\n' +
    'قواعد: (1) أي رقم أو إصدار أو سعر أو تاريخ في المخرج لازم يطابق حرفيًا نفس الرقم في مصدر مرفق، وإلا فهو unproven. (2) لو رقم في المخرج يخالف رقم في مصدر: حطه في contradictions واكتب القيمتين ورقم كل مصدر. (2ب) لو مصدرين مرفوعين بيتناقضوا في نفس الحقيقة (زي رقم إصدار حالي أو سعر أو تاريخ)، ما تعتبرهاش proven حتى لو المخرج موافق واحد منهم: حطها في contradictions بالقيمتين ورقم كل مصدر. (3) لو مفيش مصادر: أي claim محتاج مصدر خارجي يتحط unproven بسبب «مفيش مصدر مرفق»، والثقة متبقاش high. (4) ممنوع تزويد أي معلومة مش في المخرج. (5) proven لازم يكون فيه رقم مصدر أو لينك. (6) ارجع كل التعارضات الداخلية اللي تلاقيها في نفس الرد، مش واحد بس: كل حقيقة اتقالت بقيمتين مختلفتين لازم تتحط في internal لوحدها، و where_a و where_b لازم يكونوا نص جملتين مختلفتين فعلاً زي ما هما في المخرج (ممنوع تحط نفس الجملة في الاتنين؛ لو الجملة واحدة يبقى مفيش تعارض ومتحطهاش). (6ب) لو مفيش مصادر مرفقة: ما تحطش لينكات ولا أسامي أدوات ولا لينكات مواقع في unproven؛ ركز على الأرقام والتواريخ والادعاءات المادية اللي محتاجة مصدر. (6ج) قارن المخرج بنفسه كمان: لو نفس الحقيقة اتقالت بقيمتين مختلفتين في مكانين (نفس الإصدار أو السعر أو العدد بقيمتين)، حطها في internal بالشكل {"fact":"...","value_a":"...","where_a":"نص الجملة زي ما هي","value_b":"...","where_b":"نص الجملة زي ما هي"}، واعتبر القيمتين غير مثبتين لحد ما المصادر تحسم، والثقة متبقاش high.';
  let obj = null;
  for (let i = 0; i < 2 && !obj; i++) {
    let txt = '';
    try { txt = await withTimeout(callGemini(sys, [{ role: 'user', content: prompt }], null, false), 60000, 'review'); } catch (e) { txt = ''; }
    obj = reviewParse(txt);
  }
  if (!obj) return { status: 'unavailable', confidence: '', summary: '', proven: [], unproven: [], contradictions: [], internal: [] };
  const conf = String(obj.confidence || '').toLowerCase();
  const unp = (Array.isArray(obj.unproven) ? obj.unproven : []).slice(0, 8).map(x => ({ claim: String(x.claim || '').slice(0, 220), why: String(x.why || '').slice(0, 200), rv: String(x.report_value || '').slice(0, 120), sv: String(x.source_value || '').slice(0, 120), rs: String(x.report_source || '').slice(0, 60), ss: String(x.source_source || '').slice(0, 60) }));
  const intl = (Array.isArray(obj.internal) ? obj.internal : []).slice(0, 10).map(x => ({ fact: String(x.fact || '').slice(0, 140), a: String(x.value_a || '').slice(0, 120), wa: String(x.where_a || '').slice(0, 220), b: String(x.value_b || '').slice(0, 120), wb: String(x.where_b || '').slice(0, 220) }));
  const con = (Array.isArray(obj.contradictions) ? obj.contradictions : []).slice(0, 6).map(x => ({ rv: String(x.report_value || '').slice(0, 120), rs: String(x.report_source || '').slice(0, 60), sv: String(x.source_value || '').slice(0, 120), ss: String(x.source_source || '').slice(0, 60) }));
  return {
    status: (unp.length || con.length || intl.length) ? 'issues' : 'clean',
    internal: intl,
    confidence: conf === 'high' ? 'عالية' : conf === 'low' ? 'منخفضة' : conf === 'medium' ? 'متوسطة' : 'غير محددة',
    summary: String(obj.summary || '').slice(0, 300),
    proven: (Array.isArray(obj.proven) ? obj.proven : []).slice(0, 6).map(x => ({ claim: String(x.claim || '').slice(0, 220), source: String(x.source || '').slice(0, 160) })),
    unproven: unp,
    contradictions: con,
    hasSrc: hasSrc
  };
}
function reviewSection(r) {
  if (!r || r.status === 'unavailable') return '━━━━━━━━━━\n🔍 مراجعة الجودة\nالمراجعة ما اشتغلتش المرة دي (الموديل مردّش)، فالمخرج فوق من غير مراجعة. الثقة: غير محددة.';
  const lines = ['━━━━━━━━━━', '🔍 مراجعة الجودة', 'الثقة: ' + r.confidence + (r.summary ? ' — ' + r.summary : '')];
  const intl = Array.isArray(r.internal) ? r.internal : [];
  if (intl.length) {
    lines.push('⚠️ تعارض داخلي في التقرير نفسه:');
    for (const x of intl) lines.push('• ' + x.fact + ': «' + x.a + '» في: ' + (x.wa || '—') + ' — و«' + x.b + '» في: ' + (x.wb || '—') + ' — الاتنين غير مثبتين لحد ما المصادر تحسم');
  }
  if (r.contradictions.length) {
    lines.push('⚠️ تعارض مع المصادر:');
    for (const c of r.contradictions) lines.push('• المخرج بيقول «' + c.rv + '» ' + (c.rs ? '(' + c.rs + ') ' : '') + 'والمصدر بيقول «' + c.sv + '» ' + (c.ss ? '(' + c.ss + ') ' : '') + '— غير مثبت');
  }
  if (r.unproven.length) {
    if (r.hasSrc === false) {
      lines.push('❓ غير مثبت: الرد ده مفيش معاه مصادر أرفقها أراجعها، فالأرقام والتواريخ والأسماء فيه محتاجة تأكيد من مصدر (' + r.unproven.length + ' عنصر).');
    } else {
      lines.push('❓ غير مثبت:');
      for (const u of r.unproven) lines.push('• ' + u.claim + (u.why ? ' — ' + u.why : '') + (u.sv ? ' (المصدر بيقول: ' + u.sv + (u.ss ? ' ' + u.ss : '') + ')' : ''));
    }
  }
  if (r.proven.length) {
    lines.push('✅ مثبت من المصادر:');
    for (const p of r.proven) lines.push('• ' + p.claim + ' — ' + p.source);
  }
  if (!r.proven.length && !r.unproven.length && !r.contradictions.length && !intl.length) lines.push('مفيش تعارض ولا claim من غير مصدر في المخرج ده.');
  return lines.join('\n');
}
function reviewBodyWithSection(body, r) {
  let text = String(body || '');
  const banner = '⚠️ المخرج ده فيه عناصر غير مثبتة.';
  const reBanner = /^\s*⚠️ المخرج ده فيه عناصر غير مثبتة[^\n]*\n*/gm;
  text = text.replace(reBanner, '').replace(/\n\n\n+/g, '\n\n').trim();
  const sec = reviewSection(r);
  const hasSec = sec && text.includes(sec.slice(0, 40));
  if (sec && !hasSec) text = text.replace(/\n*🔍 مراجعة الجودة[\s\S]*$/m, '').trim();
  const flag = (r && r.status === 'issues') ? banner + '\n\n' : '';
  return flag + text;
}
async function deepResearchV2(topic, opts) {
  const o = opts || {};
  const note = typeof o.note === 'function' ? o.note : null;
  const t0 = Date.now();
  const cachedReport = await reportGet(topic);
  if (cachedReport) {
    if (note) { try { await note('📦 نفس الموضوع اتعمل النهاردة — بجيب التقرير المحفوظ بدل ما أعيده.'); } catch (e) {} }
    console.log('research cache served', String(topic).slice(0, 40), cachedReport.length);
    return cachedReport;
  }
  if (note) { try { await note('🧠 بحث معمّق بدأ. بخطط الأسئلة…'); } catch (e) {} }
  const plan = await researchPlan(topic);
  const queries = plan.queries, sections = plan.sections;
  console.log('research queries', queries.length, 'sections', sections.length);
  const collected = await researchCollect(topic, queries, note);
  const { sources, trace, officialCount, communityCount } = collected;
  let corpus = collected.corpus;
  if (!sources.length) throw new Error('مفيش مصادر اتلاقت للموضوع ده');
  if (Array.isArray(o.extraSources) && o.extraSources.length) {
    let extraBlock = '';
    for (const u of o.extraSources.slice(0, 3)) {
      try {
        const extraText = await readUrlText(u, 3000);
        const n = sources.length + 1;
        sources.push({ n: n, title: String(u).slice(0, 120), url: u, text: '', opened: true, chars: String(extraText).length, score: 0, err: '' });
        extraBlock += '\n[' + n + '] ' + u + '\n' + String(extraText).replace(/\s+/g, ' ').slice(0, 3000) + '\n';
        console.log('research extra source', u, String(extraText).length);
      } catch (e) { console.error('research extra source fail', u, e.message); }
    }
    if (extraBlock) corpus = extraBlock + corpus;
  }
  if (!corpus) throw new Error('لقيت مصادر بس مقدرتش اقرا محتواها');
  const accessed = researchDay();
  const head = '🧠 تقرير بحث: ' + String(topic).replace(/\s+/g, ' ').slice(0, 90) + '\n\n' +
    'المصادر اللي اتقرأت: ' + sources.length + ' — صفحات رسمية (توثيق/عرض/شروط): ' + officialCount + ' — منتديات مستخدمين على نطاق رسمي: ' + communityCount + ' — تاريخ الوصول: ' + accessed + '\n' +
    'كل معلومة جنبها [رقم المصدر]. التصنيف: مؤكد من Google رسميًا / مؤكد من SheerID رسميًا / تجربة مستخدم منشورة / استنتاج تقني / غير مثبت. ملحوظة: أي موضوع في منتدى مستخدمين — ولو على نطاق رسمي — بيتعامل كتجربة مستخدم، مش كبيان رسمي.\n';
  const sys = 'انت باحث دقيق بيكتب بالعربي الفصيح البسيط. التزم حرفيًا بالآتي: (1) كل معلومة جنبها رقم مصدرها بين قوسين مربعة زي [3] من المصادر المرفقة فقط. (2) ما تخترعش أي معلومة أو جامعة أو حالة أو رقم مش موجود في المصادر. (3) اللي مش موجود في المصادر اكتبه صريح: «غير مثبت». (4) ممنوع أي بيانات شخصية لطلاب حقيقيين. (5) الجداول نصية بسيطة مفصولة بـ | لأن تيليجرام مش بيعرض جداول. (6) متكتبش مقدمة عامة ولا خاتمة عامة، اكتب محتوى القسم بس. (7) ممنوع أي وسيلة تواصل خاصة أو بيانات شخصية غير منشورة للعامة. (8) خانة «مؤكد من Google رسميًا» مسموحة فقط لو المصدر صفحة توثيق أو عرض أو شروط على نطاق google.com أو googleblog.com، وخانة «مؤكد من SheerID رسميًا» فقط لو المصدر من sheerid.com؛ وممنوع تنسب كلام رسمي لـ Google من موضوع في منتدى مستخدمين حتى لو على نطاق رسمي — المنتدى يتكتب «تجربة مستخدم منشورة» بس؛ ولو المصدر مدونة أو موقع تالت اكتب «مصدر ثالث غير رسمي» جنب المعلومة. (9) لو مفيش مصدر رسمي للمعلومة قولها صريح: «مفيش مصدر رسمي متاح».';
  const parts = [];
  for (const sec of sections) {
    try {
      const body = await withTimeout(callGemini(sys, [{ role: 'user', content: 'الطلب الكامل:\n' + String(topic).slice(0, 2500) + '\n\nالمصادر المتاحة:\n' + corpus + '\n\nالمطلوب الآن: ' + sec.ask }], null, false), 90000, 'research section');
      const txt = String(body || '').trim();
      if (txt) parts.push('━━━━━━━━━━\n' + sec.title + '\n' + txt);
      console.log('research section ok', sec.title, txt.length);
    } catch (e) {
      console.error('research section fail', sec.title, e.status || '', e.message);
      parts.push('━━━━━━━━━━\n' + sec.title + '\nمعلش، القسم ده وقع: ' + String(e.message).slice(0, 100));
    }
    if (note) { try { await note('خلصت ' + parts.length + ' من ' + sections.length + ' أقسام…'); } catch (e) {} }
  }
  const kindLabel = (sc) => sc === 3 ? 'صفحة رسمية' : sc === 2 ? 'منتدى مستخدمين على نطاق رسمي (مش بيان رسمي)' : sc === 1 ? 'موقع جامعي/حكومي' : 'موقع تالت';
  const srcLines = sources.map(s => '[' + s.n + '] ' + s.title + '\n' + s.url + ' (' + kindLabel(s.score) + ' — تاريخ الوصول: ' + accessed + ' — فتحت الصفحة: ' + (s.opened ? 'نعم، ' + s.chars + ' حرف' : 'لأ' + (s.err ? ' — ' + (s.errKind === 'refused' ? 'الموقع رفض الوصول' : s.errKind === 'conn' ? 'فشل اتصال' : s.errKind === 'extract' ? 'فشل استخراج النص' : 'خطأ') + ' (' + s.err + ')' : '')) + ')').join('\n');
  const openedCount = sources.filter(s => s.opened && s.chars > 0).length;
  const runLog = '━━━━━━━━━━\nسجل التشغيل (شفافية)\n' +
    'الاستعلامات: ' + trace.length + ' — المحرك: Tavily للبحث + قارئ صفحات للنص الكامل\n' +
    trace.map((t, i) => (i + 1) + ') ' + t.q + ' — ' + t.engine + ' — ' + t.hits + ' نتيجة — ' + t.ms + 'ms' + (t.err ? ' — ' + t.err : '')).join('\n') + '\n' +
    'الصفحات: فتحت وقرأت ' + openedCount + ' من ' + sources.length + ' مصدر (الباقي ظهر في النتايج بس ومتقراش)\n' +
    'أسباب الفشل: رفض وصول من الموقع ' + sources.filter(s=>s.errKind==='refused').length + ' — فشل اتصال ' + sources.filter(s=>s.errKind==='conn').length + ' — فشل استخراج نص ' + sources.filter(s=>s.errKind==='extract').length + ' — أخطاء تانية ' + sources.filter(s=>s.errKind==='http'||s.errKind==='server'||s.errKind==='other').length + '\n' +
    'زمن التشغيل الكامل: ' + Math.round((Date.now() - t0) / 1000) + ' ثانية';
  const out = head + '\n' + parts.join('\n\n') + '\n\n━━━━━━━━━━\nالمصادر\n' + srcLines + '\n\n' + runLog + '\n\n(بحث آلي من مصادر مفتوحة عبر Tavily وقراءة الصفحات. كل رقم مصدر مرجعه اللينك اللي فوقه، واللي مالوش مصدر مكتوب «غير مثبت».)';
  let reviewed = out;
  try {
    const rv = await reviewRun('research', out, sources);
    reviewed = reviewBodyWithSection(out, rv);
    console.log('review research', rv.status, rv.confidence, (rv.unproven || []).length, (rv.contradictions || []).length);
  } catch (e) { console.error('review research fail', e.message); }
  await reportPut(topic, reviewed);
  console.log('research done', reviewed.length, Date.now() - t0, 'ms');
  return reviewed;
}
const SRC_DAY = () => new Date().toISOString().slice(0, 10);
async function mTavily(q) {
  const t0 = Date.now();
  try { const h = await tavilySearch(q, 5); return { engine: 'Tavily', q, hits: h.map(x => ({ title: String(x.title || '').slice(0, 140), url: x.url, snip: String(x.content || '').slice(0, 160) })), ms: Date.now() - t0, err: '' }; }
  catch (e) { return { engine: 'Tavily', q, hits: [], ms: Date.now() - t0, err: (e && e.status ? 'http ' + e.status : String((e && e.message) || e).slice(0, 60)) }; }
}
async function mWiki(q) {
  const t0 = Date.now();
  try { const h = await wikiHits(q, 4); return { engine: 'Wikipedia', q, hits: h.map(x => ({ title: String(x.title || '').slice(0, 140), url: x.url, snip: String(x.content || '').slice(0, 160) })), ms: Date.now() - t0, err: '' }; }
  catch (e) { return { engine: 'Wikipedia', q, hits: [], ms: Date.now() - t0, err: String((e && e.message) || e).slice(0, 60) }; }
}
async function mNvd(q) {
  const t0 = Date.now();
  const url = 'https://services.nvd.nist.gov/rest/json/cves/2.0?resultsPerPage=5&keywordSearch=' + encodeURIComponent(q);
  try {
    const r = await fetchLogged(url, 900000, { 'X-Return-Format': 'json' });
    const j = JSON.parse(r.text);
    const hits = (j.vulnerabilities || []).map(v => { const c = v.cve || {}; const d = (c.descriptions || []).find(x => x.lang === 'en') || {}; return { title: String(c.id || '') + ' — ' + String(d.value || '').slice(0, 110), url: 'https://nvd.nist.gov/vuln/detail/' + String(c.id || ''), snip: String(d.value || '').slice(0, 160) }; });
    return { engine: 'NVD', q, hits, ms: Date.now() - t0, err: '' };
  } catch (e) { return { engine: 'NVD', q, hits: [], ms: Date.now() - t0, err: (e.kind ? e.kind + ' ' : '') + String((e && e.message) || e).slice(0, 50) }; }
}
async function mGitHub(q) {
  const t0 = Date.now();
  const url = 'https://api.github.com/search/repositories?per_page=5&q=' + encodeURIComponent(q);
  try {
    const r = await fetchLogged(url, 200000, { 'X-Return-Format': 'json', 'Accept': 'application/vnd.github+json' });
    const j = JSON.parse(r.text);
    const hits = (j.items || []).map(i => ({ title: String(i.full_name || '') + ' — ' + String(i.description || '').slice(0, 100), url: i.html_url, snip: String(i.description || '').slice(0, 160) }));
    return { engine: 'GitHub', q, hits, ms: Date.now() - t0, err: '' };
  } catch (e) { return { engine: 'GitHub', q, hits: [], ms: Date.now() - t0, err: (e.kind ? e.kind + ' ' : '') + String((e && e.message) || e).slice(0, 50) }; }
}
async function mReaderPage(engine, q, pageUrl, linkRe) {
  const t0 = Date.now();
  try {
    const txt = await readUrlText(pageUrl, 6000);
    const links = [...new Set((txt.match(/https?:\/\/[^\s)]+/g) || []).filter(u => linkRe.test(u)))].slice(0, 5);
    return { engine, q, hits: links.map(u => ({ title: u.replace(/^https?:\/\//, '').slice(0, 120), url: u, snip: String(txt).slice(0, 140) })), ms: Date.now() - t0, err: links.length ? '' : 'مفيش لينكات اتلقطت من الصفحة' };
  } catch (e) { return { engine, q, hits: [], ms: Date.now() - t0, err: (e.kind ? e.kind + ' ' : '') + String((e && e.message) || e).slice(0, 50) }; }
}
async function multiSearchReport(chatId, query) {
  const q = String(query || '').trim().slice(0, 200);
  if (q.length < 3) { await tgSend(chatId, 'اكتب الاستعلام بعد الأمر، مثال: /multi sheerid student verification'); return; }
  const t0 = Date.now(); const snap = statsSnap();
  await tgSend(chatId, '🔎 بحث متعدد المصادر بدأ: ' + q + '\nهجرب Tavily وويكيبيديا وNVD وGitHub وHackerOne وBugcrowd.');
  const runs = await Promise.all([
    mTavily(q), mWiki(q), mNvd(q), mGitHub(q),
    mReaderPage('HackerOne', q, 'https://hackerone.com/hacktivity?queryString=' + encodeURIComponent(q), /hackerone\.com\/reports\//),
    mReaderPage('Bugcrowd', q, 'https://bugcrowd.com/engagements?search=' + encodeURIComponent(q), /bugcrowd\.com\//)
  ]);
  const seen = new Set(); const items = []; let rawHits = 0;
  for (const r of runs) for (const h of r.hits) { rawHits++; if (!h.url || seen.has(h.url)) continue; seen.add(h.url); items.push(Object.assign({ engine: r.engine }, h)); }
  const dupes = rawHits - items.length;
  const day = SRC_DAY();
  const lines = items.slice(0, 18).map((x, i) => (i + 1) + ') ' + x.title + '\n' + x.url + '\n[' + x.engine + ' — تاريخ الوصول: ' + day + ']');
  const trace = runs.map(r => '• ' + r.engine + ' — ' + String(r.q).slice(0, 60) + ' — ' + r.hits.length + ' نتيجة — ' + r.ms + 'ms' + (r.err ? ' — خطأ: ' + r.err : '')).join('\n');
  const worked = runs.filter(r => r.hits.length).length;
  const failed = runs.filter(r => !r.hits.length).map(r => r.engine + ' (' + (r.err || 'صفر نتايج') + ')');
  const out = '🔎 نتيجة البحث المتعدد: ' + q + '\n\n' +
    'المصادر اللي رجعت: ' + items.length + ' — محركات نجحت: ' + worked + ' من ' + runs.length + '\n\n' +
    (lines.length ? lines.join('\n') + '\n\n' : 'مفيش نتايج من المحركات المتاحة دلوقتي.\n\n') +
    '━━━━━━━━━━\nسجل التشغيل\n' + trace + '\n' +
    (failed.length ? 'محركات فشلت: ' + failed.join(' | ') + '\n' : '') +
    'Google وBing مش مفعّلين: جوجل محتاج مفتاح Custom Search API (١٠٠ استعلام مجاني في اليوم)، وبينج محتاج مفتاح Azure ومدفوع. مفيش مفاتيح في البيئة، فالاتنين مش شغالين.\n' +
    'منع التكرار: النتايج الخام ' + rawHits + ' — بعد شيل المكرر ' + items.length + ' (اتشال ' + dupes + ')\n' +
    'قراءة الصفحات: الأمر ده بحث بس، مفيش صفحة اتفتحت واتقرت هنا. اللي بيفتح ويقرأ الصفحات هو بحث التقرير /research.\n' +
    statsLine(statsDelta(snap)) + '\n' +
    'زمن التشغيل: ' + Math.round((Date.now() - t0) / 1000) + ' ثانية';
  await tgSend(chatId, out);
  pool.query('INSERT INTO tg_messages(chat_id,role,content) VALUES($1,$2,$3)', [chatId, 'assistant', out]).catch(() => {});
  console.log('multi search ok', chatId, q.slice(0, 40), items.length, Date.now() - t0);
}
function parseMultiCommand(text) {
  const m = String(text || '').trim().match(/^\/(?:multi|بحث_متعدد)\s+([\s\S]+)$/i);
  return m ? m[1].trim().slice(0, 200) : '';
}
const JOB_STEPS = ['tavily', 'wiki', 'nvd', 'github', 'hackerone', 'bugcrowd', 'compose', 'deliver'];
async function jobTable() {
  await pool.query("CREATE TABLE IF NOT EXISTS research_jobs(id text PRIMARY KEY, chat_id text, query text, steps jsonb NOT NULL DEFAULT '[]'::jsonb, log jsonb NOT NULL DEFAULT '[]'::jsonb, status text NOT NULL DEFAULT 'running', attempts jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now())");
  await pool.query("ALTER TABLE research_jobs ADD COLUMN IF NOT EXISTS kind text DEFAULT 'research'");
  await pool.query("ALTER TABLE research_jobs ADD COLUMN IF NOT EXISTS plan jsonb");
}
async function jobGet(id) { const r = await pool.query('SELECT * FROM research_jobs WHERE id=$1', [String(id || '')]); return r.rows[0]; }
async function jobSave(j) {
  await pool.query('UPDATE research_jobs SET steps=$2,log=$3,status=$4,attempts=$5,updated_at=now() WHERE id=$1',
    [j.id, JSON.stringify(j.steps), JSON.stringify(j.log), j.status, JSON.stringify(j.attempts)]);
}
async function jobStep(j, name) {
  const q = j.query;
  if (name === 'tavily') return await mTavily(q);
  if (name === 'wiki') return await mWiki(q);
  if (name === 'nvd') return await mNvd(q);
  if (name === 'github') return await mGitHub(q);
  if (name === 'hackerone') return await mReaderPage('HackerOne', q, 'https://hackerone.com/hacktivity?queryString=' + encodeURIComponent(q), /hackerone\.com\/reports\//);
  if (name === 'bugcrowd') return await mReaderPage('Bugcrowd', q, 'https://bugcrowd.com/engagements?search=' + encodeURIComponent(q), /bugcrowd\.com\//);
  if (name === 'compose') { return { note: await jobComposeDeep(j), hits: [] }; }
  if (name === 'deliver') {
    const c = (j.steps || []).find(s => s.name === 'compose');
    if (!c || !c.note) throw new Error('مفيش محتوى جاهز للتسليم');
    await tgSend(j.chat_id, c.note);
    return { note: 'sent', hits: [] };
  }
  throw new Error('خطوة مش معروفة: ' + name);
}
async function jobComposeDeep(j) {
  const day = SRC_DAY();
  const items = []; const seen = new Set();
  for (const s of j.steps) for (const h of (s.hits || [])) { if (!h.url || seen.has(h.url)) continue; seen.add(h.url); items.push(Object.assign({ engine: s.name }, h)); }
  const picked = items.slice(0, 10);
  const reads = [];
  for (const it of picked) {
    const r = { url: it.url, title: it.title, engine: it.engine, opened: false, chars: 0, kind: '', err: '', meta: '', text: '' };
    let host = '';
    try { host = new URL(it.url).hostname.replace(/^www\./, ''); } catch (e) { host = ''; }
    r.host = host;
    if (/^github\.com$/i.test(host)) {
      r.class = 'مشروع GitHub';
      const m = it.url.match(/github\.com\/([^\/]+)\/([^\/#?]+)/);
      if (m) {
        try {
          const rr = await fetchLogged('https://api.github.com/repos/' + m[1] + '/' + m[2], 20000, { 'X-Return-Format': 'json', 'Accept': 'application/vnd.github+json' });
          const g = JSON.parse(rr.text);
          r.meta = 'إنشاء ' + String(g.created_at || '').slice(0, 10) + ' — آخر تحديث ' + String(g.updated_at || '').slice(0, 10) + ' — نجوم ' + (g.stargazers_count || 0) + ' — وصف: ' + String(g.description || 'بدون').slice(0, 90);
          r.opened = true; r.chars = rr.text.length; r.kind = 'ok';
        } catch (e) { r.kind = e.kind || 'other'; r.err = String(e.message || e).slice(0, 60); }
      }
    } else {
      r.class = /(^|\.)(google\.com|googleblog\.com|sheerid\.com)$/i.test(host) ? 'رسمي' : /\.(edu|gov|ac\.[a-z]{2})$/i.test(host) ? 'أكاديمي/حكومي' : 'ثانوي';
      try {
        const t = await readUrlText(it.url, 2200);
        r.opened = true; r.chars = String(t).length; r.kind = 'ok'; r.text = t;
      } catch (e) { r.kind = e.kind || 'other'; r.err = String(e.message || e).slice(0, 60); }
    }
    reads.push(r);
  }
  const opened = reads.filter(r => r.opened);
  const corpus = opened.map((r, i) => '[' + (i + 1) + '] ' + r.class + ' — ' + r.url + '\n' + (r.meta ? r.meta + '\n' : '') + String(r.text || '').slice(0, 1400)).join('\n\n');
  let body = '';
  if (corpus) {
    try {
      body = await callGemini('انت محلل تقني دقيق. اكتب بالعربي الفصيح البسيط. التزم: (1) ما تدّعيش وجود ثغرة إلا لو فيه تقرير منشور وموثق، واذكر رابطه. (2) افصل بوضوح بين: مؤكد من مصدر رسمي / مؤكد من تقرير منشور / غير مثبت. (3) وجود أداة أو مشروع اسمه SheerID مش دليل على ثغرة. (4) اذكر أي مصدر اتفتح واتقرأ وأي واحد فشل وليه. (5) ممنوع تخترع أسماء أو روابط.',
        [{ role: 'user', content: 'المهمة: ' + j.query + '\n\nالمصادر المقروءة:\n' + corpus + '\n\nاكتب تقرير مختصر: هل فيه ثغرة موثقة منشورة؟ إيه المؤكد وإيه غير المثبت؟ وإيه اللي محتاج اختبار في نطاق برنامج الثغرات.' }], null, false);
    } catch (e) { body = 'تحليل Gemini وقع: ' + String(e.message || e).slice(0, 120); }
  }
  const readLog = reads.map((r, i) => (i + 1) + ') ' + r.class + ' — ' + r.url + '\n   ' + (r.opened ? ('اتفتحت واتقرأ ' + r.chars + ' حرف' + (r.meta ? ' — ' + r.meta : '')) : ('مقدرتش أفتحها: ' + (r.kind === 'refused' ? 'الموقع رفض الوصول' : r.kind === 'conn' ? 'فشل اتصال' : r.kind === 'extract' ? 'فشل استخراج نص' : 'خطأ') + ' (' + r.err + ')')));
  const st = j.attempts || {};
  return '🧩 تقرير المهمة ' + j.id + ': ' + j.query + '\n\n' +
    'اللي اتفتح واتقرأ: ' + opened.length + ' من ' + reads.length + ' مصدر\n\n' +
    (body ? body.trim() + '\n\n' : '') +
    '━━━━━━━━━━\nحالة كل مصدر\n' + readLog.join('\n') + '\n\n' +
    'استهلاك المهمة: Tavily ' + (st._tavily || 0) + ' كريدت — Gemini ' + (st._gemini || 0) + ' نداء — توكنات: مدخل ' + (st._tin || 0) + ' / مخرج ' + (st._tout || 0) + '\n' +
    'تاريخ الوصول: ' + day;
}
function jobCompose(j) {
  const day = SRC_DAY();
  const items = [];
  const seen = new Set();
  for (const s of j.steps) for (const h of (s.hits || [])) { if (!h.url || seen.has(h.url)) continue; seen.add(h.url); items.push(Object.assign({ engine: s.name }, h)); }
  const lines = items.slice(0, 18).map((x, i) => (i + 1) + ') ' + x.title + '\n' + x.url + '\n[' + x.engine + ' — تاريخ الوصول: ' + day + ']');
  const trace = j.steps.filter(s => JOB_STEPS.indexOf(s.name) < 6).map(s => '• ' + s.name + ' — ' + (s.status === 'ok' ? ((s.hits || []).length + ' نتيجة — ' + s.ms + 'ms') : ('فشل: ' + (s.err || '')))).join('\n');
  return '🧩 نتيجة المهمة ' + j.id + ': ' + j.query + '\n\n' +
    'المصادر اللي رجعت: ' + items.length + '\n\n' +
    (lines.length ? lines.join('\n') + '\n\n' : 'مفيش نتايج.\n\n') +
    '━━━━━━━━━━\nسجل الخطوات\n' + trace + '\n' +
    'الحالة النهائية: ' + j.status;
}
async function jobRun(id, opts) {
  const o = opts || {};
  await jobTable();
  const j = await jobGet(id);
  if (!j) throw new Error('مفيش مهمة بالرقم ده');
  const steps = Array.isArray(j.steps) ? j.steps : [];
  const att = j.attempts || {};
  if (o.resume) att._resume = 1;
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    if (st.status === 'ok') continue;
    if (att._pauseAt != null && !att._resume && i >= att._pauseAt) {
      j.status = 'paused'; j.attempts = att; await jobSave(j);
      console.log('job paused', j.id, 'at step', i);
      return j;
    }
    const t0 = Date.now();
    const stepSnap = statsSnap();
    try {
      if (st.failOnce && !att['_failed_' + st.name]) {
        att['_failed_' + st.name] = 1; j.attempts = att; await jobSave(j);
        throw new Error('فشل متعمد للاختبار');
      }
      const out = await jobStep(j, st.name);
      st.status = 'ok'; st.ms = Date.now() - t0; st.at = new Date().toISOString();
      st.hits = out.hits || []; st.note = out.note || ''; st.err = '';
      { const d = statsDelta(stepSnap); att._tavily = (att._tavily || 0) + d.tavily; att._gemini = (att._gemini || 0) + d.gemini; att._tin = (att._tin || 0) + d.tin; att._tout = (att._tout || 0) + d.tout; j.attempts = att; }
      (j.log = j.log || []).push({ step: st.name, attempt: (att[st.name] || 1), ok: true, ms: st.ms, n: (st.hits || []).length, at: st.at, tavily: att._tavily, gemini: att._gemini });
    } catch (e) {
      st.err = String((e && e.message) || e).slice(0, 120); st.ms = Date.now() - t0; st.at = new Date().toISOString();
      att[st.name] = (att[st.name] || 0) + 1; j.attempts = att;
      (j.log = j.log || []).push({ step: st.name, attempt: att[st.name], err: st.err, at: st.at });
      await jobSave(j);
      if (att[st.name] < 2) {
        try {
          const out2 = await jobStep(j, st.name);
          st.status = 'ok'; st.ms = Date.now() - t0; st.at = new Date().toISOString();
          st.hits = out2.hits || []; st.note = out2.note || ''; st.err = '';
          att[st.name] = att[st.name] + 1; j.attempts = att;
          (j.log = j.log || []).push({ step: st.name, attempt: att[st.name], ok: true, n: (st.hits || []).length, at: st.at });
          await jobSave(j);
          continue;
        } catch (e2) {
          st.status = 'error'; st.err = String((e2 && e2.message) || e2).slice(0, 120);
          (j.log = j.log || []).push({ step: st.name, attempt: att[st.name] + 1, err: st.err, at: new Date().toISOString() });
          await jobSave(j);
          continue;
        }
      }
      st.status = 'error';
      await jobSave(j);
      continue;
    }
    await jobSave(j);
  }
  j.status = steps.some(s => s.status === 'error') ? 'partial' : 'done';
  j.attempts = att;
  await jobSave(j);
  console.log('job done', j.id, j.status);
  return j;
}
async function resumePendingJobs() {
  try {
    await jobTable();
    const r = await pool.query("SELECT id,status,kind FROM research_jobs WHERE status IN ('running','paused') AND updated_at > now() - interval '2 days' ORDER BY created_at LIMIT 20");
    console.log('job resume scan', r.rows.length);
    for (const row of r.rows) {
      console.log('job resume start', row.id, row.status, row.kind || 'research');
      const p = row.kind === 'plan' ? planRun(row.id, { resume: true }) : jobRun(row.id, { resume: true });
      p.then(j => console.log('job resume done', j.id, j.status)).catch(e => console.error('job resume fail', row.id, e.message));
    }
  } catch (e) { console.error('job resume scan fail', e.message); }
}
function parseJobCommand(text) {
  const m = String(text || '').trim().match(/^\/(?:job|مهمة)\s+([\s\S]+)$/i);
  return m ? m[1].trim().slice(0, 200) : '';
}
async function jobCreate(chatId, query) {
  await jobTable();
  const raw = String(query || '').trim().slice(0, 200);
  const pm = raw.match(/#pause:(\d+)/); const fm = raw.match(/#fail:([a-z]+)/);
  const pauseAt = pm ? parseInt(pm[1], 10) : null;
  const failOnce = fm ? fm[1] : null;
  const q = raw.replace(/#\w+:\w+/g, '').trim();
  const id = crypto.randomBytes(4).toString('hex');
  const steps = JOB_STEPS.map(n => ({ name: n, status: 'pending', hits: [], note: '', err: '', failOnce: failOnce === n }));
  const attempts = {}; if (pauseAt != null) attempts._pauseAt = pauseAt;
  await pool.query('INSERT INTO research_jobs(id,chat_id,query,steps,log,status,attempts) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [id, chatId, q, JSON.stringify(steps), JSON.stringify([]), 'running', JSON.stringify(attempts)]);
  attempts._snap = statsSnap();
  await pool.query('UPDATE research_jobs SET attempts=$2 WHERE id=$1', [id, JSON.stringify(attempts)]);
  await tgSend(chatId, '🧩 مهمة متعددة الخطوات بدأت: ' + id + '\nالاستعلام: ' + q + '\nالخطوات: ' + steps.length + '\nمتابعة السجل: /jobstatus ' + id);
  console.log('job created', id, chatId, q.slice(0, 40), 'pauseAt', pauseAt, 'failOnce', failOnce);
  return id;
}
async function jobStatusText(id) {
  const j = await jobGet(id);
  if (!j) return 'مفيش مهمة بالرقم ' + id;
  if (j.kind === 'plan') {
    const plan = Array.isArray(j.plan) ? j.plan : [];
    const lines = plan.map(s => s.n + ') ' + s.title + ' [' + (s.kind === 'external' ? 'خارجية' : 'قراءة') + '] — ' + (s.status === 'ok' ? 'تمام' : s.status === 'awaiting' ? 'مستنية موافقتك' : s.status === 'approved' ? 'اتوافق عليها' : s.status === 'error' ? ('فشل: ' + s.err) : 'لسه')).join('\n');
    const ju = j.attempts || {};
    return '🗺️ خطة ' + j.id + '\nالحالة: ' + j.status + '\nالهدف: ' + j.query + '\n\n' + lines + (ju._need ? '\n\n⛔ محتاج موافقة على: ' + ju._need.action + ' — الهدف: ' + ju._need.target : '');
  }
  const steps = j.steps || [];
  const lines = steps.map((s, i) => (i + 1) + ') ' + s.name + ' — ' + (s.status === 'ok' ? ('تمام، ' + (s.hits || []).length + ' نتيجة، ' + s.ms + 'ms') : s.status === 'error' ? ('فشل: ' + s.err) : 'لسه')).join('\n');
  const lg = (j.log || []).map(x => (x.at || '').slice(11, 19) + ' — ' + x.step + ' — محاولة ' + x.attempt + (x.ok ? ' — نجحت (' + (x.n || 0) + ')' : ' — فشلت: ' + x.err)).join('\n');
  const ju = j.attempts || {};
  const usage = 'استهلاك المهمة: Tavily ' + (ju._tavily || 0) + ' كريدت — Gemini ' + (ju._gemini || 0) + ' نداء — توكنات: مدخل ' + (ju._tin || 0) + ' / مخرج ' + (ju._tout || 0);
  return '🧩 مهمة ' + j.id + '\nالحالة: ' + j.status + '\nالاستعلام: ' + j.query + '\n\n' + lines + '\n\nسجل المحاولات:\n' + (lg || '—') + '\n\n' + usage;
}
// ---------- phase 3: dynamic plan jobs with an approval gate ----------
const EXTERNAL_RE = /\b(send|email|mail|whatsapp|telegram|message|sms|post|publish|deploy|release|pay|buy|order|book|subscribe|invite|share|delete|remove|refund|transfer|account|password)\b|(ابعت|ارسل|أرسل|رسالة|رسائل|ايميل|إيميل|بريد|واتساب|تليجرام|انشر|ديبلوي|ادفع|اشتري|اطلب|احجز|اشترك|امسح|تحويل|حوّل|أحوّل|احول|حوالة|باسورد|كلمة السر)/i;
function parsePlanCommand(text) {
  const m = String(text || '').trim().match(/^\/(?:plan|خطة|خطط)\s+([\s\S]+)$/i);
  return m ? m[1].trim().slice(0, 900) : '';
}
function looksMultiStep(text) {
  const t = String(text || '');
  if (t.length < 140) return false;
  const cues = (t.match(/(ثم|بعدها|بعد كده|وبعدين|بعد ذلك|خطوة|خطوات|أولا|أولاً|ثانيا|ثانياً|وبعد|\n\s*\d[\.\)-])/g) || []).length;
  return cues >= 2;
}
async function planWrite(goal) {
  const sys = 'أنت مخطط مهام. ترجع JSON بس، من غير أي كلام حواليه. ممنوع أي خطوة لتجاوز تحقق أو انتحال أهلية أو مخالفة شروط المزوّد: لو الهدف محتاج تحقق، الخطوة تقول إنها محتاجة تدخل بشري من صاحب الحساب.';
  const prompt = 'الهدف: ' + goal + '\n\n' +
    'اكتب خطة من 2 لـ 6 خطوات تنفذ الهدف. كل خطوة: title قصير، kind إما "read" (قراءة أو حساب أو تحليل، من غير أي أثر خارجي) أو "external" (أي حاجة بتطلع برة: إرسال رسالة أو إيميل أو نشر أو دفع أو حجز أو ديبلوي أو تغيير إعدادات حساب)، action (وصف الفعل بالظبط)، target (الهدف بالظبط: الشخص أو الحساب أو المكان)، message (لو الخطوة إرسال: نص الرسالة اللي هتتبعت).\n' +
    'الشكل المطلوب بالحرف: {"steps":[{"title":"...","kind":"read","action":"...","target":"..."}]}';
  let arr = null;
  for (let attempt = 0; attempt < 2 && !arr; attempt++) {
    let txt = '';
    try { txt = await callGemini(sys, [{ role: 'user', content: prompt }], null, false); } catch (e) { txt = ''; }
    const m = String(txt || '').match(/\{[\s\S]*\}/);
    if (!m) continue;
    try { const obj = JSON.parse(m[0]); if (obj && Array.isArray(obj.steps) && obj.steps.length) arr = obj.steps; } catch (e) {}
  }
  if (!arr) arr = [{ title: 'تنفيذ الطلب', kind: 'read', action: 'تحليل الطلب وكتابة النتيجة', target: 'المستخدم' }];
  return arr.slice(0, 6).map((s, i) => {
    const action = String(s.action || s.title || '').slice(0, 200);
    const target = String(s.target || '').slice(0, 200);
    const kind = (String(s.kind || '') === 'external' || EXTERNAL_RE.test(action + ' ' + target + ' ' + String(s.title || ''))) ? 'external' : 'read';
    return { n: i + 1, title: String(s.title || action).slice(0, 120), kind: kind, action: action, target: target, message: String(s.message || '').slice(0, 1500), status: 'pending', result: '', err: '' };
  });
}
async function jobSavePlan(j) {
  await pool.query('UPDATE research_jobs SET plan=$2,log=$3,status=$4,attempts=$5,updated_at=now() WHERE id=$1',
    [j.id, JSON.stringify(j.plan || []), JSON.stringify(j.log || []), j.status, JSON.stringify(j.attempts || {})]);
}
async function jobAwaiting(chatId) {
  const r = await pool.query("SELECT * FROM research_jobs WHERE chat_id=$1 AND status='awaiting_approval' AND updated_at > now() - interval '2 days' ORDER BY created_at DESC LIMIT 1", [String(chatId)]);
  return r.rows[0] || null;
}
async function planCreate(chatId, goal) {
  await jobTable();
  const raw = String(goal || '').trim().slice(0, 900);
  const pm = raw.match(/#pause:(\d+)/);
  const pauseAt = pm ? parseInt(pm[1], 10) : null;
  const g = raw.replace(/#\w+:\w+/g, '').trim();
  const plan = await planWrite(g);
  const id = crypto.randomBytes(4).toString('hex');
  const attempts = {}; if (pauseAt != null) attempts._pauseAt = pauseAt;
  await pool.query("INSERT INTO research_jobs(id,chat_id,query,steps,log,status,attempts,kind,plan) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [id, String(chatId), g, JSON.stringify([]), JSON.stringify([]), 'running', JSON.stringify(attempts), 'plan', JSON.stringify(plan)]);
  const lines = plan.map(s => s.n + ') ' + s.title + (s.kind === 'external' ? ' — خارجية (تحتاج موافقة)' : ' — قراءة/حساب')).join('\n');
  await tgSend(chatId, '🗺️ خطة المهمة ' + id + ':\n' + g + '\n\n' + lines + '\n\nهبدأ بالخطوات اللي من غير أثر خارجي، وهقف قبل أي خطوة خارجية أطلب موافقتك.\nمتابعة: /jobstatus ' + id);
  console.log('plan created', id, chatId, plan.length, 'pauseAt', pauseAt);
  return id;
}
async function planStepExec(j, st, plan) {
  const done = plan.filter(s => s.status === 'ok' && s.result).map(s => 'خطوة ' + s.n + ' (' + s.title + '): ' + String(s.result).slice(0, 600)).join('\n\n');
  if (st.kind === 'external') {
    const mm = String(st.target || '').match(/([0-9]{5,20})/);
    const to = mm ? mm[1] : String(j.chat_id);
    const body = st.message && st.message.length > 3 ? st.message : ('تنفيذ الخطوة ' + st.n + ': ' + st.action + (done ? '\n\n' + done : ''));
    await tgSend(to, body);
    console.log('plan external sent', j.id, st.n, to, body.length);
    return 'اتبعت إلى ' + to + ' (' + body.length + ' حرف)';
  }
  const looksRead = /(اقرا|اقرأ|قراءة|افتح|صفحة|رابط|لينك|read|fetch|page|open|url)/i.test(String(st.action || '') + ' ' + String(st.title || '') + ' ' + String(st.target || ''));
  const urlPool = [String(st.target || ''), String(st.action || '')].concat(looksRead ? [String(j.query || ''), String(done || '')] : []).join(' ');
  const urlm = urlPool.match(/https?:\/\/[^\s)\]]+/);
  if (urlm) {
    const u = urlm[0];
    const preGate = verifyUrlOnly(u);
    if (preGate) {
      if (j.attempts && j.attempts._verifyRetry) { console.log('verify still required', j.id, st.n, preGate.kind, u); return 'اللينك لسه محتاج تحقق خارجي (' + preGate.kind + ')، سيبتها وكمّلت الخطوات المستقلة: ' + u; }
      console.log('verify url classified', j.id, st.n, preGate.kind, u);
      const perr = new Error('External Verification: ' + preGate.kind); perr.verify = preGate; throw perr;
    }
    let txt = '';
    try { txt = await readUrlText(u, 4000); }
    catch (e) { console.log('plan read fail', j.id, u, e.kind || '', e.message); if (VERIFY_URL_RE.test(u)) console.log('verify unavailable', j.id, st.n, u, e.kind || '', e.message); throw new Error('الصفحة مش متاحة: ' + String(e.message || e).slice(0, 80)); }
    const gate = verifyGate(u, txt);
    if (gate) {
      if (j.attempts && j.attempts._verifyRetry) { console.log('verify still required', j.id, st.n, gate.kind, u); return 'الصفحة لسه طالبة تحقق خارجي (' + gate.kind + ')، سيبتها وكمّلت الخطوات المستقلة: ' + u; }
      const err = new Error('External Verification: ' + gate.kind); err.verify = gate; throw err;
    }
    return 'الصفحة اتقرأت (' + String(txt).length + ' حرف): ' + String(txt).replace(/\s+/g, ' ').slice(0, 800);
  }
  const prompt = 'الهدف الكامل: ' + j.query + '\n\n' + (done ? 'اللي خلص قبل كده:\n' + done + '\n\n' : '') +
    'الخطوة الحالية (' + st.n + '): ' + st.action + '\nنفذها واكتب النتيجة باختصار مفيد بالعربي، من غير مقدمات.';
  const out = await callGemini('أنت منفذ مهام دقيق. تكتب بالعربي. ممنوع تدّعي إنك عملت حاجة خارجية.', [{ role: 'user', content: prompt }], null, false);
  return String(out || '').trim().slice(0, 1500);
}
async function planRun(id, opts) {
  const o = opts || {};
  await jobTable();
  const j = await jobGet(id);
  if (!j) throw new Error('مفيش مهمة بالرقم ده');
  const plan = Array.isArray(j.plan) ? j.plan : [];
  const att = j.attempts || {};
  if (o.resume) att._resume = 1;
  j.log = j.log || [];
  const okCount = () => plan.filter(s => s.status === 'ok').length;
  const shouldPause = () => (att._pauseAt != null && !att._resume && okCount() >= att._pauseAt);
  j.status = 'running'; j.plan = plan; j.attempts = att;
  if (shouldPause()) {
    j.status = 'paused'; await jobSavePlan(j);
    console.log('plan paused', j.id, 'after', att._pauseAt);
    return j;
  }
  for (let i = 0; i < plan.length; i++) {
    const st = plan[i];
    if (st.status === 'ok') continue;
    if (st.kind === 'external' && st.status !== 'approved') {
      const eu = (String(st.target || '') + ' ' + String(st.action || '')).match(/https?:\/\/[^\s)\]]+/);
      const eGate = eu ? verifyUrlOnly(eu[0]) : null;
      if (eGate) {
        st.status = 'awaiting_verify';
        j.status = 'awaiting_verification';
        const eAsk = '🔐 وقفت عند خطوة محتاجة تحقق خارجي (' + st.n + ' من ' + plan.length + ')\n' + (eGate.ask || 'تحقق خارجي') + '\nاللينك: ' + eGate.url + '\nنوع التحقق: ' + eGate.kind + '\nخلصه بنفسك ورد «خلصت التحقق» عشان أكمل من نفس الخطوة، أو «الغي» عشان أوقف المهمة.';
        att._verify = { n: st.n, url: eGate.url, kind: eGate.kind, ask: eGate.ask, text: eAsk };
        j.plan = plan; j.attempts = att; await jobSavePlan(j);
        await tgSend(j.chat_id, eAsk);
        console.log('plan verify pause', j.id, st.n, eGate.kind, eGate.url, 'byUrl');
        return j;
      }
      st.status = 'awaiting';
      j.status = 'awaiting_approval';
      const line = '⛔ وقفت قبل خطوة خارجية (' + st.n + ' من ' + plan.length + '): ' + st.action + '\nالهدف بالظبط: ' + (st.target || j.chat_id) + '\nمكملش غير لما توافق. رد «موافق» عشان أكمل، أو «الغي» عشان أوقف المهمة.';
      att._need = { n: st.n, action: st.action, target: st.target || String(j.chat_id), text: line };
      j.attempts = att; j.plan = plan; await jobSavePlan(j);
      await tgSend(j.chat_id, line);
      console.log('plan awaiting approval', j.id, st.n, String(st.action).slice(0, 40));
      return j;
    }
    const t0 = Date.now();
    try {
      st.result = await planStepExec(j, st, plan);
      st.status = 'ok'; st.ms = Date.now() - t0; st.err = '';
      j.log.push({ step: 'p' + st.n, ok: true, ms: st.ms, at: new Date().toISOString() });
    } catch (e) {
      if (e && e.verify) {
        st.status = 'awaiting_verify';
        j.status = 'awaiting_verification';
        const askLine = '🔐 وقفت عند خطوة محتاجة تحقق خارجي (' + st.n + ' من ' + plan.length + ')\n' + (e.verify.ask || 'تحقق خارجي') + '\nاللينك: ' + e.verify.url + '\nنوع التحقق: ' + e.verify.kind + '\nخلصه بنفسك ورد «خلصت التحقق» عشان أكمل من نفس الخطوة، أو «الغي» عشان أوقف المهمة.';
        att._verify = { n: st.n, url: e.verify.url, kind: e.verify.kind, ask: e.verify.ask, text: askLine };
        j.plan = plan; j.attempts = att; await jobSavePlan(j);
        await tgSend(j.chat_id, askLine);
        console.log('plan verify pause', j.id, st.n, e.verify.kind, e.verify.url);
        return j;
      }
      st.status = 'error'; st.err = String((e && e.message) || e).slice(0, 140); st.ms = Date.now() - t0;
      j.log.push({ step: 'p' + st.n, err: st.err, at: new Date().toISOString() });
    }
    j.plan = plan; await jobSavePlan(j);
    console.log('plan step', j.id, st.n, st.status, st.ms || 0);
    if (shouldPause()) {
      j.status = 'paused'; j.plan = plan; j.attempts = att; await jobSavePlan(j);
      console.log('plan paused', j.id, 'after', att._pauseAt);
      return j;
    }
  }
  j.status = plan.some(s => s.status === 'error') ? 'partial' : 'done';
  j.plan = plan; await jobSavePlan(j);
  const done = plan.map(s => s.n + ') ' + s.title + ' — ' + (s.status === 'ok' ? 'تمام' : 'فشل: ' + s.err)).join('\n');
  const last = plan.slice().reverse().find(s => s.status === 'ok' && s.result);
  let planOut = '✅ المهمة ' + j.id + ' خلصت (' + j.status + ')\n' + done + (last ? '\n\nآخر نتيجة:\n' + String(last.result).slice(0, 800) : '');
  try {
    const rv = await reviewRun('plan', planOut, plan.filter(s => s.status === 'ok' && s.result).map(s => ({ n: s.n, url: 'خطوة ' + s.n + ' — ' + s.title, text: String(s.result) })));
    planOut = reviewBodyWithSection(planOut, rv);
    console.log('review plan', j.id, rv.status, rv.confidence, (rv.unproven || []).length);
  } catch (e) { console.error('review plan fail', j.id, e.message); }
  j.attempts = Object.assign({}, j.attempts || {}, { _out: planOut });
  await jobSavePlan(j);
  await tgSend(j.chat_id, planOut);
  console.log('plan done', j.id, j.status);
  return j;
}
async function handleApproval(chatId, text) {
  const t = String(text || '').trim();
  const yes = /^(\/موافق|موافق|اوافق|أوافق|approve)$/i.test(t);
  const no = /^(\/الغي|الغي|ألغي|الغاء|cancel)$/i.test(t);
  const vdone = /^(خلصت التحقق|تم التحقق|عملت التحقق|خلصت|تم|verify done|\/verify)$/i.test(t);
  if (!yes && !no && !vdone) return false;
  let j = null;
  if (vdone && !yes && !no) j = (await jobVerifyAwaiting(chatId)) || (await jobAwaiting(chatId));
  else j = await jobAwaiting(chatId);
  if (!j) return false;
  const plan = Array.isArray(j.plan) ? j.plan : [];
  if (no) {
    plan.forEach(s => { if (s.status === 'awaiting') s.status = 'canceled'; });
    j.status = 'canceled'; j.plan = plan; await jobSavePlan(j);
    await tgSend(chatId, '🛑 وقفت المهمة ' + j.id + '.');
    console.log('plan canceled', j.id);
    return true;
  }
  const st = plan.find(s => s.status === 'awaiting' || s.status === 'awaiting_verify');
  const wasVerify = Boolean(st && st.status === 'awaiting_verify');
  if (st) st.status = wasVerify ? 'pending' : 'approved';
  j.status = 'running';
  j.plan = plan;
  j.attempts = Object.assign({}, j.attempts || {}, { _resume: 1, _verifyRetry: wasVerify ? 1 : (j.attempts && j.attempts._verifyRetry) || 0 });
  if (wasVerify) delete j.attempts._verify;
  await jobSavePlan(j);
  await tgSend(chatId, (wasVerify ? '👍 تمام، هرجع لنفس الخطوة ' : '👍 تمام، كملت من الخطوة ') + (st ? st.n : '') + '.');
  console.log('plan approved', j.id, st ? st.n : 0);
  planRun(j.id, { resume: true }).catch(e => console.error('plan resume fail', j.id, e.message));
  return true;
}
function parseResearchCommand(text) {
  const m = String(text || '').trim().match(/^\/(?:research|بحث)\s+([\s\S]+)$/i);
  return m ? m[1].trim().slice(0, 4000) : '';
}
async function tgResearch(chatId, topic, opts) {
  const started = Date.now();
  await tgSend(chatId, '🧠 تمام، بدأت بحث حقيقي في مصادر مفتوحة. هياخد من دقيقة لـ ٣ دقايق، وهبعتلك التقرير على أجزاء.');
  let lastNote = 0;
  const note = async (msg) => { const now = Date.now(); if (now - lastNote < 20000) return; lastNote = now; try { await tgSend(chatId, msg); } catch (e) {} };
  try {
    const rep = await deepResearchV2(topic, Object.assign({ note }, opts || {}));
    await pool.query('INSERT INTO tg_messages(chat_id,role,content) VALUES($1,$2,$3)', [chatId, 'assistant', rep]).catch(() => {});
    await tgSend(chatId, rep);
    console.log('tg research ok', chatId, rep.length, Date.now() - started);
  } catch (e) {
    console.error('tg research fail', chatId, e.status || '', e.message);
    await tgSend(chatId, 'معلش، البحث وقع: ' + String(e.message).slice(0, 150)).catch(() => {});
  }
}
app.post('/admin/research', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  const topic = String((req.body && req.body.topic) || '').slice(0, 6000);
  if (topic.length < 20) return res.status(400).json({ error: 'topic too short' });
  const id = crypto.randomBytes(8).toString('hex');
  researchJobs.set(id, { status: 'running', started: Date.now(), report: '' });
  deepResearchV2(topic, {}).then(rep => { const j = researchJobs.get(id); if (j) { j.status = 'done'; j.report = rep; j.ms = Date.now() - j.started; } console.log('research admin done', id, rep.length); })
    .catch(e => { const j = researchJobs.get(id); if (j) { j.status = 'error'; j.error = String(e.message || e).slice(0, 200); } console.error('research admin fail', id, e.status || '', e.message); });
  return res.json({ ok: true, id });
});
app.get('/admin/last', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  const n = Math.min(Number(req.query.n) || 3, 10);
  const chatId = String(req.query.chatId || '').trim();
  const q = chatId
    ? pool.query('SELECT chat_id, role, content, created_at FROM tg_messages WHERE chat_id=$2 ORDER BY id DESC LIMIT $1', [n, chatId])
    : pool.query('SELECT chat_id, role, content, created_at FROM tg_messages ORDER BY id DESC LIMIT $1', [n]);
  q.then(r => {
    return res.json({ rows: r.rows.map(x => ({ chat: String(x.chat_id), role: x.role, at: x.created_at, len: String(x.content || '').length, content: String(x.content || '') })) });
  }).catch(e => { console.error('admin last', e.message); return res.status(500).json({ error: 'db' }); });
});
app.get('/admin/job', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  jobGet(String(req.query.id || '')).then(j => { if (!j) return res.sendStatus(404); return res.json(j); }).catch(e => { console.error('admin job', e.message); return res.status(500).json({ error: 'db' }); });
});
app.get('/admin/tgmsgs', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  pool.query("SELECT chat_id, role, left(content,70) AS c, created_at FROM tg_messages ORDER BY id DESC LIMIT 30").then(r => {
    return res.json({ rows: r.rows.map(x => ({ chat: String(x.chat_id), role: x.role, c: String(x.c || '').replace(/\s+/g,' ').slice(0,70), at: x.created_at })) });
  }).catch(e => { console.error('admin tgmsgs', e.message); return res.status(500).json({ error: 'db' }); });
});
app.get('/admin/chats', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  pool.query('SELECT chat_id, name, created_at FROM tg_users ORDER BY created_at DESC LIMIT 10').then(r => {
    return res.json({ rows: r.rows.map(x => ({ chat_id: String(x.chat_id), name: String(x.name || '').slice(0, 40), created_at: x.created_at })) });
  }).catch(e => { console.error('admin chats', e.message); return res.status(500).json({ error: 'db' }); });
});
app.post('/admin/run', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  const chatId = String((req.body && req.body.chatId) || '').trim();
  const text = String((req.body && req.body.text) || '').slice(0, 4000);
  if (!/^-?[0-9]{5,20}$/.test(chatId) || text.length < 10) return res.status(400).json({ error: 'bad input' });
  const planAsk = parsePlanCommand(text);
  if (planAsk) {
    (async () => { try { const id = await planCreate(chatId, planAsk); planRun(id).catch(e => console.error('admin plan fail', e.message)); } catch (e) { console.error('admin plan create fail', e.message); } })();
    return res.json({ ok: true, chatId: chatId, mode: 'plan' });
  }
  if (/^(\/موافق|موافق|اوافق|أوافق|approve|\/الغي|الغي|ألغي|الغاء|cancel)$/i.test(text.trim())) {
    handleApproval(chatId, text).then(hit => console.log('admin approval', hit)).catch(e => console.error('admin approval fail', e.message));
    return res.json({ ok: true, chatId: chatId, mode: 'approval' });
  }
  const jobAsk = parseJobCommand(text);
  if (jobAsk) { jobCreate(chatId, jobAsk).then(id => jobRun(id)).catch(e => console.error('admin job fail', e.message)); return res.json({ ok: true, chatId: chatId, mode: 'job' }); }
  const jobStatusReq = text.trim().match(/^\/jobstatus\s+([A-Za-z0-9]{4,})$/i);
  if (jobStatusReq) { jobStatusText(jobStatusReq[1]).then(t => tgSend(chatId, t)).catch(e => console.error('admin jobstatus', e.message)); return res.json({ ok: true, chatId: chatId, mode: 'jobstatus' }); }
  const multi = parseMultiCommand(text);
  if (multi) { multiSearchReport(chatId, multi).catch(e => console.error('admin multi fail', e.message)); return res.json({ ok: true, chatId: chatId, mode: 'multi' }); }
  const srcList = (text.match(/#src:\S+/g) || []).map(x => x.slice(5));
  const cleanAsk = text.replace(/#src:\S+/g, '').trim();
  tgResearch(chatId, cleanAsk, srcList.length ? { extraSources: srcList } : {}).catch(e => console.error('admin run fail', e.message));
  return res.json({ ok: true, chatId: chatId, extraSources: srcList.length });
});
let adminSaySeq = 0;
app.post('/admin/agent-resend', async (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  try {
    const r = await pool.query("SELECT id,name,bytes FROM agent_files WHERE direction='out' ORDER BY id DESC LIMIT 1");
    if (!r.rows.length) return res.status(404).json({ error: 'no file' });
    const chatId = String((req.body && req.body.chatId) || '1956452819');
    const buf = Buffer.from(r.rows[0].bytes);
    await tgSendPhoto(chatId, buf, 'image/png', 'سكرين شوت من جهازك (@cushot)');
    return res.json({ ok: true, sent: true, name: r.rows[0].name, bytes: buf.length });
  } catch (e) { return res.json({ ok: false, error: String((e && e.message) || e).slice(0, 200) }); }
});
app.post('/admin/say', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  const chatId = String((req.body && req.body.chatId) || '').trim();
  const text = String((req.body && req.body.text) || '').slice(0, 4000);
  if (!/^-?[0-9]{5,20}$/.test(chatId) || !text.trim()) return res.status(400).json({ error: 'bad input' });
  const sent = [];
  const send = async (to, body) => { sent.push({ to: String(to), text: String(body) }); try { return await tgSend(to, body); } catch (e) { return null; } };
  const t0 = Date.now();
  adminSaySeq += 1;
  const msgId = Number(String(Date.now()).slice(-8)) * 100 + (adminSaySeq % 100);
  botHandle({ channel: 'tg', userId: chatId, userName: 'Bench', msgId: msgId, isText: true, rawText: text, mediaAtt: null, send: send, sendMenu: tgSendMenuInline, sendPhoto: tgSendPhoto, sendAudio: tgSendAudio, sendVoice: tgSendVoice })
    .then(() => res.json({ ok: true, ms: Date.now() - t0, sent: sent }))
    .catch(e => res.json({ ok: false, ms: Date.now() - t0, error: String((e && e.message) || e).slice(0, 200), sent: sent }));
});
app.post('/admin/gemini-bench', async (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: 'no key' });
  const model = String((req.body && req.body.model) || '').slice(0, 80);
  const prompt = String((req.body && req.body.prompt) || '').slice(0, 4000);
  if (!model || !prompt) return res.status(400).json({ error: 'bad input' });
  const t0 = Date.now();
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + key, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 4096 } })
    });
    const j = await r.json();
    const ms = Date.now() - t0;
    if (!r.ok) return res.json({ ok: false, model, status: r.status, ms, error: String((j.error && j.error.message) || 'failed').slice(0, 300) });
    const cand = (j.candidates && j.candidates[0]) || {};
    const text = ((cand.content && cand.content.parts) || []).map(p2 => p2.text || '').join('');
    return res.json({ ok: true, model, status: r.status, ms, tokens: j.usageMetadata || null, finish: cand.finishReason || null, chars: text.length, text: text.slice(0, 4000) });
  } catch (e) { return res.json({ ok: false, model, ms: Date.now() - t0, error: String(e.message || e).slice(0, 200) }); }
});
app.get('/admin/gemini-models', async (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: 'no key' });
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=' + key);
    const j = await r.json();
    if (!j.models) return res.status(502).json({ error: String(j.error && j.error.message || 'bad response').slice(0, 200) });
    return res.json({ count: j.models.length, models: j.models.map(m => ({ id: String(m.name || '').replace('models/', ''), methods: m.supportedGenerationMethods || [] })) });
  } catch (e) { return res.status(500).json({ error: String(e.message || e).slice(0, 200) }); }
});
app.get('/admin/agents', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  agentBridge.list().then(rows => res.json({ agents: rows })).catch(e => res.status(500).json({ error: String((e && e.message) || e).slice(0, 200) }));
});
app.post('/admin/agent-delete', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  const id = Number((req.body && req.body.id) || 0);
  if (!id) return res.status(400).json({ error: 'bad input' });
  agentBridge.remove(id).then(r => res.json({ ok: !!r, deleted: r || null })).catch(e => res.status(500).json({ error: String((e && e.message) || e).slice(0, 200) }));
});
app.post('/admin/agent-create', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  const machine = String((req.body && req.body.machine) || 'test').slice(0, 80);
  const chatId = String((req.body && req.body.chatId) || '').trim() || null;
  const tok = require('crypto').randomBytes(24).toString('hex');
  agentBridge.register(machine, tok, chatId).then(a => res.json({ ok: true, agent: a, token: tok })).catch(e => res.status(500).json({ error: String((e && e.message) || e).slice(0, 200) }));
});
app.post('/admin/agent-cancel', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  const id = Number((req.body && req.body.id) || 0);
  if (!id) return res.status(400).json({ error: 'bad input' });
  agentBridge.cancel(id).then(r => res.json({ ok: !!r, canceled: r || null })).catch(e => res.status(500).json({ error: String((e && e.message) || e).slice(0, 200) }));
});
app.post('/admin/agent-task', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  const chatId = String((req.body && req.body.chatId) || '').trim();
  const command = String((req.body && req.body.command) || '').slice(0, 2000);
  const agentId = Number((req.body && req.body.agentId) || 0);
  const need = Boolean(req.body && req.body.needApproval);
  const note = String((req.body && req.body.note) || '').slice(0, 900);
  const ts = Number((req.body && req.body.ts) || 0);
  const sig = String((req.body && req.body.sig) || '');
  if (!/^-?[0-9]{5,20}$/.test(chatId) || !command || !agentId) return res.status(400).json({ error: 'bad input' });
  if (ts || sig) {
    const fresh = Math.abs(Date.now() - ts) < 120000;
    const want2 = crypto.createHmac('sha256', want).update(chatId + '|' + command + '|' + ts).digest('hex');
    if (!fresh || sig !== want2) return res.status(403).json({ error: 'bad signature' });
  } else if (process.env.ADMIN_REQUIRE_HMAC === '1') {
    return res.status(403).json({ error: 'signature required' });
  }
  agentBridge.queue(chatId, command, need, agentId, 'admin').then(async r => {
    let prompted = false;
    if (need && r && r.id) {
      try {
        await tgApi('sendMessage', { chat_id: chatId, text: 'محتاج موافقتك قبل ما أنفذ على جهازك:\n' + (note || command.slice(0, 900)) + '\n\nدوس ✅ موافق وأنا أبدأ فورا.', reply_markup: { inline_keyboard: [[{ text: '✅ موافق', callback_data: 'agok:' + r.id }, { text: '❌ إلغاء', callback_data: 'agno:' + r.id }]] } });
        prompted = true;
      } catch (e) { console.error('approve prompt', e.message); }
    }
    res.json({ ...r, prompted: prompted });
  }).catch(e => res.status(500).json({ error: String((e && e.message) || e).slice(0, 200) }));
});
app.post('/admin/agent-put', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  const chatId = String((req.body && req.body.chatId) || '').trim();
  const name = String((req.body && req.body.name) || 'file.bin').slice(0, 120);
  const b64 = String((req.body && req.body.content_base64) || '');
  if (!/^-?[0-9]{5,20}$/.test(chatId) || !b64) return res.status(400).json({ error: 'bad input' });
  const agentId = Number((req.body && req.body.agentId) || 0);
  agentBridge.acceptFile(chatId, name, Buffer.from(b64, 'base64'), agentId || undefined)
    .then(r => res.json(r))
    .catch(e => res.status(500).json({ error: String((e && e.message) || e).slice(0, 200) }));
});
app.post('/admin/chat', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  const text = String((req.body && req.body.text) || '').slice(0, 2000);
  const model = String((req.body && req.body.model) || '').trim();
  if (text.length < 3) return res.status(400).json({ error: 'bad input' });
  const sys = AGENTS.assistant.sys + ' ' + IMG_HINT + (BOT_STYLE_OFF ? '' : ' ' + BOT_STYLE);
  const hist = [{ role: 'user', content: text }];
  const t0 = Date.now();
  (async () => {
    if (model === 'list') {
      let list = MODEL_LIST;
      try { list = await fetchFreeModels(true); } catch (e) { list = MODEL_LIST; }
      return res.json({ ok: true, openrouter: Boolean(OPENROUTER_KEY), gemini_model: MODEL, models: (list || []).map(m => ({ id: m.id, name: m.name })).slice(0, 40) });
    }
    try {
      let reply;
      if (/^gemini/i.test(model)) reply = await callGemini(sys, hist, null, false, model);
      else if (model) reply = await callOpenRouter(sys, hist, model);
      else reply = await callChat(sys, hist, null, false, 'admintest');
      return res.json({ ok: true, model: model || MODEL, ms: Date.now() - t0, len: reply.length, reply });
    } catch (e) {
      return res.status(500).json({ ok: false, model: model || MODEL, ms: Date.now() - t0, error: String(e.message || e).slice(0, 200) });
    }
  })();
});
app.get('/admin/jobs', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  const chat = String(req.query.chat || '');
  const q = chat ? "SELECT id,chat_id,kind,status,query,created_at,updated_at FROM research_jobs WHERE chat_id=$1 ORDER BY created_at DESC LIMIT 5" : "SELECT id,chat_id,kind,status,query,created_at,updated_at FROM research_jobs ORDER BY created_at DESC LIMIT 10";
  pool.query(q, chat ? [chat] : []).then(r => res.json({ rows: r.rows })).catch(e => { console.error('admin jobs', e.message); res.status(500).json({ error: 'db' }); });
});
app.get('/admin/cache', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  (async () => {
    const out = {};
    try { out.search = (await pool.query("SELECT engine, query, jsonb_array_length(results) AS hits, created_at FROM search_cache ORDER BY created_at DESC LIMIT 10")).rows; } catch (e) { out.search = String(e.message || e).slice(0, 120); }
    try { out.pages = (await pool.query("SELECT url, length(text) AS chars, fetched_at FROM pages ORDER BY fetched_at DESC LIMIT 10")).rows; } catch (e) { out.pages = String(e.message || e).slice(0, 120); }
    try { out.reports = (await pool.query("SELECT topic, length(report) AS chars, created_at FROM report_cache ORDER BY created_at DESC LIMIT 10")).rows; } catch (e) { out.reports = String(e.message || e).slice(0, 120); }
    const snap = statsSnap();
    out.tavily_calls = snap.tavily;
    out.gemini_calls = snap.gemini;
    res.json(out);
  })();
});
app.get('/admin/research', (req, res) => {
  const want = process.env.ADMIN_TOKEN || '';
  if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
  const j = researchJobs.get(String(req.query.id || ''));
  if (!j) return res.sendStatus(404);
  return res.json(j);
});
function degenScore(t) {
  const words = String(t || '').split(/\s+/);
  let best = 0;
  for (let i = 0; i < words.length; i++) {
    let run = 1;
    for (let j = i + 1; j < words.length && words[j] === words[i]; j++) run++;
    if (run > best) best = run;
  }
  const tri = String(t || '').match(/(\S+\s+\S+\s+\S+)(\s+\1){2,}/);
  return Math.max(best, tri ? 5 : 0);
}
function cutDegen(t) {
  const words = String(t || '').split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    let run = 1;
    for (let j = i + 1; j < words.length && words[j] === words[i]; j++) run++;
    if (run >= 6) return words.slice(0, i).join(' ').trim();
  }
  return String(t || '').trim();
}
function stripUnverifiedLinks(reply, ctx) {
  const text = String(reply || '');
  const urls = text.match(/https?:\/\/[^\s)\]]+/g) || [];
  let out = text;
  let dropped = 0;
  for (const u of urls) {
    let host = '';
    try { host = new URL(u).hostname.replace(/^www\./, ''); } catch (e) { host = ''; }
    if (!host) continue;
    if (String(ctx || '').toLowerCase().indexOf(host.toLowerCase()) >= 0) continue;
    out = out.split(u).join('(لينك غير مؤكد، شيلته)');
    dropped++;
  }
  return { text: out, dropped: dropped };
}
const TASK_JOB_RE = /(تقرير|بحث|خطّط|خطط|نفّذ|خطة)/;
const TASK_DELIVER_RE = /(ابعتلي|سلّمني|لما تخلص|ابعتلى)/;
function codeFileFor(reply) {
  if (!reply || typeof reply !== 'string') return null;
  const blocks = Array.from(reply.matchAll(/```([a-zA-Z0-9+#-]*)\n([\s\S]*?)```/g));
  if (!blocks.length) return null;
  const code = blocks.map(b => b[2]).join('\n\n').replace(/\s+$/, '');
  const lines = code.split('\n').length;
  if (lines < 40) return null;
  const lang = String(blocks[0][1] || '').toLowerCase();
  const ext = { js: 'js', javascript: 'js', ts: 'ts', typescript: 'ts', python: 'py', py: 'py', html: 'html', css: 'css', json: 'json', bash: 'sh', sh: 'sh', shell: 'sh', sql: 'sql', java: 'java', kotlin: 'kt', php: 'php', c: 'c', cpp: 'cpp', go: 'go', rust: 'rs', yaml: 'yml', yml: 'yml', dart: 'dart', swift: 'swift' }[lang] || 'txt';
  const name = 'code-' + Date.now().toString(36) + '.' + ext;
  const prose = reply.replace(/```[a-zA-Z0-9+#-]*\n[\s\S]*?```/g, '').trim();
  const note = 'الكود كامل في الملف ده: ' + name + ' (' + lines + ' سطر).';
  return { buf: Buffer.from(code + '\n', 'utf8'), name: name, note: note, prose: prose };
}
const SCRIPT_SYS = 'فضّل مكتبات بايثون القياسية دايماً: tkinter للواجهة، sqlite3 للتخزين، urllib للشبكة، csv/json للملفات. متستخدمش مكتبة خارجية إلا لو القياسية مش قادرة. استخدم tkinter فقط لأي واجهة (بييجي مع بايثون ومش محتاج تثبيت). ممنوع PyQt5 أو PyQt6 أو PySide أو customtkinter أو أي مكتبة واجهة تانية. اكتب كود بايثون فقط لطلب المستخدم. ممنوع أي شرح أو مقدمات أو نقاش. ممنوع علامات ``` . ممنوع أي كلام قبل الكود أو بعده. الكود كامل وجاهز للتشغيل على ويندوز ببايثون 3، ومعالجة الأخطاء حقيقية، والمخرَج بالعربي.';
function cuIntent(t) {
  const s = String(t || '').trim();
  if (!s || s.length > 500 || s.startsWith('/')) return '';
  if (/(سكربت|سكريبت|script|كود|code|python|بايثون|npm|pip|exe|apk|adb)/i.test(s)) return '';
  if (/(مقال|موضوع|رسالة|رسايل|ايميل|إيميل|بوست|قصيدة|قصة|تلخيص|لخص|اشرح|فسر|ترجم|احسب)/i.test(s)) return '';
  const strong = /(افتح|فتح|دوس|اضغط|ادخل|دخل|روح|سجل دخول|ارفع|نزّل|نزل|سكرول|انزل|اطلع|تنقل|صور الشاشة|سكرين شوت|screenshot)/i;
  const weak = /(اكتب|شغّل|شغل)/i;
  const browserTarget = /(كروم|إيدج|ادج|ايدج|edge|chrome|متصفح|براوزر|browser|نافذة|موقع|صفحة|لينك|رابط|جوجل|google|يوتيوب|فيسبوك|facebook)/i;
  const anyTarget = /(موقع|صفحة|لينك|رابط|متصفح|كروم|إيدج|ادج|ايدج|edge|chrome|browser|شاشة|سكرين|نافذة|برنامج|تطبيق|اندرويد ستوديو|android studio|يوتيوب|جوجل|google|فيسبوك|facebook|تلجرام|تيليجرام|https?:)/i;
  if (strong.test(s) && anyTarget.test(s)) return s;
  if (weak.test(s) && browserTarget.test(s)) return s;
  return '';
}
function agentScriptIntent(t) {
  const s = String(t || '').trim();
  if (!s || s.length > 400 || s.startsWith('/')) return '';
  if (/(جافا\s*سكريبت|javascript|node|html|css|php|react|sql|bash|shell|powershell)/i.test(s)) return '';
  const asksScript = /(سكربت|سكريبت|script|برنامج|تطبيق|أبليكيشن|ابليكيشن|app|أداة|اداة|tool|كود|code)/i.test(s);
  const asksWrite = /(اكتب|اعمل|سوّي|سوي|اعملي|انشئ|أنشئ|عايز|محتاج|شغل|نفذ|جرب|اختبر|صمم|صممي|صمملي|ابني|بنلي)/i.test(s);
  const py = /(python|بايثون)/i.test(s);
  if (!(py && asksWrite) && !(asksScript && asksWrite)) return '';
  return s;
}
function scriptFileName(t) {
  const s = String(t || '');
  if (/نظام|system|جهاز|disk|مساحة|نسخة|version/i.test(s)) return 'system_info.py';
  return 'script_' + String(Date.now()).slice(-6) + '.py';
}
function stripCodeFence(x) {
  return String(x || '').replace(/^\s*```[a-zA-Z]*\s*/,'').replace(/```\s*$/,'').trim();
}
function agentRunCommands(text) {
  const raw = String(text || '');
  if (!raw || raw.length > 800) return [];
  const lines = raw.split(/\r?\n/).map(l => l.replace(/^[\s*\-\u2022]+/, '').replace(/^\d+[.)\-]\s*/, '').trim()).filter(Boolean);
  const out = [];
  for (const line of lines) {
    const m = line.match(/^\/(?:run|exec|cmd)\b\s*([\s\S]+)$/i);
    if (m) { const c = m[1].trim(); if (c) { out.push(c); continue; } }
    const r = agentRunIntent(line);
    if (r) out.push(r);
  }
  return out.slice(0, 5);
}
const AGENT_CMD_WORDS = ['python','python3','py','node','npm','pip','pip3','git','dir','ls','cd','echo','ipconfig','ping','curl','whoami','tasklist','systeminfo','ver','where','type','cat','powershell','cmd','java','javac','gcc','ffmpeg','code','notepad','calc','explorer','mkdir','copy','move','findstr','tree','hostname','set','path','wmic','chkdsk','netstat','nslookup','tracert','docker','adb','pyinstaller'];
function agentRunIntent(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 300) return '';
  if (t.startsWith('/')) return '';
  const m = t.match(/^(?:شغل|شغّل|نفذ|نفّذ|جرب|جرّب|اختبر|اعمل|نفذلي|شغلهالي|run|execute|exec)\s+(.+)$/i);
  if (!m) return '';
  const rest = m[1].trim().replace(/^[«"'`]+|[»"'`]+$/g, '');
  if (!rest) return '';
  const first = rest.split(/\s+/)[0].toLowerCase().replace(/^[.\\/]+/, '');
  if (!AGENT_CMD_WORDS.includes(first)) return '';
  return rest;
}
async function botHandle({ channel, userId, userName, msgId, isText, rawText, mediaAtt, send, sendMenu, sendPhoto, sendAudio, sendVoice }) {
  const cmd0 = String(rawText || '').trim();
  if (channel === 'tg' && /^\/(agent|addagent|run|approve|stopagent|report|get|put|about|version|cu|buildexe|tasks|task|stop|stopall|auto)\b/i.test(cmd0)) {
    try {
      const mm = cmd0.match(/^\/(agent|addagent|run|approve|stopagent|report|get|put|about|version|cu|buildexe|tasks|task|stop|stopall|auto)\b\s*([\s\S]*)$/i);
      const v = mm[1].toLowerCase(), arg = (mm[2] || '').trim();
      if (v === 'tasks') {
        const list = autonomy.engine.list(String(userId), 10);
        if (!list.length) return send(userId, 'لا توجد مهام مسجلة في محرك المهام حالياً.');
        return send(userId, '📋 مهام AutonomyEngine:\n' + list.map(t => `• ${t.id.slice(0, 8)} [${t.status} ${t.progress}%] ${t.request.slice(0, 60)}`).join('\n'));
      }
      if (v === 'task') {
        const t = autonomy.engine.get(arg, String(userId)) || autonomy.engine.list(String(userId), 50).find(x => x.id.startsWith(arg));
        if (!t) return send(userId, 'لم يتم العثور على المهمة.');
        return send(userId, `📌 مهمة ${t.id}\nالحالة: ${t.status} (${t.progress}%)\nالخطوات:\n` + t.plan.map(s => `${s.index + 1}. [${s.status}] ${s.tool}: ${s.reason}`).join('\n'));
      }
      if (v === 'stop') {
        const target = autonomy.engine.get(arg, String(userId)) || autonomy.engine.list(String(userId), 50).find(x => x.id.startsWith(arg));
        if (!target) return send(userId, 'لم يتم العثور على المهمة.');
        const c = autonomy.engine.cancel(target.id, String(userId));
        return send(userId, `🛑 تم إيقاف المهمة ${c.id.slice(0, 8)} (${c.status}).`);
      }
      if (v === 'stopall') {
        autonomy.engine.stopAll();
        return send(userId, '🛑 تم إرسال إشارة إيقاف فوري لجميع المهام الجارية.');
      }
      if (v === 'auto') {
        if (!arg) return send(userId, 'اكتب المهمة بعد /auto، مثال: /auto افتح كروم وادخل example.com وهات العنوان');
        await send(userId, '🧠 جاري التخطيط للمهمة عبر AutonomyEngine...');
        const t = await autonomy.engine.submit({ userId: String(userId), chatId: String(userId), request: arg, planner: autonomy.geminiPlanner });
        if (t.status === 'queued') {
          await send(userId, `🚀 تم جدولة المهمة (${t.id.slice(0, 8)}) بـ ${t.plan.length} خطوة، جاري التنفيذ...`);
          autonomy.engine.run(t.id).catch(e => send(userId, '❌ خطأ أثناء التنفيذ: ' + e.message));
        }
        return;
      }
      if (v === 'addagent') {
        const tok = require('crypto').randomBytes(24).toString('hex');
        const a = await agentBridge.register(arg || 'pc', tok, userId);
        return send(userId, 'الوكيل اتسجل: ' + a.machine + ' (id ' + a.id + ')\nالتوكن ده بيظهر مرة واحدة بس، حطه في تشغيل الوكيل:\n' + tok);
      }
      if (v === 'about' || v === 'version') {
        let ag = null;
        try { ag = await agentBridge.online(String(userId)); } catch (e) {}
        return send(userId, 'أديب AI\nالموديل اللي رد آخر مرة: ' + (lastModelUsed || MODEL) + '\nالموديل الأساسي في الإعدادات: ' + MODEL + '\nالوكيل: ' + (ag ? (ag.machine + ' — نسخة ' + (ag.version || 'غير معروفة')) : 'مش متصل'));
      }
      if (v === 'agent') {
        const st = await v2.instinct.getDeviceStatus(String(userId));
        if (st.connected && st.device) {
          const d = st.device;
          return send(userId, `🟢 Instinct متصل: ${d.device_name} (${d.os_version})\nالمسار: ${(d.system_info && d.system_info.workspace) || 'G:\\AdeebWorkspace'}\nآخر Heartbeat: منذ ${st.heartbeatAgeSec} ثانية`);
        }
        return send(userId, '🔴 التوصيل غير متاح دلوقتي: مفيش وكيل Instinct متصل بجهازك.');
      }
      if (v === 'run') {
        if (!arg) return send(userId, 'اكتب الأمر بعد /run');
        const st = await v2.instinct.getDeviceStatus(String(userId));
        if (!st.connected || !st.device) return send(userId, '🔴 التنفيذ مش متاح دلوقتي: جهازك غير متصل عبر Instinct.');
        const { task } = await v2.tasks.createTask({
          chatId: String(userId),
          deviceId: st.device.device_id,
          executionTarget: 'local_agent',
          description: arg,
          commandPayload: JSON.stringify({ type: 'cmd', command: arg }),
        });
        return send(userId, task.status === 'Awaiting Approval'
          ? `⚠️ الأمر #${task.id} محتاج موافقتك قبل التنفيذ:\n${arg}\n\nللموافقة: /approve ${task.id}`
          : `⏳ اتسجلت المهمة #${task.id} وبتتنفذ دلوقتي على ${st.device.device_name} (G:\\AdeebWorkspace)...`);
      }
      if (v === 'approve') {
        const out = await v2.tasks.approveTask(arg, String(userId), true);
        if (out.ok) return send(userId, `✅ تمت الموافقة على المهمة #${out.task.id} وجاري تنفيذها على جهازك.`);
        const ok = await agentBridge.approve(arg);
        return send(userId, ok ? 'اتوافق على الأمر رقم ' + ok.id + ' وبيتنفذ دلوقتي.' : 'مفيش أمر مستني موافقة بالرقم ده.');
      }
      if (v === 'get') {
        if (!arg) return send(userId, 'اكتب اسم الملف بعد /get، مثال: /get notes.txt');
        const st = await v2.instinct.getDeviceStatus(String(userId));
        if (!st.connected || !st.device) return send(userId, '🔴 الوكيل مش متصل بجهازك.');
        const { task } = await v2.tasks.createTask({
          chatId: String(userId),
          deviceId: st.device.device_id,
          executionTarget: 'local_agent',
          description: `قراءة ملف ${arg}`,
          commandPayload: JSON.stringify({ type: 'read_file', path: arg }),
        });
        return send(userId, `📂 طلبت قراءة الملف (${arg}) — مهمة #${task.id} من G:\\AdeebWorkspace.`);
      }
      if (v === 'buildexe') {
        if (!arg) return send(userId, 'اكتب مسار ملف البايثون جوه G:\\AdeebWorkspace، مثال: /buildexe my_app/main.py');
        const st = await v2.instinct.getDeviceStatus(String(userId));
        if (!st.connected || !st.device) return send(userId, '🔴 التنفيذ مش متاح دلوقتي: جهازك غير متصل عبر Instinct.');
        const { task } = await v2.tasks.createTask({
          chatId: String(userId),
          deviceId: st.device.device_id,
          executionTarget: 'local_agent',
          description: `تحويل ${arg} إلى EXE`,
          commandPayload: JSON.stringify({ type: 'build_exe', path: arg }),
        });
        return send(userId, `🔨 بدأ بناء ملف EXE للمشروع (${arg}) — مهمة #${task.id}...\nهيتم التصدير في G:\\AdeebWorkspace\\exports\\`);
      }
      if (v === 'put') {
        await tgSetPending(String(userId), 'putfile');
        return send(userId, 'ابعت الملف دلوقتي وأنا أحطه في مجلد Instinct Workspace على الجهاز.');
      }
      if (v === 'report') {
        const q = await agentBridge.queue(userId, '@report', false);
        if (q.error === 'offline') return send(userId, 'التنفيذ مش متاح دلوقتي: الوكيل مش متصل.');
        return send(userId, 'طلبت تقرير جديد من الجهاز، هيوصل في الشات كام ثانية.');
      }
      if (v === 'cu') {
        if (!arg) return send(userId, 'اكتب المهمة بعد /cu، مثال: /cu افتح جوجل وابحث عن Gemini API');
        const on = await agentBridge.online();
        if (!on) return send(userId, 'التحكم في الجهاز مش متاح دلوقتي: مفيش وكيل متصل بجهازك.');
        const q = await agentBridge.queue(userId, '@cu ' + arg, false);
        if (q.error === 'offline') return send(userId, 'التحكم في الجهاز مش متاح دلوقتي: مفيش وكيل متصل بجهازك.');
        return send(userId, 'ماشي، بشتغل على شاشتك دلوقتي: ' + arg + '\nهبعتلك سكرين شوت والنتيجة أول ما أخلص.');
      }
      if (v === 'stopagent') {
        const n = await agentBridge.stopAll(userId);
        return send(userId, n ? 'اتوقف ' + n + ' أمر.' : 'مفيش أوامر شغالة تتوقف.');
      }
    } catch (e) {
      return send(userId, 'مشكلة في أوامر الوكيل: ' + String(e.message || e).slice(0, 120));
    }
  }
  const cmd1 = String(rawText || '').trim();
  if (channel === 'tg' && cmd1 && !/^\/(agent|addagent|run|approve|stopagent|report|get|put|about|version|cu)\b/i.test(cmd1)) {
    const foldedCmd = AR_FOLD(cmd1);
    const wantsAutoBuild = /(?:اعمل|انشئ|صمم|برمج|طور|اكتب|ابني|عاوز|عايز)(?:لي|ليا|ي)?\s*(?:لي|ليا)?\s*(?:برنامج|تطبيق|اداه|سكريبت|سكربت|مشروع)/i.test(foldedCmd);
    const wantsSearchPC = /(?:اسحب|هات|دور|ابحث|جيب|ارسل|ابعت)\s*(?:لي|ليا|لى)?\s*(?:صوره|ملف|مستند|برنامج|فيديو).*(?:بارتيشن|قرص|فولدر|مجلد|جهاز|كمبيوتر|\bg\b|g:|downloads|desktop)/i.test(foldedCmd);
    if (wantsSearchPC) {
      try {
        const st = await v2.instinct.getDeviceStatus(String(userId));
        if (!st.connected || !st.device) return send(userId, '🔴 جهازك غير متصل عبر Instinct حالياً.');
        const isImg = /(?:صورة|صور|jpg|png)/i.test(cmd1);
        const root = /desktop|سطح المكتب/i.test(cmd1) ? `${require('os').homedir()}\\Desktop` : (/downloads|التنزيلات/i.test(cmd1) ? `${require('os').homedir()}\\Downloads` : 'G:\\');
        const { task } = await v2.tasks.createTask({
          chatId: String(userId),
          deviceId: st.device.device_id,
          executionTarget: 'local_agent',
          description: `بحث وإرسال ملف من ${root}`,
          commandPayload: JSON.stringify({ type: 'search_files', root, extensions: isImg ? ['.jpg', '.jpeg', '.png', '.webp'] : [], sendFirst: true }),
        });
        return send(userId, `🔎 جاري البحث في ${root} عبر Instinct (مهمة #${task.id})، وهبعتلك الملف هنا أول ما يلاقيه...`);
      } catch (e) {
        return send(userId, '⚠️ تعذر البحث على الجهاز: ' + String(e.message || e).slice(0, 120));
      }
    }
    if (wantsAutoBuild) {
      try {
        const st = await v2.instinct.getDeviceStatus(String(userId));
        if (!st.connected || !st.device) {
          return send(userId, '🔴 لإنشاء البرنامج وتصديره كـ EXE على جهازك، يجب أن يكون Instinct متصلاً أولاً.');
        }
        await send(userId, '🧠 أديب يخطط للمشروع ويكتب الكود الآن... لحظات وهبعته للتنفيذ على جهازك عبر Instinct.');
        const genSys = 'أنت مهندس برمجيات بايثون محترف جداً. اكتب كود Python Tkinter + SQLite متكامل وجاهز للإنتاج بواجهة عربية واضحة. قواعد إلزامية: (1) استخدم root.geometry("960x640") فقط بدون +x+y. (2) لا تقسم أي نص string على سطرين أبداً. (3) كل زرار في الواجهة لازم يكون مربوط بدالة حقيقية شغالة 100% (إضافة، تعديل، حذف، بحث، بيع، تقارير) مع self.conn.commit() وتحديث الجداول فوراً. (4) ضع try/except مع messagebox.showerror داخل كل دالة زرار عشان مفيش زرار يقع بصمت. (5) احفظ قاعدة البيانات بجانب sys.executable عند التجميد بـ PyInstaller. أرجع JSON فقط: {"projectName":"english_slug","filePath":"english_slug/main.py","buildExe":true,"code":"FULL_PYTHON_CODE"}';
        let rawJson;
        try {
          rawJson = await callGemini(genSys, [{ role: 'user', content: cmd1 }], null, false, 'gemini-4-hydrogen', { json: true, temperature: 0.2 });
        } catch (_) {
          rawJson = await callGemini(genSys, [{ role: 'user', content: cmd1 }], null, false, 'gemini-3.5-flash-lite', { json: true, temperature: 0.2 });
        }
        const spec = JSON.parse(rawJson);
        if (!spec || !spec.filePath || !spec.code) throw new Error('تنسيق الكود غير مكتمل');
        spec.code = String(spec.code).replace(/\.geometry\(\s*["'](\d+x\d+)\s*[\r\n]+[^"']*["']\s*\)/g, '.geometry("$1")');

        await v2.projects.createProject(String(userId), { name: spec.projectName || 'adeeb_app', description: cmd1.slice(0, 140), plan: ['كتابة الكود', 'تصدير EXE'] });
        await v2.memory.save(String(userId), { type: 'project', projectName: spec.projectName || 'adeeb_app', keyLabel: 'auto_build', content: `تم بناء مشروع ${spec.projectName} (${spec.filePath}) بناءً على طلب: ${cmd1.slice(0, 120)}` });
        const tBuild = await v2.tasks.createTask({
          chatId: String(userId),
          deviceId: st.device.device_id,
          executionTarget: 'local_agent',
          description: `بناء وتصدير EXE للمشروع ${spec.projectName || 'adeeb_app'}`,
          commandPayload: JSON.stringify({ type: 'build_exe', path: spec.filePath, name: spec.projectName || 'adeeb_app', code: spec.code }),
        });
        return send(userId, `🚀 تم إرسال المشروع (${spec.projectName}) إلى ${st.device.device_name} (مهمة #${tBuild.task.id}):\nجاري كتابة الكود وتصدير EXE في G:\\AdeebWorkspace\\exports\\ — ستصلك النتيجة تلقائياً فور الانتهاء.`);
      } catch (e) {
        return send(userId, '⚠️ تعذر توليد المشروع تلقائياً: ' + String(e.message || e).slice(0, 140));
      }
    }
    const stV2Check = await v2.instinct.getDeviceStatus(String(userId)).catch(() => null);
    if (!stV2Check || !stV2Check.connected) {
      const cuAsk = cuIntent(cmd1);
      if (cuAsk) {
        try {
          const on = await agentBridge.online();
          if (!on) return send(userId, 'التحكم في الجهاز مش متاح دلوقتي: مفيش وكيل متصل بجهازك.');
          const q = await agentBridge.queue(userId, '@cu ' + cuAsk, false);
          if (q.error === 'offline') return send(userId, 'التحكم في الجهاز مش متاح دلوقتي: مفيش وكيل متصل بجهازك.');
          return send(userId, 'ماشي، بشتغل على شاشتك دلوقتي: ' + cuAsk + '\nهبعتلك سكرين شوت والنتيجة أول ما أخلص.');
        } catch (e) {
          return send(userId, 'مشكلة في تشغيل التحكم بالجهاز: ' + String((e && e.message) || e).slice(0, 120));
        }
      }
      const scriptAsk = agentScriptIntent(cmd1);
      if (scriptAsk) {
        return send(userId, 'التنفيذ مش متاح دلوقتي: مفيش وكيل متصل بجهازك.');
      }
      const runList = agentRunCommands(cmd1);
      const runCmd = runList[0] || '';
      if (runCmd) {
        return send(userId, 'التنفيذ مش متاح دلوقتي: مفيش وكيل متصل بجهازك.');
      }
    }
  }
  const cmd = String(rawText || '').trim();
  if (channel === 'tg' && cmd.startsWith('/')) {
    try {
      const m = cmd.match(/^\/(newproject|project|write|file|ls|rm|step|done)\b\s*([\s\S]*)$/i);
      if (m) {
        const verb = m[1].toLowerCase(), rest = (m[2] || '').trim();
        if (verb === 'newproject') {
          if (!rest) return send(userId, 'اكتب اسم المشروع: /newproject اسم');
          const p = await projects.create(userId, rest);
          return send(userId, 'المشروع «' + p.name + '» جاهز. اكتب الملفات بـ /write مسار/الملف ثم الكود.');
        }
        let p = await projects.active(userId);
        if (verb === 'project' && rest) p = (await projects.byName(userId, rest)) || p;
        if (!p) return send(userId, 'مفيش مشروع شغال. ابدأ بـ /newproject اسم');
        if (verb === 'project' || verb === 'ls') {
          const st = await projects.steps(p.id);
          return send(userId, 'المشروع: ' + p.name + '\n\n' + await projects.tree(p.id) + (st.length ? '\n\nالخطوات:\n' + st.map(x => x.id + '. ' + (x.status === 'done' ? '✓ ' : '• ') + x.title).join('\n') : ''));
        }
        if (verb === 'write') {
          const sp = rest.indexOf(' ');
          if (sp < 1) return send(userId, 'الصيغة: /write مسار/الملف ثم الكود في نفس الرسالة');
          const path = rest.slice(0, sp), body = rest.slice(sp + 1);
          const saved = await projects.write(p.id, path, body);
          return send(userId, 'اتحفظ: ' + saved + ' (' + body.length + ' حرف) في مشروع ' + p.name);
        }
        if (verb === 'file') {
          const f = await projects.read(p.id, rest);
          if (!f) return send(userId, 'مفيش ملف بالمسار ده: ' + rest);
          return send(userId, f.content);
        }
        if (verb === 'rm') {
          const ok = await projects.remove(p.id, rest);
          return send(userId, ok ? 'اتمسح: ' + rest : 'مفيش ملف بالمسار ده.');
        }
        if (verb === 'step') {
          const st = await projects.addStep(p.id, rest);
          return send(userId, 'خطوة جديدة رقم ' + st.id + ': ' + st.title);
        }
        if (verb === 'done') {
          const st = await projects.doneStep(p.id, rest);
          return send(userId, st ? 'خلصت: ' + st.title : 'مفيش خطوة بالرقم ده.');
        }
      }
    } catch (e) {
      console.error('project cmd fail', e.message);
      return send(userId, 'حصلت مشكلة في أمر المشروع: ' + String(e.message || e).slice(0, 120));
    }
  }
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
  if (channel === 'tg' && text && !mediaAtt) {
    const took = await handleApproval(uid, text).catch(e => { console.log('approval fail', String(e.message || e).slice(0, 60)); return false; });
    if (took) return;
    const planGoal = parsePlanCommand(text) || (looksMultiStep(text) ? text : '');
    if (planGoal && !u.pending) {
      try {
        const pid = await planCreate(uid, planGoal);
        await pool.query(`INSERT INTO ${cfg.messages}(${cfg.idCol},role,content) VALUES($1,$2,$3)`, [uid, 'assistant', '🗺️ خطة المهمة ' + pid]);
        planRun(pid).catch(e => console.error('plan run fail', pid, e.message));
        return;
      } catch (e) { console.error('plan create fail', String(e.message || e).slice(0, 80)); }
    }
  }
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
    try { rep = await deepResearchV2(text, { note: async (m) => { try { await tgSend(uid, m); } catch (e) {} } }); }
    catch (e) { console.error('research', e.status || '', e.message); rep = 'معلش، البحث العميق وقع: ' + String(e.message).slice(0, 120); }
    await pool.query(`INSERT INTO ${cfg.messages}(${cfg.idCol},role,content) VALUES($1,$2,$3)`, [uid, 'assistant', rep]);
    await send(uid, rep);
    if (false) {
      const t0 = Date.now();
      const deliver = (buf, mime) => (sendVoice ? sendVoice(uid, buf, mime, rep.slice(0, 900)) : sendAudio(uid, buf, rep.slice(0, 900)));
      voiceChain(rep).then(r => { console.log(channel, 'tts ok', r.engine, uid, r.buf.length, (Date.now() - t0) + 'ms'); return deliver(r.buf, r.mime); })
        .catch(e => console.error(channel, 'tts none', e.status || '', e.message));
    }
    return;
  }
  if (u.pending === 'image' && text && !mediaAtt) {
    await pool.query(`UPDATE ${cfg.users} SET pending=NULL WHERE ${cfg.idCol}=$1`, [uid]);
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
  let memBlock = '';
  if (channel === 'tg') {
    const memNow = await tgGetMemory(uid);
    memBlock = memNow ? withMemory('', memNow) : '';
    if (!memNow) {
      try {
        const early = (await pool.query(`SELECT content FROM ${cfg.messages} WHERE ${cfg.idCol}=$1 AND role='user' ORDER BY id ASC LIMIT 12`, [uid])).rows.map(r => String(r.content || '')).filter(t => /(اسمي|اسمى|انا|أنا|بشتغل|شغلي|ساكن|بدرس|مشروعي)/.test(t));
        if (early.length) memBlock = '\n\nحاجات قالها المستخدم عن نفسه في أول الكلام (استخدمها من غير ما تسأله تاني):\n- ' + early.slice(0, 6).join('\n- ');
      } catch (e) { console.log('mem fallback fail', String(e.message || e).slice(0, 60)); }
    }
    memBlock += '\n\nقاعدة: لو عندك في الذاكرة اسمه أو شغله أو أي حقيقة عنه، استخدمها في الرد من غير ما تسأله عنها تاني.';
  }
  if (channel === 'tg' && text && !mediaAtt && !u.pending && TASK_JOB_RE.test(text) && TASK_DELIVER_RE.test(text) && text.length < 220) {
    try {
      const jid = await planCreate(uid, text);
      await pool.query(`INSERT INTO ${cfg.messages}(${cfg.idCol},role,content) VALUES($1,$2,$3)`, [uid, 'assistant', '🗺️ خطة المهمة ' + jid]);
      planRun(jid, { resume: true }).catch(e => console.error('plan run fail', jid, e.message));
      return;
    } catch (e) { console.log('task job fail', String(e.message || e).slice(0, 80)); }
  }
  let agentOnlineNow = null;
  try {
    const stV2 = await v2.instinct.getDeviceStatus(String(uid));
    if (stV2 && stV2.connected && stV2.device) agentOnlineNow = stV2.device;
    else agentOnlineNow = await agentBridge.online(String(uid));
  } catch (e) { agentOnlineNow = null; }
  if (channel === 'tg' && text && !mediaAtt && !u.pending && !forceSearch && text.length >= 4 && !/^(?:عامل|اخبارك|اهلا|سلام|مرحبا|شكرا|تمام)/i.test(text)) {
    try {
      const histShort = hist.slice(-4).map(h => `${h.role}: ${String(h.content || '').slice(0, 120)}`).join('\n');
      const execPlan = await planExecutiveAction({
        text,
        historyText: histShort,
        deviceConnected: Boolean(agentOnlineNow),
        callModel: async (p) => {
          let lastErr = null;
          for (const m of ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash-lite']) {
            try {
              return await callGemini('أنت مخطط تنفيذي يرجع JSON فقط.', [{ role: 'user', content: p }], null, false, m, { json: true, temperature: 0.2 });
            } catch (err) { lastErr = err; }
          }
          throw lastErr || new Error('PLANNER_UNAVAILABLE');
        },
      });
      if (execPlan && execPlan.mode === 'execute' && Array.isArray(execPlan.steps) && execPlan.steps.length) {
        if (!agentOnlineNow || !agentOnlineNow.device_id) {
          return send(uid, `🔴 الخطة جاهزة (${execPlan.summary || text.slice(0, 80)})، لكن وكيل Instinct غير متصل بجهازك حالياً.`);
        }
        const stepsToRun = execPlan.steps.slice(0, 5);
        const createdIds = [];
        for (const step of stepsToRun) {
          const created = await v2.tasks.createTask({
            chatId: String(uid),
            deviceId: agentOnlineNow.device_id,
            executionTarget: 'local_agent',
            description: step.description || execPlan.summary || text.slice(0, 100),
            commandPayload: JSON.stringify(step.action),
            forceApproval: Boolean(execPlan.needsApproval),
          });
          createdIds.push(created.task);
        }
        const firstTask = createdIds[0];
        if (firstTask && firstTask.status === 'Awaiting Approval') {
          await tgApi('sendMessage', {
            chat_id: uid,
            text: `⚠️ المهمة #${firstTask.id} تحتاج موافقتك قبل التنفيذ:\n${firstTask.description}\nالسبب: ${execPlan.approvalReason || firstTask.approval_reason || 'عملية حساسة'}`,
            reply_markup: { inline_keyboard: [[{ text: '✅ موافق على التنفيذ', callback_data: `v2ok:${firstTask.id}` }, { text: '❌ إلغاء', callback_data: `v2no:${firstTask.id}` }]] },
          });
          return;
        }
        const lines = createdIds.map(t => `• المهمة #${t.id}: ${t.description}`).join('\n');
        return send(uid, `🧠 تم التخطيط عبر Gemini 4 Hydrogen وإرسال ${createdIds.length} خطوة للتنفيذ على ${agentOnlineNow.device_name}:\n${lines}\nستصلك النتائج الفعلية فور الانتهاء.`);
      }
    } catch (e) { console.log('execPlan skip', String(e.message || e).slice(0, 90)); }
  }
  const AGENT_ONLINE_RULE = agentOnlineNow ? ` [قاعدة ملزمة: وكيل Instinct متصل فعلاً الآن بجهاز المستخدم (${agentOnlineNow.device_name || agentOnlineNow.machine || 'Windows PC'} — ${(agentOnlineNow.system_info && agentOnlineNow.system_info.os_version) || 'Windows'}) داخل مجلد العمل الآمن ${(agentOnlineNow.system_info && agentOnlineNow.system_info.workspace) || 'G:\\AdeebWorkspace'}. ممنوع تماماً تقول إنك مش متوصل بجهازه! تقدر تفتح برامج، تتعامل مع النوافذ والمتصفح، تبحث في بارتيشن G، وتبني برامج EXE داخل G:\\AdeebWorkspace. لكن ممنوع تدّعي إنك نفذت حاجة قبل ما ترجع النتيجة الفعلية من الوكيل.]` : '';
  const sysPrompt = AGENTS[u.agent].sys + ' ' + CHAT_STYLE + ' ' + cfg.hint + ' ' + IMG_HINT + (pendingHint ? ' ' + pendingHint : '') + (BOT_STYLE_OFF ? '' : ' ' + BOT_STYLE) + searchCtx + memBlock + ' قاعدة: يفضّل إنه يستخدم مصادر قرأها فعلاً، لكن ما يكتبش أي كلام عن إنه شال لينك أو إن اللينك غير مؤكد.' + AGENT_ONLINE_RULE;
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
    return send(uid, e.status === 429 ? 'جوجل وصل حده المسموح دلوقتي، ومش هرد بموديل أضعف. جرب بعد شوية.' : 'جوجل مشغول دلوقتي ومش هرد بموديل أضعف عشان ما أقولش حاجة مش حقيقية. جرب تاني بعد لحظة.');
  }
  if (modelNote) reply = modelNote + reply;
  if (channel === 'tg' && reply) reply = reply + '\n\nالموديل: ' + (lastModelUsed || MODEL);
  if (reply && degenScore(reply) >= 6) {
    console.log('degen detected', uid, degenScore(reply), reply.length);
    try {
      const retry = await callChat(sysPrompt, hist, mediaAtt || null, useSearchNow, channel);
      if (retry && degenScore(retry) < degenScore(reply)) reply = retry;
      else reply = cutDegen(reply) + '\n\n(اختصرت الرد ده لأن فيه تكرار.)';
    } catch (e) { reply = cutDegen(reply) + '\n\n(اختصرت الرد ده لأن فيه تكرار.)'; }
    console.log('degen handled', uid, degenScore(reply), reply.length);
  }
  if (reply && reply.length > 1200) {
    try {
      const rv = await reviewRun('answer', reply, []);
      reply = reviewBodyWithSection(reply, rv);
      console.log('review answer', rv.status, rv.confidence, reply.length);
    } catch (e) { console.error('review answer fail', e.message); }
  }
  const replyForHistory = String(reply || '').replace(/\n\nالموديل: [^\n]*$/, '').replace(/\nالوكيل: [^\n]*$/, '');
  await pool.query(`INSERT INTO ${cfg.messages}(${cfg.idCol},role,content) VALUES($1,$2,$3)`, [uid, 'assistant', replyForHistory]);
  if (channel === 'tg') {
    pool.query(`SELECT count(*)::int c FROM ${cfg.messages} WHERE ${cfg.idCol}=$1`, [uid])
      .then(r => { if (r.rows[0] && r.rows[0].c >= 2) return tgUpdateMemory(uid); })
      .catch(e => console.log('tg mem count fail', String(e.message || e).slice(0, 60)));
  }
  const wantVoice = false;
  const cf = channel === 'tg' ? codeFileFor(reply) : null;
  if (cf) {
    try {
      if (cf.prose) await send(uid, cf.prose);
      await tgSendDocument(uid, cf.buf, cf.name, cf.note.slice(0, 1000));
      console.log('code file sent', uid, cf.name, cf.buf.length, 'bytes');
      await send(uid, 'الكود كامل في الملف اللي فوق 👆');
    } catch (e) {
      console.error('code file send fail', e.message);
      await send(uid, reply);
    }
  } else {
    await send(uid, reply);
  }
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
const { getMainMenuMarkup } = require('./src/telegram-menu');
const MENU_BTN = { inline_keyboard: [[{ text: '☰ القائمة', callback_data: 'act:menu' }]] };
const MENU_KB = getMainMenuMarkup();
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
const FAKE_SUCCESS = /(تم إنشاء|تم انشاء|تم بناء|تم تجميع|تم تشغيل|تم تنفيذ|بنجاح|جاهز للاستخدام|تم حفظ الملف)/;
const REAL_RESULT = /^(الأمر:|🖥️|📎|⚠️|مفيش تنفيذ حقيقي)/;
async function tgSend(chatId, text, extra) {
  try {
    const t = String(text || '');
    if (t && !REAL_RESULT.test(t) && FAKE_SUCCESS.test(t)) {
      const on = await agentBridge.online(String(chatId));
      if (on) {
        console.log('blocked unverified success claim', String(chatId));
        text = 'مفيش تنفيذ حقيقي حصل على جهازك في الطلب ده، فمش هأكد أي نتيجة.\nلو عايزني أنفذ، ابعت الطلب وأنا أبعته لوكيل جهازك وأجيبلك المخرَج الحقيقي بالأمر ورمز الخروج.';
      }
    }
  } catch (e) { console.error('tgSend guard', e.message); }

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
  '📎 ارفع APK': 'apk',
  '📎 ارفع apk': 'apk',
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
  ['apk', ['ارفع apk', 'رفع apk', 'apk', 'ارفع الملف', 'حلل apk', 'عدل apk']],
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
const PENDING_ACTIONS = new Set(['image', 'edit', 'analyze', 'search', 'translate', 'research', 'video', 'audio', 'files', 'apk', 'apk_edit']);
async function tgActionInner(cid, action) {
  if (!PENDING_ACTIONS.has(action)) {
    try { await pool.query('UPDATE tg_users SET pending=NULL WHERE chat_id=$1', [cid]); } catch (e) { console.error('pending clear', e.message); }
  }
  if (action === 'chat') return tgSend(cid, 'اكتب أي حاجة وأنا أرد. للصوت: اضغط «🔊 رد صوتي» أو اكتب «بصوت ...».');
  if (action === 'research') { await tgSetPending(cid, 'research'); return tgSend(cid, '🧠 اكتب موضوع البحث، وأنا أدور في مصادر مفتوحة وأجيبلك ملخص بالمصادر. (ممكن ياخد من 20 لـ 60 ثانية)'); }
  if (action === 'video') { await tgSetPending(cid, 'video'); return tgSend(cid, '🎬 اكتب وصف الفيديو اللي عايزه، وبعدها تختار المقاس والمدة.'); }
  if (action === 'audio') { await tgSetPending(cid, 'audio'); return tgSend(cid, '🎧 ابعت رسالة صوتية أو ملف صوت، وأنا أطلّعلك نصه.'); }
  if (action === 'files') { await tgSetPending(cid, 'analyze'); return tgSend(cid, '📄 ابعت ملف PDF أو صورة، وأنا أقراه وأحلله.'); }
  if (action === 'apk') {
    await tgSetPending(cid, 'apk');
    return tgSend(cid, '📎 ابعت ملف الـ APK نفسه كـ Document (مش صورة ولا مضغوط).\nهفككه وأحلله بالتفصيل: الباكدج، الإصدار، الصلاحيات، الأنشطة والخدمات، الشهادة، الملفات، السترنجات، وأي حماية.\nوبعدها تقولي عايز تعدل إيه وأنا أبنيه وأوقّعه وأبعتهولك.\nحد تليجرام للبوت: 20 ميجا.');
  }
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
    const tgFacts = await tgGetMemory(cid).catch(() => '');
    return tgSend(cid, '📌 اللي محفوظ عنك في البوت:\nالاسم: ' + (row.name || 'مش معروف') + '\nالمساعد: ' + (AGENTS[row.agent] ? AGENTS[row.agent].name : 'العام') + '\nالموديل: ' + (row.model ? modelLabel(row.model) : 'Gemini ' + MODEL) + '\nالرد الصوتي: ' + (row.voice_off ? 'مقفول' : 'مفتوح (مع كل رد)') + '\nرسايل المحادثة الحالية: ' + cnt + (row.last_image_id ? '\nفيه صورة محفوظة تقدر تعدلها' : '') + (last ? '\nآخر طلباتك:\n' + last : '') + (tgFacts ? '\n\n📌 حقائق محفوظة عنك:\n' + tgFacts : ''));
  }
  if (action === 'voice') {
    const row = (await pool.query('INSERT INTO tg_users(chat_id) VALUES($1) ON CONFLICT (chat_id) DO UPDATE SET last_seen=now() RETURNING voice_off', [cid])).rows[0];
    const on = Boolean(row && row.voice_off);
    await pool.query('UPDATE tg_users SET voice_off=$2 WHERE chat_id=$1', [cid, !on]);
    return tgSend(cid, on ? 'تمام، رجعت أبعت صوت مع كل رد. اضغط الزرار تاني عشان أوقفه.' : 'قفلت الصوت، هرد نص بس. اضغط الزرار تاني عشان أرجع أبعت صوت.');
  }
  if (action === 'new') { await pool.query('DELETE FROM tg_messages WHERE chat_id=$1', [cid]); return tgSend(cid, 'بدأنا محادثة جديدة. اكتب طلبك.'); }
  if (action === 'help') {
    return tgSend(cid, 'أنا بوت ' + BRAND + '. تحت: 🎨 ارسم صورة، 🖼 حلّل صورة، 🤖 الموديلات، ➕ المزيد.\nوجوه «➕ المزيد»: ✏️ عدّل صورة، 🔎 ابحث، 🌐 ترجم، 🧠 جيمناي برو، 🎬 Flow، 🧑‍💻 المساعدين، 📌 اللي فاكره، 🔊 رد صوتي، 🆕 محادثة جديدة، ❓ مساعدة.\nوكمان: رسالة صوتية بترد عليها، وملف PDF بيتلخص، وصورة + وصف لتعديلها.\nو«📎 ارفع APK»: تبعت ملف APK، البوت يحلله بالتفصيل ويعدّله ويوقّعه ويبعتهولك جاهز للتركيب.');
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
// ===================== APK toolkit: analysis (pure Node) =====================
const zlib = require('zlib');
const fsx = require('fs');
const osx = require('os');
const pathx = require('path');
const cpx = require('child_process');

const APK_MAX_STRINGS = Number(process.env.APK_MAX_STRINGS || 60000);

function apkZipList(buf) {
  let eocd = -1;
  const floor = Math.max(0, buf.length - 66000);
  for (let i = buf.length - 22; i >= floor; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  const cdOff = buf.readUInt32LE(eocd + 16);
  if (cdOff >= buf.length) return null;
  const out = [];
  let p = cdOff;
  for (let i = 0; i < count && p + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const uncompSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const cmtLen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    out.push({ name, method, compSize, uncompSize, lho });
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return out;
}

function apkZipRead(buf, e) {
  const p = e.lho;
  if (p + 30 > buf.length || buf.readUInt32LE(p) !== 0x04034b50) return null;
  const nameLen = buf.readUInt16LE(p + 26);
  const extraLen = buf.readUInt16LE(p + 28);
  const start = p + 30 + nameLen + extraLen;
  const data = buf.subarray(start, start + e.compSize);
  if (e.method === 0) return Buffer.from(data);
  if (e.method === 8) { try { return zlib.inflateRawSync(data); } catch (err) { return null; } }
  return null;
}

function axmlPool(buf, start) {
  const headerSize = buf.readUInt16LE(start + 2);
  const count = buf.readUInt32LE(start + 8);
  const flags = buf.readUInt32LE(start + 16);
  const stringsStart = buf.readUInt32LE(start + 20);
  const utf8 = (flags & 0x100) !== 0;
  const base = start + stringsStart;
  const out = [];
  for (let i = 0; i < count; i++) {
    const off = buf.readUInt32LE(start + headerSize + i * 4);
    let p = base + off;
    try {
      if (utf8) {
        let n = buf[p++]; if (n & 0x80) n = ((n & 0x7f) << 8) | buf[p++];
        let m = buf[p++]; if (m & 0x80) m = ((m & 0x7f) << 8) | buf[p++];
        out.push(buf.toString('utf8', p, p + m));
      } else {
        let n = buf.readUInt16LE(p); p += 2;
        if (n & 0x8000) { n = ((n & 0x7fff) << 16) | buf.readUInt16LE(p); p += 2; }
        out.push(buf.toString('utf16le', p, p + n * 2));
      }
    } catch (e) { out.push(''); }
  }
  return out;
}

const ANDROID_ATTR = {
  0x01010000: 'theme', 0x01010001: 'label', 0x01010002: 'icon', 0x01010003: 'name',
  0x01010005: 'allowClearUserData', 0x01010006: 'permission', 0x01010007: 'writePermission',
  0x0101000e: 'enabled', 0x0101000f: 'debuggable', 0x01010010: 'exported', 0x01010011: 'process',
  0x01010018: 'authorities', 0x0101001b: 'grantUriPermissions', 0x0101001d: 'launchMode',
  0x01010020: 'description', 0x01010021: 'priority', 0x01010024: 'value', 0x01010025: 'resource',
  0x01010026: 'readPermission', 0x01010027: 'protectionLevel', 0x01010202: 'targetActivity',
  0x0101020c: 'minSdkVersion', 0x0101021b: 'versionCode', 0x0101021c: 'versionName',
  0x01010270: 'targetSdkVersion', 0x01010271: 'maxSdkVersion', 0x01010280: 'allowBackup',
  0x010102d3: 'hardwareAccelerated', 0x010104ea: 'extractNativeLibs', 0x010104ec: 'usesCleartextTraffic',
  0x01010527: 'networkSecurityConfig', 0x0101052c: 'roundIcon', 0x01010599: 'foregroundServiceType',
  0x01010603: 'requestLegacyExternalStorage',
};

function axmlParse(buf) {
  const strings = []; let resMap = null;
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  let p = 8;
  const nameOf = (idx) => {
    const s = strings[idx];
    if (s) return s;
    if (resMap && resMap[idx]) return ANDROID_ATTR[resMap[idx]] || ('attr_0x' + resMap[idx].toString(16));
    return '';
  };
  const valueOf = (raw, dt, data) => {
    if (raw !== 0xffffffff && raw < strings.length) return strings[raw];
    if (dt === 0x03) return strings[data] || '';
    if (dt === 0x12) return data ? 'true' : 'false';
    if (dt === 0x10) return String(data | 0);
    if (dt === 0x11) return '0x' + (data >>> 0).toString(16);
    if (dt === 0x01) return '@ref/0x' + (data >>> 0).toString(16);
    if (dt >= 0x1c && dt <= 0x1f) return '#' + (data >>> 0).toString(16);
    return String(data);
  };
  while (p + 8 <= buf.length) {
    const type = buf.readUInt16LE(p);
    const headerSize = buf.readUInt16LE(p + 2);
    const size = buf.readUInt32LE(p + 4);
    if (size < 8) break;
    if (type === 0x0001) {
      const pool = axmlPool(buf, p);
      for (let i = 0; i < pool.length; i++) strings[i] = pool[i];
    } else if (type === 0x0180) {
      const n = Math.floor((size - headerSize) / 4);
      resMap = [];
      for (let i = 0; i < n; i++) resMap[i] = buf.readUInt32LE(p + headerSize + i * 4);
    } else if (type === 0x0102) {
      const nameIdx = buf.readUInt32LE(p + 20);
      const attrStart = buf.readUInt16LE(p + 24);
      const attrSize = buf.readUInt16LE(p + 26) || 20;
      const attrCount = buf.readUInt16LE(p + 28);
      const el = { name: nameOf(nameIdx), attrs: {}, children: [] };
      for (let i = 0; i < attrCount; i++) {
        const a = p + 16 + attrStart + i * attrSize;
        if (a + 20 > buf.length) break;
        const nsIdx = buf.readUInt32LE(a);
        const nmIdx = buf.readUInt32LE(a + 4);
        const raw = buf.readUInt32LE(a + 8);
        const dt = buf[a + 15];
        const data = buf.readUInt32LE(a + 16);
        const key = nameOf(nmIdx);
        if (!key) continue;
        el.attrs[key] = valueOf(raw, dt, data);
        if (nsIdx < strings.length && /android/.test(strings[nsIdx] || '')) el.attrs['android:' + key] = el.attrs[key];
      }
      stack[stack.length - 1].children.push(el);
      stack.push(el);
    } else if (type === 0x0103) {
      if (stack.length > 1) stack.pop();
    }
    p += size;
  }
  return root;
}

function arscParse(buf) {
  if (buf.length < 12 || buf.readUInt16LE(0) !== 0x0002) return null;
  const total = buf.readUInt32LE(4);
  const tbl = { strings: [], types: new Map(), keys: new Map() };
  const readTypeChunk = (p, hs, sz, pkgId) => {
    const id = buf[p + 8];
    const flags = buf[p + 9];
    const entryCount = buf.readUInt32LE(p + 12);
    const entriesStart = buf.readUInt32LE(p + 16);
    const m = tbl.types.get(pkgId + ':' + id) || new Map();
    const sparse = (flags & 0x01) !== 0;
    for (let i = 0; i < entryCount; i++) {
      let entryIdx = i, off;
      if (sparse) {
        entryIdx = buf.readUInt16LE(p + hs + i * 4);
        off = buf.readUInt16LE(p + hs + i * 4 + 2) * 4;
      } else {
        off = buf.readUInt32LE(p + hs + i * 4);
      }
      if (off === 0xffffffff) continue;
      const ep = p + entriesStart + off;
      if (ep + 8 > buf.length) continue;
      const esize = buf.readUInt16LE(ep);
      const eflags = buf.readUInt16LE(ep + 2);
      const keyIdx = buf.readUInt32LE(ep + 4);
      if (eflags & 0x0001) { m.set(entryIdx, { keyIdx, complex: true }); continue; }
      if (ep + esize + 8 > buf.length) continue;
      const dt = buf[ep + esize + 3];
      const data = buf.readUInt32LE(ep + esize + 4);
      m.set(entryIdx, { keyIdx, dt, data });
    }
    tbl.types.set(pkgId + ':' + id, m);
  };
  let p = buf.readUInt16LE(2);
  while (p + 8 <= buf.length && p < total) {
    const t = buf.readUInt16LE(p);
    const hs = buf.readUInt16LE(p + 2);
    const sz = buf.readUInt32LE(p + 4);
    if (sz < 8) break;
    if (t === 0x0001) { if (!tbl.strings.length) tbl.strings = axmlPool(buf, p); }
    else if (t === 0x0200) {
      const pkgId = buf.readUInt32LE(p + 8);
      const typeStrOff = buf.readUInt32LE(p + 268);
      const keyStrOff = buf.readUInt32LE(p + 276);
      try {
        tbl.keys.set(pkgId, { types: axmlPool(buf, p + typeStrOff), keys: axmlPool(buf, p + keyStrOff) });
      } catch (e) { tbl.keys.set(pkgId, { types: [], keys: [] }); }
      let q = p + hs;
      const end = p + sz;
      while (q + 8 <= buf.length && q < end) {
        const it = buf.readUInt16LE(q);
        const ihs = buf.readUInt16LE(q + 2);
        const isz = buf.readUInt32LE(q + 4);
        if (isz < 8) break;
        if (it === 0x0201) { try { readTypeChunk(q, ihs, isz, pkgId); } catch (e) { console.error('arsc type', e.message); } }
        q += isz;
      }
    }
    p += sz;
  }
  return tbl;
}

function arscGet(tbl, refHex) {
  if (!tbl || !refHex) return null;
  const m = /0x([0-9a-f]+)/i.exec(String(refHex));
  if (!m) return null;
  const resid = parseInt(m[1], 16) >>> 0;
  const pkg = (resid >>> 24) & 0xff, type = (resid >>> 16) & 0xff, entry = resid & 0xffff;
  const map = tbl.types.get(pkg + ':' + type);
  if (!map) return null;
  const e = map.get(entry);
  if (!e) return null;
  const k = tbl.keys.get(pkg);
  const name = k && e.keyIdx < k.keys.length ? k.keys[e.keyIdx] : '';
  let value = null;
  if (!e.complex && e.dt === 0x03) value = tbl.strings[e.data] || null;
  else if (!e.complex && e.dt === 0x12) value = e.data ? 'true' : 'false';
  else if (!e.complex && e.dt === 0x10) value = String(e.data | 0);
  else if (!e.complex && e.dt === 0x01) value = '@ref/0x' + (e.data >>> 0).toString(16);
  return { name, value, typeId: type, entryId: entry };
}

function dexParse(buf, budget) {
  if (buf.length < 0x70 || buf.toString('latin1', 0, 4) !== 'dex\n') return null;
  const strN = buf.readUInt32LE(0x38), strOff = buf.readUInt32LE(0x3c);
  const typeN = buf.readUInt32LE(0x40), typeOff = buf.readUInt32LE(0x44);
  const methN = buf.readUInt32LE(0x58);
  const classN = buf.readUInt32LE(0x60), classOff = buf.readUInt32LE(0x64);
  const strAt = (i) => {
    if (i >= strN) return '';
    const o = buf.readUInt32LE(strOff + i * 4);
    let p = o, shift = 0;
    while (p < buf.length) { const b = buf[p++]; if (!(b & 0x80)) break; shift += 7; if (shift > 28) break; }
    let end = p;
    while (end < buf.length && buf[end] !== 0) end++;
    return buf.toString('utf8', p, end);
  };
  const want = Math.min(strN, budget);
  const strings = [];
  for (let i = 0; i < want; i++) { try { strings.push(strAt(i)); } catch (e) { } }
  const classes = [];
  const cn = Math.min(classN, 30000);
  for (let i = 0; i < cn; i++) {
    const ci = buf.readUInt32LE(classOff + i * 32);
    if (ci >= typeN) continue;
    const si = buf.readUInt32LE(typeOff + ci * 4);
    const d = strAt(si);
    if (d) classes.push(d);
  }
  return { strings, classes, methods: methN, stringCount: strN };
}

const APK_PACKERS = [
  ['libjiagu', '360 Jiagu'], ['libjgdtc', '360 Jiagu'], ['libmobisec', 'Alibaba Mobisec'],
  ['libnesec', 'NetEase Yidun'], ['libDexHelper', 'Bangcle'], ['libSecShell', 'Bangcle'],
  ['libchaosvmp', 'ChaosVMP'], ['libnqshield', 'NQ Shield'], ['libappdome', 'Appdome'],
  ['libpairip', 'Play PairIP'], ['libshell', 'Bangcle shell'], ['libexec.so', 'Tencent Legu'],
  ['libtosprotection', 'Tencent'], ['libkwscmm', 'Kiwi'], ['libbaiduprotect', 'Baidu'],
];
const APK_HINTS = [
  [/^(com|io|org)\.google\.android\.play\.core/i, 'Google Play Core (in-app updates)'],
  [/firebase/i, 'Firebase'],
  [/crashlytics/i, 'Crashlytics'],
  [/admob|applovin|unityads|ironsource|facebook\.ads/i, 'ads SDK'],
  [/billingclient/i, 'Google Play Billing'],
  [/okhttp|retrofit/i, 'OkHttp/Retrofit networking'],
  [/flutter/i, 'Flutter'],
  [/reactnative|hermes/i, 'React Native'],
  [/unity3d|unityplayer/i, 'Unity'],
  [/com\.facebook\.react/i, 'React Native'],
  [/libapp\.so/i, 'Flutter engine'],
];
const APK_RISK = [
  [/frida/i, 'Frida hooks mentioned'],
  [/xposed/i, 'Xposed'],
  [/magisk/i, 'Magisk'],
  [/supersu|\/system\/bin\/su|busybox/i, 'root detection'],
  [/isDebuggerConnected|ptrace/i, 'anti-debug'],
  [/getSignature|signature.*hash|PackageManager.*signatures/i, 'signature check'],
  [/safetynet|integrity/i, 'Play Integrity / SafetyNet'],
  [/tamper|rootbeer|detectRoot|isRooted/i, 'root/tamper detection'],
  [/proguard|R8/i, 'obfuscation marker'],
];


function apkAnalyze(buf, fileName) {
  const a = {
    fileName: fileName || 'app.apk',
    size: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    md5: crypto.createHash('md5').update(buf).digest('hex'),
    entries: 0, manifest: null, res: {}, dex: [], libs: [], assets: [], resDirs: [],
    signers: [], schemeV2: false, classCount: 0, methodCount: 0,
    stringsTotal: 0, urls: [], pkgs: [], interesting: [], flags: [], packers: [], hints: [],
  };
  const entries = apkZipList(buf);
  if (!entries) { a.error = 'not-a-zip'; return a; }
  a.entries = entries.length;
  const byName = new Map();
  for (const e of entries) byName.set(e.name, e);

  let tbl = null;
  const arsc = byName.get('resources.arsc');
  if (arsc) { const ab = apkZipRead(buf, arsc); if (ab) { try { tbl = arscParse(ab); } catch (e) { tbl = null; } } }

  const mf = byName.get('AndroidManifest.xml');
  if (mf) {
    const mb = apkZipRead(buf, mf);
    if (mb) {
      let tree = null;
      try { tree = axmlParse(mb); } catch (e) { tree = null; }
      if (tree) a.manifest = apkManifest(tree, tbl);
    }
  }
  if (!a.manifest) { a.error = 'no-manifest'; }

  // dex
  let strBudget = APK_MAX_STRINGS;
  const allStrings = [];
  for (const e of entries) {
    if (!/^classes\d*\.dex$/.test(e.name)) continue;
    const d = apkZipRead(buf, e);
    if (!d) continue;
    const info = dexParse(d, Math.min(strBudget, 30000));
    if (!info) continue;
    strBudget -= info.strings.length;
    a.dex.push({ name: e.name, size: e.uncompSize, classes: info.classes.length, methods: info.methods, strings: info.stringCount });
    a.classCount += info.classes.length;
    a.methodCount += info.methods;
    a.stringsTotal += info.stringCount;
    for (const s of info.strings) if (s) allStrings.push(s);
    for (const c of info.classes) {
      const clean = c.replace(/^L/, '').replace(/;$/, '').replace(/\//g, '.');
      const parts = clean.split('.');
      const pfx = parts.slice(0, Math.min(3, Math.max(1, parts.length - 1))).join('.');
      a.pkgCount = a.pkgCount || new Map();
      a.pkgCount.set(pfx, (a.pkgCount.get(pfx) || 0) + 1);
    }
    if (strBudget <= 0) break;
  }
  if (a.pkgCount) {
    a.pkgs = Array.from(a.pkgCount.entries()).sort((x, y) => y[1] - x[1]).slice(0, 15);
    delete a.pkgCount;
  }

  // libs / assets / res
  for (const e of entries) {
    if (e.name.startsWith('lib/') && e.name.endsWith('.so')) a.libs.push({ name: e.name, size: e.uncompSize });
    else if (e.name.startsWith('assets/')) a.assets.push({ name: e.name, size: e.uncompSize });
  }
  const resDirSet = new Map();
  for (const e of entries) {
    if (!e.name.startsWith('res/')) continue;
    const d = e.name.split('/')[1] || 'res';
    resDirSet.set(d, (resDirSet.get(d) || 0) + 1);
  }
  a.resDirs = Array.from(resDirSet.entries()).sort((x, y) => y[1] - x[1]);
  a.resFiles = entries.filter(e => e.name.startsWith('res/')).length;

  // signing: v1 files in META-INF + v2/v3 block
  for (const e of entries) {
    if (/^META-INF\/[^/]+\.(RSA|DSA|EC|SF)$/i.test(e.name)) {
      const d = apkZipRead(buf, e);
      const rec = { file: e.name, size: e.uncompSize, sha256: d ? crypto.createHash('sha256').update(d).digest('hex') : null };
      if (d && /\.(RSA|DSA|EC)$/i.test(e.name)) {
        const cert = apkCertFromPkcs7(d);
        if (cert) rec.cert = cert;
      }
      a.signers.push(rec);
    }
  }
  const tail = buf.subarray(Math.max(0, buf.length - 200000)).toString('latin1');
  a.schemeV2 = tail.indexOf('APK Sig Block 42') >= 0;

  // strings
  const seen = new Set();
  const urlRe = /^https?:\/\/[^\s"'<>]{6,200}$/i;
  const pkgRe = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+){2,}$/;
  const risky = [];
  for (const s of allStrings) {
    if (s.length < 5 || s.length > 200) continue;
    if (seen.has(s)) continue;
    seen.add(s);
    if (urlRe.test(s) && a.urls.length < 25) { a.urls.push(s); continue; }
    if (pkgRe.test(s) && s.split('.').length >= 3 && a.pkgs.length < 40 && /^(com|net|org|io|eg|me|app|xyz|co)\./.test(s) && a.pkgNames !== 999) {
      if (!a.pkgNamesArr) a.pkgNamesArr = [];
      if (a.pkgNamesArr.length < 25) a.pkgNamesArr.push(s);
      continue;
    }
    for (const [re, label] of APK_RISK) {
      if (re.test(s)) {
        risky.push(label + ': ' + s.slice(0, 90));
        if (risky.length > 40) break;
      }
    }
  }
  a.interesting = risky.slice(0, 20);
  for (const e of entries) {
    for (const [needle, label] of APK_PACKERS) {
      if (e.name.indexOf(needle) >= 0 && a.packers.indexOf(label) < 0) a.packers.push(label);
    }
  }
  for (const s of allStrings) {
    for (const [re, label] of APK_HINTS) {
      if (re.test(s) && a.hints.indexOf(label) < 0 && a.hints.length < 12) a.hints.push(label);
    }
    if (a.hints.length >= 12) break;
  }

  apkFlags(a);
  return a;
}

function apkManifest(tree, tbl) {
  const m = { permissions: [], activities: [], services: [], receivers: [], providers: [], features: [], metaKeys: [], queries: [], raw: {} };
  const find = (node, name) => (node.children || []).find(c => c.name === name);
  const all = (node, name) => (node.children || []).filter(c => c.name === name);
  const root = find(tree, 'manifest');
  if (!root) return m;
  const at = root.attrs || {};
  m.package = at.package || '';
  m.versionName = at.versionName || '';
  m.versionCode = at.versionCode || '';
  m.compileSdk = at.compileSdkVersion || at.platformBuildVersionCode || '';
  const usesSdk = find(root, 'uses-sdk');
  if (usesSdk) { m.minSdk = usesSdk.attrs.minSdkVersion || ''; m.targetSdk = usesSdk.attrs.targetSdkVersion || ''; }
  for (const p of all(root, 'uses-permission')) if (p.attrs.name) m.permissions.push({ name: p.attrs.name, max: p.attrs.maxSdkVersion || '' });
  for (const p of all(root, 'uses-permission-sdk-23')) if (p.attrs.name) m.permissions.push({ name: p.attrs.name, max: p.attrs.maxSdkVersion || '' });
  for (const p of all(root, 'permission')) if (p.attrs.name) m.permissions.push({ name: p.attrs.name + ' (يُعلن)', max: '' });
  for (const f of all(root, 'uses-feature')) if (f.attrs.name) m.features.push(f.attrs.name);
  for (const q of all(root, 'queries')) for (const pk of all(q, 'package')) if (pk.attrs.name) m.queries.push(pk.attrs.name);
  const app = find(root, 'application');
  if (!app) return m;
  const aa = app.attrs || {};
  m.label = aa.label || '';
  m.icon = aa.icon || '';
  m.roundIcon = aa.roundIcon || '';
  m.debuggable = aa.debuggable === 'true';
  m.allowBackup = aa.allowBackup;
  m.cleartext = aa.usesCleartextTraffic;
  m.appClass = aa.name || '';
  m.theme = aa.theme || '';
  m.extractNativeLibs = aa.extractNativeLibs || '';
  m.networkSecurityConfig = aa.networkSecurityConfig || '';
  const labelRes = arscGet(tbl, m.label);
  if (labelRes) { m.labelResName = labelRes.name; if (labelRes.value) m.labelText = labelRes.value; }
  const iconRes = arscGet(tbl, m.icon);
  if (iconRes) { m.iconResName = iconRes.name; if (iconRes.value) m.iconValue = iconRes.value; }
  const grab = (tag, arr) => {
    for (const el of all(app, tag)) {
      const at2 = el.attrs || {};
      const item = { name: at2.name || '', exported: at2.exported, permission: at2.permission || '', actions: [] };
      for (const f of all(el, 'intent-filter')) {
        for (const ac of all(f, 'action')) if (ac.attrs.name) item.actions.push(ac.attrs.name);
        for (const cat of all(f, 'category')) if (cat.attrs.name) item.categories = (item.categories || []).concat(cat.attrs.name);
        for (const d of all(f, 'data')) if (d.attrs.scheme || d.attrs.host) item.data = (item.data || []).concat([d.attrs.scheme, d.attrs.host].filter(Boolean).join('://'));
      }
      arr.push(item);
    }
  };
  grab('activity', m.activities); grab('activity-alias', m.activities);
  grab('service', m.services); grab('receiver', m.receivers); grab('provider', m.providers);
  for (const md of all(app, 'meta-data')) if (md.attrs.name) m.metaKeys.push(md.attrs.name);
  return m;
}

function apkCertFromPkcs7(der) {
  try {
    // walk DER for the first SEQUENCE that looks like an X.509 certificate (starts with 30 82/30 81 and holds 02 01 02 after a tbs SEQUENCE)
    let best = null;
    for (let i = 0; i + 4 < der.length; i++) {
      if (der[i] !== 0x30) continue;
      const lenB = der[i + 1];
      let len = 0, hdr = 2;
      if (lenB & 0x80) {
        const n = lenB & 0x7f;
        if (n < 1 || n > 4 || i + 2 + n > der.length) continue;
        len = 0;
        for (let k = 0; k < n; k++) len = (len << 8) | der[i + 2 + k];
        hdr = 2 + n;
      } else len = lenB;
      const end = i + hdr + len;
      if (len < 300 || end > der.length) continue;
      const body = der.subarray(i + hdr, end);
      if (body[0] !== 0x30) continue;
      const inner = body.subarray(2, Math.min(body.length, 200));
      if (inner.indexOf(Buffer.from([0x02, 0x01, 0x02])) >= 0) { best = der.subarray(i, end); break; }
    }
    if (!best) return null;
    const out = {
      sha256: crypto.createHash('sha256').update(best).digest('hex'),
      sha1: crypto.createHash('sha1').update(best).digest('hex'),
    };
    const grabStr = (oidHex) => {
      const oid = Buffer.from(oidHex, 'hex');
      const at = best.indexOf(oid);
      if (at < 0) return null;
      let p = at + oid.length;
      while (p < best.length && (best[p] === 0x0c || best[p] === 0x13 || best[p] === 0x16 || best[p] === 0x14 || best[p] === 0x1e)) {
        const l = best[p + 1];
        if (l > 0 && p + 2 + l <= best.length) {
          const val = best[p + 2] === 0x1e || best[p] === 0x1e ? best.toString('utf16be', p + 2, p + 2 + l) : best.toString('utf8', p + 2, p + 2 + l);
          if (val && /[\x20-\x7e\u0600-\u06ff]/.test(val)) return val;
        }
        p += 2 + l;
      }
      return null;
    };
    out.cn = grabStr('550403');
    out.org = grabStr('55040a');
    out.country = grabStr('550406');
    return out;
  } catch (e) { return null; }
}

function apkFlags(a) {
  const f = (level, text) => a.flags.push({ level, text });
  const m = a.manifest || {};
  if (m.debuggable) f('high', 'التطبيق debuggable=true — أي حد يقدر يشبك عليه بالدِبَجر ويقرأ البيانات');
  if (m.allowBackup === 'true') f('mid', 'allowBackup=true — نسخ احتياطي للبيانات ممكن يتسحب بـ adb backup');
  if (m.cleartext === 'true') f('mid', 'usesCleartextTraffic=true — الترافيك ممكن يمشي HTTP مكشوف');
  if (!a.signers.length && !a.schemeV2) f('high', 'مفيش توقيع خالص في الملف — مش هيتثبت على أندرويد حديث');
  if (a.signers.length && !a.schemeV2) f('mid', 'توقيع v1 بس (JAR) — أندرويد 11+ محتاج v2 على الأقل');
  if (a.packers.length) f('mid', 'في حماية/تغليف: ' + a.packers.join('، ') + ' — فك التغليف بيصعّب التعديل');
  const exp = [].concat(m.activities || [], m.services || [], m.receivers || [], m.providers || [])
    .filter(x => x.exported === 'true' && !x.permission);
  if (exp.length) f('mid', exp.length + ' كومبوننت مكشوف للخارج من غير صلاحية: ' + exp.slice(0, 5).map(x => x.name).join('، '));
  if (a.libs.length && !(m.extractNativeLibs === 'false')) f('low', 'extractNativeLibs مش false — المكتبات الأصلية بتتفك على الجهاز');
  if (!m.networkSecurityConfig) f('low', 'مفيش network_security_config — الثقة بالشهادات افتراضية');
  if (!a.flags.length) f('low', 'مفيش ملاحظات أمنية واضحة من الفحص السريع');
}


// ===================== APK toolkit: report text =====================
function apkShort(s, n) { const t = String(s == null ? '' : s); return t.length > n ? t.slice(0, n) + '…' : t; }

function apkReport(a) {
  if (a.error === 'not-a-zip') return 'الملف ده مش APK سليم (مش ZIP). ابعت ملف .apk من غير ما يتغير امتداده.';
  if (a.error === 'no-manifest') return 'الملف ZIP بس مفيهوش AndroidManifest.xml — يا إما مش APK، يا إما متشفر/متغلف.';
  const m = a.manifest || {};
  const L = [];
  L.push('📦 تحليل APK: ' + a.fileName);
  L.push('الحجم: ' + (a.size / 1048576).toFixed(2) + ' ميجا — ' + a.entries + ' ملف جوه');
  L.push('SHA-256: ' + a.sha256);
  L.push('');
  L.push('■ الهوية');
  L.push('الباكدج: ' + (m.package || '—'));
  L.push('الاسم الظاهر: ' + (m.labelText || m.labelResName || m.label || '—'));
  L.push('الإصدار: ' + (m.versionName || '—') + ' (كود ' + (m.versionCode || '—') + ')');
  L.push('minSdk: ' + (m.minSdk || '—') + ' — targetSdk: ' + (m.targetSdk || '—'));
  L.push('كلاس التطبيق: ' + (m.appClass || '—'));
  L.push('');
  L.push('■ الصلاحيات (' + (m.permissions || []).length + ')');
  for (const p of (m.permissions || []).slice(0, 40)) L.push('• ' + String(p.name).replace('android.permission.', '') + (p.max ? ' (لحد SDK ' + p.max + ')' : ''));
  if ((m.permissions || []).length > 40) L.push('… وفيه ' + ((m.permissions || []).length - 40) + ' كمان');
  L.push('');
  L.push('■ الأنشطة (' + (m.activities || []).length + ')');
  for (const x of (m.activities || []).slice(0, 20)) {
    L.push('• ' + x.name + (x.exported === 'true' ? ' [مكشوف]' : '') + (x.actions && x.actions.length ? ' — ' + x.actions.map(s => String(s).replace('android.intent.action.', '')).join(', ') : ''));
  }
  if ((m.activities || []).length > 20) L.push('… وفيه ' + ((m.activities || []).length - 20) + ' نشاط كمان');
  L.push('■ الخدمات (' + (m.services || []).length + '): ' + ((m.services || []).slice(0, 8).map(s => s.name).join('، ') || 'مفيش'));
  L.push('■ المستقبلات (' + (m.receivers || []).length + '): ' + ((m.receivers || []).slice(0, 8).map(s => s.name).join('، ') || 'مفيش'));
  L.push('■ المزوّدات (' + (m.providers || []).length + '): ' + ((m.providers || []).slice(0, 8).map(s => s.name + (s.authorities ? ' (' + s.authorities + ')' : '')).join('، ') || 'مفيش'));
  if ((m.features || []).length) L.push('■ ميزات مطلوبة: ' + m.features.slice(0, 8).map(s => String(s).replace('android.hardware.', '')).join('، '));
  L.push('');
  L.push('■ الكود');
  L.push('DEX: ' + (a.dex.map(d => d.name + ' (' + (d.size / 1048576).toFixed(1) + ' ميجا، ' + d.classes + ' كلاس)').join('، ') || 'مفيش'));
  L.push('إجمالي الكلاسات: ' + a.classCount + ' — الدوال: ' + a.methodCount);
  if ((a.pkgs || []).length) L.push('أكبر الحزم: ' + a.pkgs.slice(0, 8).map(p => p[0] + ' (' + p[1] + ')').join('، '));
  if ((a.pkgNamesArr || []).length) L.push('باكدجات داخلية: ' + a.pkgNamesArr.slice(0, 10).join('، '));
  L.push('');
  L.push('■ الملفات');
  L.push('مكتبات أصلية (' + a.libs.length + '): ' + (a.libs.slice(0, 8).map(l => l.name.replace('lib/', '') + ' ' + Math.round(l.size / 1024) + 'KB').join('، ') || 'مفيش'));
  L.push('assets (' + a.assets.length + '): ' + (a.assets.slice(0, 8).map(x => x.name.replace('assets/', '')).join('، ') || 'مفيش'));
  L.push('ملفات res: ' + (a.resFiles || 0) + ' — أكبر مجلدات: ' + (a.resDirs || []).slice(0, 8).map(d => d[0] + '(' + d[1] + ')').join('، '));
  L.push('');
  L.push('■ التوقيع');
  if (!(a.signers || []).length && !a.schemeV2) L.push('مفيش أي توقيع.');
  for (const s of (a.signers || [])) {
    L.push('• ' + s.file + (s.cert ? '\n  صاحب الشهادة: ' + [s.cert.cn, s.cert.org, s.cert.country].filter(Boolean).join(' / ') + '\n  SHA-256 للشهادة: ' + s.cert.sha256 + '\n  SHA-1: ' + s.cert.sha1 : ''));
  }
  L.push('APK Signature Scheme v2/v3: ' + (a.schemeV2 ? 'موجود' : 'مش موجود'));
  L.push('');
  if ((a.packers || []).length) { L.push('■ تغليف/حماية: ' + a.packers.join('، ')); L.push(''); }
  if ((a.interesting || []).length) {
    L.push('■ حاجات مريبة أو جديرة بالانتباه في السترنجات');
    for (const s of a.interesting) L.push('• ' + apkShort(s, 120));
    L.push('');
  }
  if ((a.urls || []).length) {
    L.push('■ لينكات جوه الكود');
    for (const u of a.urls.slice(0, 12)) L.push('• ' + apkShort(u, 120));
    L.push('');
  }
  L.push('■ ملاحظات سريعة');
  for (const f of (a.flags || [])) L.push('• [' + (f.level === 'high' ? 'مهم' : f.level === 'mid' ? 'متوسط' : 'ملاحظة') + '] ' + f.text);
  L.push('');
  L.push('■ اللي تقدر تغيّره في الملف ده');
  L.push('• اسم التطبيق: ' + (m.labelResName ? 'المورد ' + m.labelResName + ' («' + (m.labelText || '') + '»)' : 'مش لاقي اسم مورد واضح'));
  L.push('• الأيقونة: ' + (m.iconResName || '—') + (m.iconValue ? ' (' + m.iconValue + ')' : ''));
  L.push('• الباكدج: ' + (m.package || '—') + ' (تغييره بيفصل التطبيق عن نسخته القديمة والتحديثات)');
  L.push('• الإصدار: ' + (m.versionName || '—') + ' / كود ' + (m.versionCode || '—'));
  L.push('• أي نص في res/values*/strings.xml (' + (a.stringsTotal || 0) + ' سترنج في DEX + نصوص الموارد)');
  return L.join('\n');
}

function apkEditHelp() {
  return [
    '📝 عايز تعدّل إيه؟ اكتب التعديل في سطر أو أكتر بالشكل ده:',
    'الاسم: أديب سكانر',
    'الباكدج: com.adeeb.scanner',
    'النسخة: 2.0',
    'الكود: 20',
    'كلمة: القديمة = الجديدة',
    '',
    'وللأيقونة: ابعت الصورة (PNG) ومعاها كلمة «الأيقونة».',
    'أنا هفك الملف، أنفّذ التعديل، أبنيه من جديد، أوقّعه، وأبعتهولك ملف جاهز للتركيب.',
    'التعديل هنا للموارد والإصدار فقط. لو التطبيق بتاعك، عدّل المنطق في السورس الأصلي وابني نسخة اختبار.',
  ].join('\n');
}

function apkLocalCommands() {
  return [
    '🛠 نفس الشغل على جهازك (لو عايز تتحكم بنفسك):',
    '1) Java (مطلوب لأدوات أندرويد): https://adoptium.net — تثبيت: winget install EclipseAdoptium.Temurin.17.JDK',
    '2) apktool: https://apktool.org — صفحة المشروع: https://github.com/iBotPeaches/Apktool — تثبيت: brew install apktool (لينكس/ماك) أو نزّل apktool.jar من صفحة الإصدارات',
    '3) jadx: https://github.com/skylot/jadx — تثبيت: brew install jadx أو نزّل الـ release zip',
    '4) أدوات البناء (فيها zipalign و apksigner): https://developer.android.com/tools/releases/build-tools',
    '5) adb: https://developer.android.com/tools/releases/platform-tools',
    '6) Frida: https://frida.re — تثبيت: pip install frida-tools',
    '',
    'الأوامر:',
    'apktool d app.apk -o app_src',
    'jadx -d app_java app.apk',
    'apktool b app_src -o unsigned.apk',
    'zipalign -f -p 4 unsigned.apk aligned.apk',
    'apksigner sign --ks my.keystore --out signed.apk aligned.apk',
    'apksigner verify --print-certs signed.apk',
    'keytool -printcert -jarfile app.apk',
    'adb install -r signed.apk',
  ].join('\n');
}


// ===================== APK toolkit: JRE + apktool + build-tools, patch, sign =====================
const APK_DIR = process.env.APK_DIR || pathx.join(osx.tmpdir(), 'adeeb-apk');
const APK_JDK_URL = process.env.APK_JDK_URL || 'https://api.adoptium.net/v3/binary/latest/17/ga/linux/x64/jdk/hotspot/normal/eclipse';
const APKTOOL_URL = process.env.APKTOOL_URL || 'https://github.com/iBotPeaches/Apktool/releases/download/v3.0.3/apktool_3.0.3.jar';
const APK_BT_URL = process.env.APK_BT_URL || 'https://dl.google.com/android/repository/build-tools_r34-linux.zip';
const APK_JAVA_XMX = process.env.APK_JAVA_XMX || '256m';
let apkToolsReady = false;
let apkToolsPromise = null;

function apkJavaBin() { return pathx.join(APK_DIR, 'jdk', 'bin', 'java'); }
function apkToolBin(name) { return pathx.join(APK_DIR, 'build-tools', name); }
function apkApktoolJar() { return pathx.join(APK_DIR, 'apktool.jar'); }

async function apkDownload(url, dest, label) {
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok || !r.body) throw new Error('تحميل ' + label + ' فشل: HTTP ' + r.status);
  const { Readable } = require('stream');
  await new Promise((resolve, reject) => {
    const ws = fsx.createWriteStream(dest);
    Readable.fromWeb(r.body).pipe(ws).on('finish', resolve).on('error', reject);
  });
  const st = fsx.statSync(dest);
  if (st.size < 1024) throw new Error('تحميل ' + label + ' رجع ملف فاضي');
  return st.size;
}

async function apkEnsureTools(log) {
  if (apkToolsReady) return true;
  if (apkToolsPromise) return apkToolsPromise;
  apkToolsPromise = (async () => {
    fsx.mkdirSync(APK_DIR, { recursive: true });
    if (!fsx.existsSync(apkJavaBin())) {
      if (log) await log('بجهّز Java على السيرفر (مرة واحدة، ~190 ميجا)…');
      const tgz = pathx.join(APK_DIR, 'jdk.tgz');
      await apkDownload(APK_JDK_URL, tgz, 'jdk');
      cpx.execFileSync('tar', ['xzf', tgz, '-C', APK_DIR], { stdio: 'ignore' });
      const d = fsx.readdirSync(APK_DIR).find(x => /^jdk/i.test(x) && fsx.statSync(pathx.join(APK_DIR, x)).isDirectory());
      if (!d) throw new Error('فك ضغط الـ JDK فشل');
      fsx.renameSync(pathx.join(APK_DIR, d), pathx.join(APK_DIR, 'jdk'));
      try { fsx.unlinkSync(tgz); } catch (e) { }
    }
    if (!fsx.existsSync(apkApktoolJar())) {
      if (log) await log('بجيب apktool…');
      await apkDownload(APKTOOL_URL, apkApktoolJar(), 'apktool');
    }
    if (!fsx.existsSync(apkToolBin('zipalign'))) {
      if (log) await log('بجيب أدوات البناء (zipalign/apksigner)…');
      const z = pathx.join(APK_DIR, 'bt.zip');
      await apkDownload(APK_BT_URL, z, 'build-tools');
      let ok = false;
      try { cpx.execFileSync('unzip', ['-q', '-o', z, '-d', APK_DIR], { stdio: 'ignore' }); ok = true; } catch (e) { ok = false; }
      if (!ok) {
        const buf = fsx.readFileSync(z);
        const list = apkZipList(buf) || [];
        for (const e of list) {
          if (e.name.endsWith('/')) continue;
          const rel = e.name.split('/').slice(1).join('/');
          if (!rel) continue;
          const full = pathx.join(APK_DIR, 'build-tools', rel);
          fsx.mkdirSync(pathx.dirname(full), { recursive: true });
          const data = apkZipRead(buf, e);
          if (data) fsx.writeFileSync(full, data);
        }
      } else {
        const d = fsx.readdirSync(APK_DIR).find(x => /^android-\d/.test(x));
        if (d) fsx.renameSync(pathx.join(APK_DIR, d), pathx.join(APK_DIR, 'build-tools'));
      }
      try { fsx.chmodSync(apkToolBin('zipalign'), 0o755); } catch (e) { }
      try { fsx.unlinkSync(z); } catch (e) { }
    }
    if (!fsx.existsSync(apkToolBin('zipalign'))) throw new Error('أدوات البناء مش موجودة بعد التحميل');
    apkToolsReady = true;
    return true;
  })();
  try { return await apkToolsPromise; } catch (e) { apkToolsPromise = null; throw e; }
}

function apkRun(cmd, args, opts) {
  const o = opts || {};
  return new Promise((resolve) => {
    const env = Object.assign({}, process.env, { JAVA_HOME: pathx.join(APK_DIR, 'jdk'), PATH: pathx.join(APK_DIR, 'jdk', 'bin') + ':' + (process.env.PATH || '') });
    let p;
    try { p = cpx.spawn(cmd, args, { cwd: o.cwd, env }); } catch (e) { return resolve({ code: -1, out: String(e.message) }); }
    let out = '';
    const push = (d) => { out += d.toString(); if (out.length > 30000) out = out.slice(-15000); };
    p.stdout.on('data', push); p.stderr.on('data', push);
    const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch (e) { } }, o.timeout || 600000);
    p.on('close', (code) => { clearTimeout(t); resolve({ code, out }); });
    p.on('error', (e) => { clearTimeout(t); resolve({ code: -1, out: String(e.message) }); });
  });
}

async function apkKeystore() {
  const row = (await pool.query("SELECT data, pass FROM apk_keys WHERE id='default'")).rows[0];
  if (row && row.data) return { data: row.data, pass: row.pass };
  const pass = crypto.randomBytes(12).toString('hex');
  const dir = fsx.mkdtempSync(pathx.join(osx.tmpdir(), 'ks-'));
  const p = pathx.join(dir, 'adeeb.p12');
  const r = await apkRun(pathx.join(APK_DIR, 'jdk', 'bin', 'keytool'), ['-genkeypair', '-keystore', p, '-storetype', 'PKCS12', '-alias', 'adeeb', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-storepass', pass, '-keypass', pass, '-dname', 'CN=Adeeb, O=Adeeb, C=EG'], { cwd: dir, timeout: 120000 });
  if (r.code !== 0) throw new Error('keytool فشل: ' + r.out.slice(-200));
  const data = fsx.readFileSync(p);
  await pool.query("INSERT INTO apk_keys(id,data,pass) VALUES('default',$1,$2) ON CONFLICT (id) DO NOTHING", [data, pass]);
  const again = (await pool.query("SELECT data, pass FROM apk_keys WHERE id='default'")).rows[0];
  return { data: again.data, pass: again.pass };
}

function apkXmlEsc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function apkValuesFiles(dir) {
  const out = [];
  const resDir = pathx.join(dir, 'res');
  if (!fsx.existsSync(resDir)) return out;
  for (const d of fsx.readdirSync(resDir)) {
    if (!/^values/.test(d)) continue;
    const f = pathx.join(resDir, d, 'strings.xml');
    if (fsx.existsSync(f)) out.push(f);
  }
  return out;
}

function apkApplyEdits(dir, edits, iconBuf) {
  const done = [], skipped = [];
  if (edits.name) {
    let hit = false;
    const want = edits.labelRes || 'app_name';
    for (const f of apkValuesFiles(dir)) {
      let s = fsx.readFileSync(f, 'utf8');
      const re = new RegExp('(<string name="' + want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*>)([\\s\\S]*?)(</string>)');
      if (re.test(s)) {
        s = s.replace(re, (m, a, b, c) => a + apkXmlEsc(edits.name) + c);
        fsx.writeFileSync(f, s);
        hit = true;
        done.push('الاسم في ' + pathx.basename(pathx.dirname(f)) + '/' + pathx.basename(f));
      }
    }
    if (!hit) skipped.push('اسم التطبيق (مفيش مورد ' + want + ')');
  }
  if (edits.versionName || edits.versionCode) {
    const y = pathx.join(dir, 'apktool.yml');
    if (fsx.existsSync(y)) {
      let s = fsx.readFileSync(y, 'utf8');
      if (edits.versionName) { s = s.replace(/versionName:.*$/m, "versionName: '" + edits.versionName + "'"); done.push('versionName = ' + edits.versionName); }
      if (edits.versionCode) { s = s.replace(/versionCode:.*$/m, 'versionCode: ' + (String(edits.versionCode).replace(/[^0-9]/g, '') || '1')); done.push('versionCode = ' + edits.versionCode); }
      fsx.writeFileSync(y, s);
    } else skipped.push('رقم الإصدار (مفيش apktool.yml)');
  }
  if (edits.stringFrom) {
    let n = 0;
    for (const f of apkValuesFiles(dir)) {
      let s = fsx.readFileSync(f, 'utf8');
      if (s.indexOf(edits.stringFrom) < 0) continue;
      const parts = s.split(/(<string[^>]*>[\s\S]*?<\/string>)/);
      const out = parts.map(p => {
        if (!/^<string/.test(p)) return p;
        const replaced = p.split(edits.stringFrom).join(edits.stringTo);
        if (replaced !== p) n++;
        return replaced;
      });
      fsx.writeFileSync(f, out.join(''));
    }
    if (n) done.push('استبدال «' + edits.stringFrom + '» بـ «' + edits.stringTo + '» في ' + n + ' سترنج');
    else skipped.push('الاستبدال (مفيش سترنج فيه «' + edits.stringFrom + '»)');
  }
  if (iconBuf && edits.icon) {
    let n = 0;
    const resDir = pathx.join(dir, 'res');
    const wantName = (edits.iconRes || 'ic_launcher');
    const walk = (d) => {
      for (const x of fsx.readdirSync(d)) {
        const full = pathx.join(d, x);
        const st = fsx.statSync(full);
        if (st.isDirectory()) { walk(full); continue; }
        const base = pathx.basename(x).replace(/\.(png|webp|jpg|jpeg|xml)$/i, '');
        if (/^mipmap|^drawable/.test(pathx.basename(d)) && base === wantName) {
          if (/\.xml$/i.test(x)) { fsx.unlinkSync(full); }
          fsx.writeFileSync(full.replace(/\.(webp|jpg|jpeg|xml)$/i, '.png'), iconBuf);
          n++;
        }
      }
    };
    if (fsx.existsSync(resDir)) walk(resDir);
    if (n) done.push('الأيقونة اتغيرت في ' + n + ' ملف');
    else skipped.push('الأيقونة (مفيش ملفات ' + wantName + ')');
  }
  return { done, skipped };
}

async function apkRebuild(job) {
  const t0 = Date.now();
  const steps = [];
  const say = async (msg) => { steps.push({ at: Date.now() - t0, msg }); if (job.log) { try { await job.log(msg); } catch (e) { } } };
  await apkEnsureTools(say);
  const work = fsx.mkdtempSync(pathx.join(osx.tmpdir(), 'apkjob-'));
  const src = pathx.join(work, 'app.apk');
  fsx.writeFileSync(src, job.buf);
  const dec = pathx.join(work, 'dec');
  const t1 = Date.now();
  const d = await apkRun(apkJavaBin(), ['-Xmx' + APK_JAVA_XMX, '-jar', apkApktoolJar(), 'd', '-f', '-s', src, '-o', dec], { cwd: work, timeout: 900000 });
  if (d.code !== 0 || !fsx.existsSync(pathx.join(dec, 'AndroidManifest.xml'))) throw new Error('فك الملف فشل: ' + d.out.slice(-400));
  await say('فك الملف (' + Math.round((Date.now() - t1) / 1000) + ' ثانية)');
  const applied = apkApplyEdits(dec, job.edits || {}, job.iconBuf || null);
  await say('التعديلات: ' + (applied.done.join('، ') || 'مفيش') + (applied.skipped.length ? ' | اتجاهل: ' + applied.skipped.join('، ') : ''));
  const unsigned = pathx.join(work, 'unsigned.apk');
  const bargs = ['-Xmx' + APK_JAVA_XMX, '-jar', apkApktoolJar(), 'b', dec, '-o', unsigned];
  if (job.edits && job.edits.pkg) bargs.push('--rename-manifest-package', job.edits.pkg);
  const t2 = Date.now();
  const b = await apkRun(apkJavaBin(), bargs, { cwd: work, timeout: 900000 });
  if (b.code !== 0 || !fsx.existsSync(unsigned)) throw new Error('إعادة البناء فشلت: ' + b.out.slice(-500));
  await say('إعادة البناء (' + Math.round((Date.now() - t2) / 1000) + ' ثانية)');
  const aligned = pathx.join(work, 'aligned.apk');
  const z = await apkRun(apkToolBin('zipalign'), ['-f', '-p', '4', unsigned, aligned], { cwd: work, timeout: 180000 });
  if (z.code !== 0) throw new Error('zipalign فشل: ' + z.out.slice(-300));
  await say('zipalign تمام');
  const ks = await apkKeystore();
  const ksPath = pathx.join(work, 'adeeb.p12');
  fsx.writeFileSync(ksPath, ks.data);
  const passFile = pathx.join(work, 'ks.pass');
  const keyPassFile = pathx.join(work, 'key.pass');
  fsx.writeFileSync(passFile, ks.pass + '\n');
  fsx.writeFileSync(keyPassFile, ks.pass + '\n');
  const signed = pathx.join(work, 'signed.apk');
  const s = await apkRun(apkToolBin('apksigner'), ['sign', '--ks', ksPath, '--ks-key-alias', 'adeeb', '--ks-pass', 'file:' + passFile, '--key-pass', 'file:' + keyPassFile, '--out', signed, aligned], { cwd: work, timeout: 300000 });
  if (s.code !== 0 || !fsx.existsSync(signed)) throw new Error('التوقيع فشل: ' + s.out.slice(-400));
  await say('التوقيع تمام');
  const v = await apkRun(apkToolBin('apksigner'), ['verify', '--print-certs', '-v', signed], { cwd: work, timeout: 180000 });
  const verifyLines = v.out.split('\n').filter(x => /Verifies|scheme|Signer #1 certificate (DN|SHA-256)/.test(x)).slice(0, 6).join('\n');
  if (v.code !== 0) throw new Error('التحقق من التوقيع فشل: ' + v.out.slice(-300));
  const outBuf = fsx.readFileSync(signed);
  await say('التحقق تمام (' + Math.round((Date.now() - t0) / 1000) + ' ثانية إجمالي)');
  try { fsx.rmSync(work, { recursive: true, force: true }); } catch (e) { }
  return { buf: outBuf, applied, steps, verify: verifyLines, ms: Date.now() - t0, size: outBuf.length };
}

// ===================== APK toolkit: Telegram glue =====================
const APK_TMP = pathx.join(osx.tmpdir(), 'adeeb-apk-files');

function apkWantsUpload(text) {
  const n = tgNorm(text);
  if (!n || n.length > 60) return false;
  if (/(^|\s)apk(\s|$)/i.test(n)) return true;
  if (/(ارفع|رفع|هرفع|ابعتهولك|ابعتلك)/.test(n) && /(ملف|تطبيق|برنامج|apk)/.test(n)) return true;
  if (/(حلل|عدل|عدّل|فكك|وقعل|وقّع)/.test(n) && /(apk|تطبيق)/.test(n)) return true;
  return false;
}

function apkParseEdits(text) {
  const e = {};
  const lines = String(text || '').split(/\n+/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(الاسم|اسم التطبيق|اسم|name|الباكدج|الباكيج|الباكدچ|package|النسخة|version|versionname|الكود|كود|versioncode|كلمة|نص|string)\s*[:=]\s*(.+)$/i.exec(line);
    if (m) {
      const k = m[1].toLowerCase();
      const v = m[2].trim();
      if (/^(الاسم|اسم التطبيق|اسم|name)$/.test(k)) e.name = v;
      else if (/^(الباكدج|الباكيج|الباكدچ|package)$/.test(k)) e.pkg = v;
      else if (/^(النسخة|version|versionname)$/.test(k)) e.versionName = v;
      else if (/^(الكود|كود|versioncode)$/.test(k)) e.versionCode = v;
      else if (/^(كلمة|نص|string)$/.test(k)) {
        const parts = v.split(/\s*=\s*/);
        if (parts.length >= 2) { e.stringFrom = parts[0]; e.stringTo = parts.slice(1).join(' = '); }
      }
      continue;
    }
    let mm = /(?:غير|غيّر|بدل|بدّل|خلي|خلى|خليها|اعمل)\s+الاسم\s+(?:ل|الى|إلى|يبقى|بقى)?\s*[«"']?(.+?)[»"']?$/i.exec(line);
    if (mm && !e.name) { e.name = mm[1].trim(); continue; }
    mm = /(?:غير|غيّر|بدل|بدّل)\s+(?:الباكدج|الباكيج)\s+(?:ل|الى|إلى)?\s*([a-zA-Z0-9_.]+)/i.exec(line);
    if (mm && !e.pkg) { e.pkg = mm[1].trim(); continue; }
  }
  if (/ايقون|أيقون|icon/i.test(String(text || ''))) e.icon = true;
  return e;
}

async function tgSendDocument(chatId, buf, filename, caption) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  const fd = new FormData();
  fd.append('chat_id', String(chatId));
  if (caption) fd.append('caption', String(caption).slice(0, 900));
  fd.append('document', new Blob([buf], { type: 'application/vnd.android.package-archive' }), filename || 'app.apk');
  fd.append('reply_markup', JSON.stringify(MENU_BTN));
  const r = await fetch('https://api.telegram.org/bot' + token + '/sendDocument', { method: 'POST', body: fd });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    console.error('tg sendDocument', r.status, t.slice(0, 200));
    throw new Error('sendDocument ' + r.status + ' ' + t.slice(0, 120));
  }
}

async function tgDownloadRaw(fileId, maxBytes) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('no token');
  const r1 = await fetch('https://api.telegram.org/bot' + token + '/getFile?file_id=' + encodeURIComponent(fileId));
  const j1 = await r1.json().catch(() => ({}));
  if (!j1.ok || !j1.result || !j1.result.file_path) throw new Error('getFile: ' + ((j1 && j1.description) || 'failed'));
  const size = j1.result.file_size || 0;
  if (size && size > maxBytes) { const e = new Error('SIZE ' + size); e.size = size; throw e; }
  const r2 = await fetch('https://api.telegram.org/file/bot' + token + '/' + j1.result.file_path);
  if (!r2.ok) throw new Error('download ' + r2.status);
  const buf = Buffer.from(await r2.arrayBuffer());
  if (buf.length > maxBytes) { const e = new Error('SIZE ' + buf.length); e.size = buf.length; throw e; }
  return buf;
}

const APK_TG_BOT_MAX = 20 * 1024 * 1024;

function apkTooBigMsg(size) {
  const prefix = size > APK_TG_BOT_MAX ? '❌ حجم الملف ' + (size / 1048576).toFixed(1) + ' ميجا. ' : '❌ تليجرام رفض تنزيل الملف بسبب حجمه. ';
  return prefix + 'تليجرام بيحدّ تنزيل الملفات للبوتات بـ 20 ميجا. ابعت نسخة أصغر أو ابعت الملف بطريقة تانية.';
}

async function handleApkUpload(cid, doc) {
  const name = (doc && doc.file_name) || 'app.apk';
  const size = (doc && doc.file_size) || 0;
  if (size > APK_TG_BOT_MAX) { console.log('tg apk too big', cid, size); return tgSend(cid, apkTooBigMsg(size)); }
  await tgSend(cid, '📎 وصلني ' + name + ' (' + (size / 1048576).toFixed(1) + ' ميجا). بفككه وأحلله…');
  let buf;
  try {
    buf = await tgDownloadRaw(doc.file_id, APK_TG_BOT_MAX);
  } catch (e) {
    if (/^SIZE/.test(e.message)) return tgSend(cid, apkTooBigMsg(e.size || size));
    if (/too big|too large|file is too big/i.test(String(e.message))) { console.log('tg apk getfile too big', cid); return tgSend(cid, apkTooBigMsg(size)); }
    return tgSend(cid, 'مقدرتش أنزّل الملف من تليجرام: ' + String(e.message).slice(0, 140));
  }
  fsx.mkdirSync(APK_TMP, { recursive: true });
  const safe = String(cid).replace(/[^0-9-]/g, '');
  const file = pathx.join(APK_TMP, safe + '.apk');
  try { fsx.writeFileSync(file, buf); } catch (e) { console.error('apk save', e.message); }
  console.log('tg apk upload ok', cid, name, buf.length);
  let a;
  try { a = apkAnalyze(buf, name); } catch (e) { console.error('apk analyze', e.message); return tgSend(cid, 'التحليل وقع: ' + String(e.message).slice(0, 140)); }
  console.log('tg apk analyzed', cid, 'entries=' + a.entries, 'dex=' + a.dex.length, 'classes=' + a.classCount, 'err=' + (a.error || 'none'));
  if (a.error) { await tgSend(cid, apkReport(a)); return tgSend(cid, apkLocalCommands()); }
  await pool.query("UPDATE tg_users SET apk_path=$2, apk_name=$3, pending='apk_edit' WHERE chat_id=$1", [cid, file, name]);
  await tgSend(cid, apkReport(a));
  await tgSend(cid, apkEditHelp());
  return tgSend(cid, apkLocalCommands());
}

async function handleApkEdit(cid, text, iconAtt) {
  const row = (await pool.query('SELECT apk_path, apk_name FROM tg_users WHERE chat_id=$1', [cid])).rows[0] || {};
  if (!row.apk_path || !fsx.existsSync(row.apk_path)) {
    await pool.query("UPDATE tg_users SET pending=NULL WHERE chat_id=$1", [cid]);
    return tgSend(cid, 'مفيش APK محفوظ عندي. اضغط «📎 ارفع APK» وابعت الملف تاني.');
  }
  const edits = apkParseEdits(text);
  const blocked = apkProtectionReason(text);
  if (blocked && apkWantsCode(text)) return apkRefuseCode(cid, blocked);
  if (iconAtt && iconAtt.mime && /png|jpe?g|webp/i.test(iconAtt.mime)) edits.icon = true;
  if (!edits.name && !edits.pkg && !edits.versionName && !edits.versionCode && !edits.stringFrom && !edits.icon) {
    if (apkWantsCode(text)) return apkRefuseCode(cid, blocked || 'source_required');
    return tgSend(cid, 'مش فاهم التعديل. اكتبه بالشكل ده:\n' + apkEditHelp());
  }
  let labelRes = null;
  try {
    const cur = fsx.readFileSync(row.apk_path);
    const an = apkAnalyze(cur, row.apk_name || 'app.apk');
    labelRes = an.manifest && an.manifest.labelResName;
    if (!edits.iconRes && an.manifest && an.manifest.iconResName) edits.iconRes = an.manifest.iconResName;
  } catch (e) { console.error('apk pre-analyze', e.message); }
  if (labelRes) edits.labelRes = labelRes;
  const buf = fsx.readFileSync(row.apk_path);
  let iconBuf = null;
  if (edits.icon && iconAtt && iconAtt.data) {
    if (!/png/i.test(iconAtt.mime || '')) return tgSend(cid, 'الأيقونة لازم تكون PNG. حوّل الصورة PNG وابعتها تاني (مش هقدر أحوّلها على السيرفر).');
    iconBuf = Buffer.from(iconAtt.data, 'base64');
  }
  console.log('tg apk edit start', cid, JSON.stringify(edits).slice(0, 200));
  const said = [];
  let lastSent = 0;
  const log = async (msg) => {
    said.push(msg);
    const now = Date.now();
    if (now - lastSent > 8000) { lastSent = now; try { await tgSend(cid, '⚙️ ' + msg); } catch (e) { } }
  };
  await tgSend(cid, '⏳ ماشي، بفك الملف وأنفّذ التعديل وأوقّعه. العملية على سيرفر مجاني بتاخد من دقيقة لخمسة، استنى.');
  let out;
  try {
    out = await apkRebuild({ buf, edits, iconBuf, log });
  } catch (e) {
    console.error('tg apk build fail', cid, e.message);
    return tgSend(cid, 'التعديل ما كمّلش: ' + String(e.message).slice(0, 400) + '\n\nالخطوات اللي عدت:\n' + said.join('\n'));
  }
  console.log('tg apk build ok', cid, 'ms=' + out.ms, 'size=' + out.size);
  const base = (row.apk_name || 'app.apk').replace(/\.apk$/i, '');
  const fname = base + '-adeeb.apk';
  try {
    await tgSendDocument(cid, out.buf, fname, '✅ الملف المعدّل جاهز — ' + (out.size / 1048576).toFixed(2) + ' ميجا');
  } catch (e) {
    return tgSend(cid, 'الملف اتبنى واتوقّع بس الإرسال فشل: ' + String(e.message).slice(0, 200));
  }
  const lines = [];
  lines.push('✅ خلصت. الملف: ' + fname + ' (' + (out.size / 1048576).toFixed(2) + ' ميجا)');
  lines.push('التعديلات اللي اتنفذت:');
  for (const d of out.applied.done) lines.push('• ' + d);
  if (out.applied.skipped.length) { lines.push('اللي ماتعملش:'); for (const s of out.applied.skipped) lines.push('• ' + s); }
  lines.push('');
  lines.push('التوقيع:');
  lines.push(out.verify);
  lines.push('');
  lines.push('الخطوات بالترتيب:');
  for (const s of out.steps) lines.push('• ' + s.msg + ' (+' + (s.at / 1000).toFixed(0) + 'ث)');
  lines.push('');
  lines.push('قبل التركيب: لازم تشيل النسخة القديمة من على الموبايل، لأن التوقيع بقى توقيع تاني (مفتاح أديب) فأندرويد هيرفض التحديث فوق القديم.');
  return tgSend(cid, lines.join('\n'));
}

// APK uploads are untrusted. No automated bytecode editing or model-proposed patches.
function apkProtectionReason(text) {
  const t = String(text || '').normalize('NFKC').replace(/[\u0640\u064B-\u065F]/g,'').replace(/[أإآ]/g,'ا');
  if (/(?:^|\W)drm(?:$|\W)|widevine|حقوق رقمية/i.test(t)) return 'drm';
  if (/anti[\s_-]?(?:tamper|debug)|root detection|signature check|integrity check|منع العبث|كشف التعديل|فحص التوقيع|فحص الحماية|فحص الروت/i.test(t)) return 'anti_tamper';
  if (/licen[cs]e|ترخيص|رخصة|تفعيل مدفوع/i.test(t)) return 'license';
  if (/trial|تريال|الفترة التجريبية|مدة التجربة|النسخة التجريبية/i.test(t)) return 'trial';
  if (/subscri|paywall|billing|payment|premium|شراء|اشتراك|دفع|مدفوع/i.test(t)) return 'payment_subscription';
  if (/balance|wallet|رصيد|محفظة/i.test(t)) return 'balance';
  return '';
}
function apkWantsCode(text) {
  const t = String(text || '').trim();
  if (t.length < 5) return false;
  return /(?:^|\s)(?:شيل|احذف|امسح|الغ|ألغ|عطل|غير|غيّر|بدل|بدّل|خلي|خلى|خليه|خليها|عدل|عدّل|غيّر|وقف|فعّل|فعل|زود|قلل|اجعل)(?:\s|$)|(?:^|\s)(?:remove|disable|bypass|patch|replace|change|edit|smali)(?:\s|$)/i.test(t);
}
function apkRefuseCode(cid, reason) {
  console.log('tg apk code refused', reason);
  return tgSend(cid, reason === 'source_required'
    ? 'تعديل كود التطبيق مش متاح من ملف APK. لو التطبيق بتاعك، التعديل الآمن يكون في السورس الأصلي. هنا أقدر أعدّل الاسم والأيقونة والإصدار ونصوص الموارد.'
    : 'مش هقدر أعدّل APK لتجاوز ترخيص أو دفع أو اشتراك أو مدة تجربة أو حماية، أو لتغيير رصيد حقيقي. لو التطبيق بتاعك وبتختبره، استخدم السورس ونسخة اختبار منفصلة. تعديلات الاسم والأيقونة والإصدار ونصوص الموارد لسه متاحة.');
}

const flowHooks = require('./flow')(app, { pool, tgApi, tgSend, tgSendPhoto, makeImage });
const projects = require('./projects')(pool);
const agentBridge = require('./agent')(app, { pool, tgSend, cuStep });
const { createV2Router } = require('./src/v2-routes');
const { planExecutiveAction } = require('./src/executive-agent');
const { createAutonomyBridge } = require('./src/autonomy-bridge');
const v2 = createV2Router({
  pool,
  adminToken: process.env.ADMIN_TOKEN || '',
  env: process.env,
  onFileUploaded: async ({ chatId, filename, mime, buffer }) => {
    if (/^image\//i.test(mime)) {
      return tgSendPhoto(chatId, buffer, mime, `📎 ${filename}`);
    }
    return tgSendDocument(chatId, buffer, filename, mime, `📦 ${filename}`);
  },
  onTaskCompleted: async (task) => {
    const icon = task.status === 'Completed' ? '✅' : '❌';
    const msg = `${icon} مهمة #${task.id} (${task.status} | Exit: ${task.exit_code})\nالأمر: ${task.description}\n\n${task.output ? 'المخرجات:\n' + String(task.output).slice(0, 2000) : ''}${task.error ? '\nأخطاء:\n' + String(task.error).slice(0, 800) : ''}`.trim();
    const files = Array.isArray(task.result_files) ? task.result_files : [];
    const exeFile = files.find(f => /\.exe$/i.test(String(f)));
    if (task.status === 'Completed' && exeFile) {
      await tgApi('sendMessage', {
        chat_id: task.chat_id,
        text: msg + '\n\nتحب أنقلك ملف البرنامج (.exe) هنا على البوت تحمّله؟',
        reply_markup: { inline_keyboard: [[{ text: '📥 نعم، انقل البرنامج للبوت', callback_data: `sendexe:${task.id}` }]] },
      });
      return;
    }
    await tgSend(task.chat_id, msg);
  },
});
const autonomy = createAutonomyBridge({ v2, callGemini, tgSend, tgApi });
app.use('/api/v2', v2.router);
// Fixed, read-only public domain lookup commands. No model or command interpreter.
const lookupNet = require('node:net');
const lookupUrl = require('node:url');
const DNS_LOOKUP_TYPES = Object.freeze({A:1, AAAA:28, MX:15, NS:2, TXT:16, CNAME:5, SOA:6, CAA:257, SRV:33, PTR:12});
const DNS_LOOKUP_NAMES = Object.freeze(Object.keys(DNS_LOOKUP_TYPES));
const RDAP_LOOKUP = Object.freeze({com:'https://rdap.verisign.com/com/v1/domain/',net:'https://rdap.verisign.com/net/v1/domain/'});
const RDAP_BOOTSTRAP_URL = 'https://data.iana.org/rdap/dns.json';
const lookupPrivate = new lookupNet.BlockList();
for (const [prefix,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]]) lookupPrivate.addSubnet(prefix,bits,'ipv4');
for (const [prefix,bits] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]]) lookupPrivate.addSubnet(prefix,bits,'ipv6');
const lookupGlobalV6 = new lookupNet.BlockList();
lookupGlobalV6.addSubnet('2000::',3,'ipv6');
const publicLookupIp = (s,n) => typeof s==='string' && lookupNet.isIP(s)===n && (n===4 ? !lookupPrivate.check(s,'ipv4') : lookupGlobalV6.check(s,'ipv6') && !lookupPrivate.check(s,'ipv6'));
// Hostname check by IDNA/punycode conversion and DNS label rules, with no fixed list of TLDs.
// Accepts any real extension (eg, sa, uk, de, fr), multi-level names (com.eg, edu.eg, co.uk),
// classic and modern gTLDs (com, org, info, xyz, ai, io, app, dev) and IDN names in any script.
// Rejects URLs, paths, ports, credentials, spaces, IP literals and malformed labels.
function normalizeLookupDomain(raw, allowServiceLabels) {
  const s=String(raw||'').trim();
  if (!s || s.length>253) return null;
  if (/[\s\/\\:@?#%]/.test(s) || /[\u0000-\u001f\u007f]/.test(s)) return null;
  if (lookupNet.isIP(s)) return null;
  const ascii=lookupUrl.domainToASCII(s);
  if (!ascii || ascii.length>253) return null;
  const labels=ascii.toLowerCase().split('.');
  if (labels.length<2) return null;
  for (const lab of labels) {
    if (!lab || lab.length>63) return null;
    if (/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(lab)) continue;
    if (allowServiceLabels && /^_[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(lab)) continue;
    return null;
  }
  if (!/[a-z]/.test(labels[labels.length-1])) return null;
  if (allowServiceLabels && !labels[0].startsWith('_')) return null;
  return labels.join('.');
}
// PTR takes an address, which becomes the matching .arpa name, or an .arpa name itself.
function ptrArpaName(s) {
  const ip=lookupNet.isIP(String(s||''));
  if (ip===4) return s.split('.').reverse().join('.')+'.in-addr.arpa';
  if (ip!==6) return null;
  let addr=String(s).toLowerCase();
  const zone=addr.indexOf('%');
  if (zone>=0) addr=addr.slice(0,zone);
  const halves=addr.split('::');
  if (halves.length>2) return null;
  const left=halves[0]?halves[0].split(':'):[];
  const right=halves.length===2&&halves[1]?halves[1].split(':'):[];
  const missing=8-(left.length+right.length);
  if (halves.length===1 ? left.length!==8 : missing<1) return null;
  const groups=halves.length===1?left:[...left,...Array(missing).fill('0'),...right];
  if (groups.length!==8 || groups.some(g=>!/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map(g=>g.padStart(4,'0')).join('').split('').reverse().join('.')+'.ip6.arpa';
}
function cleanLookupText(s) {
  const v=String(s==null?'':s).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim();
  return v ? v.slice(0,180) : '';
}
function parsePublicLookup(text) {
  const v=String(text||'').trim();
  if (!/^\/(dns|rdap|lookuplog)(?:\s|$)/i.test(v)) return null;
  const m=/^\/(dns|rdap|lookuplog)(?: +(\S{1,253})(?: +([a-z]+))?)?$/i.exec(v);
  if (!m) return {bad:true};
  const op=m[1].toLowerCase(), raw=m[2], type=m[3]?m[3].toUpperCase():null;
  if (op==='lookuplog') return (raw||type) ? {bad:true} : {op};
  if (!raw) return {bad:true};
  if (type && !DNS_LOOKUP_NAMES.includes(type)) return {bad:true};
  if (op==='rdap') {
    if (type) return {bad:true};
    const domain=normalizeLookupDomain(raw);
    return domain ? {op,domain,type:null} : {bad:true};
  }
  const want=type||'A';
  let domain;
  if (want==='PTR') domain=ptrArpaName(raw)||normalizeLookupDomain(raw);
  else domain=normalizeLookupDomain(raw,want==='SRV');
  if (!domain) return {bad:true};
  return {op,domain,type:want};
}
function publicLookupError(code) { return Object.assign(new Error(code),{lookupCode:code}); }
async function publicLookupBody(url, fetchImpl) {
  const res=await fetchImpl(url,{redirect:'manual',signal:AbortSignal.timeout(6500),headers:{accept:'application/rdap+json, application/json'}});
  if (res.status>=300 && res.status<400) { await res.body?.cancel(); throw publicLookupError('redirect refused'); }
  if (!res.ok) { await res.body?.cancel(); return {status:res.status}; }
  if (!res.body || !/^application\/(?:rdap\+)?json\b/i.test(res.headers.get('content-type')||'')) { await res.body?.cancel(); throw publicLookupError('unexpected response format'); }
  const read=res.body.getReader(), parts=[];
  let length=0;
  try { for (;;) { const {value,done}=await read.read(); if (done) break; length+=value.length; if(length>131072) throw publicLookupError('response exceeds 128 KiB'); parts.push(Buffer.from(value)); } }
  finally { await read.cancel().catch(()=>{}); }
  try { return {status:res.status,data:JSON.parse(Buffer.concat(parts,length).toString('utf8'))}; }
  catch { throw publicLookupError('invalid JSON'); }
}
let rdapBootMap=null, rdapBootAt=0;
async function rdapBaseFor(tld, fetchImpl) {
  if (RDAP_LOOKUP[tld]) return RDAP_LOOKUP[tld];
  const now=Date.now();
  if (!rdapBootMap || now-rdapBootAt>21600000) {
    const {status,data}=await publicLookupBody(RDAP_BOOTSTRAP_URL,fetchImpl);
    if (status!==200 || !data || !Array.isArray(data.services)) throw publicLookupError('RDAP bootstrap unavailable');
    const map=new Map();
    for (const svc of data.services) {
      if (!Array.isArray(svc) || svc.length!==2 || !Array.isArray(svc[0]) || !Array.isArray(svc[1])) continue;
      const base=svc[1].find(u=>typeof u==='string' && u.startsWith('https://'));
      if (!base) continue;
      const b=base.endsWith('/') ? base : base+'/';
      for (const t of svc[0]) if (typeof t==='string') map.set(t.toLowerCase(),b);
    }
    rdapBootMap=map; rdapBootAt=now;
  }
  return rdapBootMap.get(tld) || null;
}
async function runPublicLookup(op, domain, type, fetchImpl=fetch) {
  const parsed=parsePublicLookup('/'+op+' '+domain+(type?' '+type:''));
  if (!parsed || parsed.bad || !['dns','rdap'].includes(parsed.op)) throw publicLookupError('invalid lookup');
  ({op,domain,type}=parsed);
  const start=Date.now();
  const e={op,domain,type,source:'',time:new Date(start).toISOString(),ms:0,status:'failure',detail:'',records:[],redactions:0,filtered:0};
  let urls;
  if (op==='dns') urls=['https://dns.google/resolve?'+new URLSearchParams({name:domain,type})];
  else {
    const tld=domain.split('.').pop();
    let base=null;
    try { base=await rdapBaseFor(tld,fetchImpl); } catch { base=null; }
    if (!base) {
      e.source='IANA RDAP bootstrap';
      e.detail='مفيش خدمة RDAP مسجّلة للامتداد .'+lookupUrl.domainToUnicode(tld);
      e.ms=Date.now()-start;
      return e;
    }
    urls=[base+domain];
    if (!/\/domain\/$/.test(base)) urls.push(base+'domain/'+domain);
  }
  for (let ui=0; ui<urls.length; ui++) {
    e.source=urls[ui];
    let status=0, d=null;
    try { ({status,data:d}=await publicLookupBody(urls[ui],fetchImpl)); }
    catch (err) { e.detail=err.lookupCode || (err.name==='TimeoutError'||err.name==='AbortError'?'request timed out':'network or read error'); break; }
    e.http=status;
    if (op==='rdap' && status===404) {
      if (ui+1<urls.length) continue;
      e.status='empty'; e.detail='HTTP 404: no domain record'; break;
    }
    if (status!==200) { e.detail='HTTP '+status; break; }
    try {
      if (op==='dns') {
        if (!d || !Number.isInteger(d.Status) || d.TC===true || d.Answer!=null&&!Array.isArray(d.Answer)) throw publicLookupError('invalid or truncated DNS response');
        e.detail='DNS RCODE '+d.Status;
        if (d.Status===3) { e.status='empty'; break; }
        if (d.Status!==0) break;
        const answer=d.Answer||[];
        for (const a of answer) {
          if (typeof a?.name!=='string' || a.name.toLowerCase().replace(/\.$/,'')!==domain || a.type!==DNS_LOOKUP_TYPES[type]) { e.filtered++; continue; }
          if (!Number.isSafeInteger(a.TTL)||a.TTL<0||a.TTL>2147483647||e.records.length>=24) { e.filtered++; continue; }
          const data=typeof a.data==='string'?a.data:'';
          const host=data.trim().toLowerCase().replace(/\.$/,'');
          if (type==='A'||type==='AAAA') {
            if (!publicLookupIp(data,type==='A'?4:6)) { e.redactions++; continue; }
            e.records.push({type,address:data,ttl:a.TTL});
          } else if (type==='NS'||type==='CNAME'||type==='PTR') {
            const target=normalizeLookupDomain(host);
            if (!target) { e.filtered++; continue; }
            e.records.push({type,target,ttl:a.TTL});
          } else if (type==='MX') {
            const mm=/^(\d{1,5})\s+(\S+)$/.exec(data.trim());
            const pref=mm?Number(mm[1]):-1;
            if (!mm || pref<0 || pref>65535) { e.filtered++; continue; }
            const raw=mm[2].toLowerCase().replace(/\.$/,'');
            if (raw==='') { e.records.push({type,pref,nullMx:true,ttl:a.TTL}); continue; }
            const target=normalizeLookupDomain(raw);
            if (!target) { e.filtered++; continue; }
            e.records.push({type,target,pref,ttl:a.TTL});
          } else if (type==='SRV') {
            const mm=/^(\d{1,5})\s+(\d{1,5})\s+(\d{1,5})\s+(\S+)$/.exec(data.trim());
            const target=mm?normalizeLookupDomain(mm[4].toLowerCase().replace(/\.$/,'')):null;
            if (!target || Number(mm[1])>65535 || Number(mm[2])>65535 || Number(mm[3])>65535) { e.filtered++; continue; }
            e.records.push({type,target,prio:Number(mm[1]),weight:Number(mm[2]),port:Number(mm[3]),ttl:a.TTL});
          } else {
            const value=cleanLookupText(data);
            if (!value) { e.filtered++; continue; }
            e.records.push({type,value,ttl:a.TTL});
          }
        }
        e.status=e.records.length?'ok':(e.redactions||e.filtered?'filtered':'empty');
        break;
      }
      if (d?.objectClassName!=='domain' || typeof d.ldhName!=='string' || d.ldhName.toLowerCase()!==domain) throw publicLookupError('unexpected domain in RDAP response');
      e.records.push({domain});
      // Deliberately drop entities, contact data, free text, hyperlinks, nameservers and all other fields.
      e.redactions=1;
      const statuses=new Set(['active','inactive','pending transfer','pending delete','pending update','client delete prohibited','client renew prohibited','client transfer prohibited','client update prohibited','client hold','server delete prohibited','server renew prohibited','server transfer prohibited','server update prohibited','server hold']);
      for (const v of (Array.isArray(d.status)?d.status:[]).filter(x=>statuses.has(x)).slice(0,12)) e.records.push({status:v});
      for (const item of (Array.isArray(d.events)?d.events:[]).slice(0,20)) {
        if (['registration','expiration','last changed'].includes(item?.eventAction) && typeof item.eventDate==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(item.eventDate)) e.records.push({event:item.eventAction,date:item.eventDate});
      }
      e.status='ok'; e.detail='Registry domain record';
    } catch (err) { e.detail=err.lookupCode || 'network or read error'; }
    break;
  }
  e.ms=Date.now()-start;
  return e;
}
function formatPublicLookup(e,id) {
  const status={ok:'وصلت نتيجة',empty:'مفيش سجل مطابق',filtered:'تم استبعاد سجلات خارج نطاق البحث',failure:'الاستعلام فشل'}[e.status];
  const l=[`${e.op.toUpperCase()} ${e.type||''} ${e.domain}`.replace(/ +/g,' '),status,`المصدر: ${e.source}`,`الوقت UTC: ${e.time} | ${e.ms} ms`,e.detail,`عدد البنود المعروضة: ${e.records.length}`];
  for (const x of e.records) {
    if (x.address) l.push(`${x.type} ${x.address} (TTL ${x.ttl}s)`);
    else if (x.type==='MX' && x.nullMx) l.push(`MX ${x.pref} . (null MX: الدومين مش بيستقبل بريد)`);
    else if (x.target && x.type==='MX') l.push(`MX ${x.pref} ${x.target} (TTL ${x.ttl}s)`);
    else if (x.target && x.type==='SRV') l.push(`SRV ${x.prio} ${x.weight} ${x.port} ${x.target} (TTL ${x.ttl}s)`);
    else if (x.target) l.push(`${x.type} ${x.target} (TTL ${x.ttl}s)`);
    else if (x.value) l.push(`${x.type} ${x.value} (TTL ${x.ttl}s)`);
    else if (x.event) l.push(`${x.event}: ${x.date}`);
    else l.push(x.status || x.domain);
  }
  if(e.op==='rdap'&&e.redactions) l.push('بيانات الاتصال والنصوص الحرة والحقول غير المعتمدة مش معروضة أو محفوظة.');
  if(e.op==='dns'&&e.redactions) l.push(`عناوين غير عامة اتشالت: ${e.redactions}`);
  if(e.filtered) l.push(`بنود خارج النوع أو الاسم المطلوب، أو فوق حد العرض: ${e.filtered}`);
  if(id) l.push(`رقم السجل: ${id} | /lookuplog`);
  return l.join('\n');
}
const publicLookupActive = new Set();
let publicLookupWindow=[];
async function tgPublicLookup(chat,p,messageId) {
  const cid=String(chat.id);
  if (chat.type!=='private') return tgSend(cid,'استعلامات النطاق متاحة في الخاص بس.');
  if (p.bad) return tgSend(cid,'اكتب نطاق واحد صحيح بأي امتداد (زي example.com أو cu.edu.eg أو google.co.uk) من غير لينك أو مسار أو بورت. الأنواع: A AAAA MX NS TXT CNAME SOA CAA SRV PTR. مثال: /dns cu.edu.eg MX أو /rdap example.com');
  if (p.op==='lookuplog') {
    const r=await pool.query("SELECT id, evidence FROM domain_lookup_log WHERE chat_id=$1 AND created_at>now()-interval '7 days' ORDER BY id DESC LIMIT 5",[cid]);
    if(!r.rows.length) return tgSend(cid,'مفيش استعلام محفوظ في آخر ٧ أيام.');
    for(const row of r.rows) await tgSend(cid,formatPublicLookup(row.evidence,row.id));
    return;
  }
  const now=Date.now(); publicLookupWindow=publicLookupWindow.filter(t=>now-t<60000);
  if(publicLookupActive.has(cid)||publicLookupActive.size>=3||publicLookupWindow.length>=30) return tgSend(cid,'في استعلامات شغالة. جرّب بعد دقيقة.');
  publicLookupActive.add(cid); publicLookupWindow.push(now);
  try {
    const limits=await pool.query("SELECT COUNT(*) FILTER(WHERE created_at>now()-interval '1 minute')::int AS recent, COUNT(*) FILTER(WHERE message_id=$2)::int AS repeat FROM domain_lookup_log WHERE chat_id=$1 AND created_at>now()-interval '7 days'",[cid,messageId]);
    if(limits.rows[0].repeat) return;
    if(limits.rows[0].recent>=10) return tgSend(cid,'الحد ١٠ استعلامات في الدقيقة. جرّب بعد دقيقة.');
    const e=await runPublicLookup(p.op,p.domain,p.type);
    const r=await pool.query('INSERT INTO domain_lookup_log(chat_id,message_id,evidence) VALUES($1,$2,$3::jsonb) ON CONFLICT(chat_id,message_id) DO NOTHING RETURNING id',[cid,messageId,JSON.stringify(e)]);
    if(r.rows[0]) await tgSend(cid,formatPublicLookup(e,r.rows[0].id));
  } catch { await tgSend(cid,'الاستعلام أو حفظ سجله ما كملش. مفيش نتيجة مؤكدة اتعرضت.'); }
  finally { publicLookupActive.delete(cid); }
}
if(process.env.PUBLIC_LOOKUP_ENABLED==='1') {
  const purge=()=>pool.query("DELETE FROM domain_lookup_log WHERE created_at<=now()-interval '7 days'").catch(()=>console.error('domain lookup log cleanup failed'));
  dbReady.then(purge).catch(()=>{});
  setInterval(purge,60*60*1000).unref();
}

app.post('/tg-webhook', async (req, res) => {
  const secOk = req.headers['x-telegram-bot-api-secret-token'] === TG_SECRET;
  const kind = req.body && (req.body.callback_query ? ('cb:' + String(req.body.callback_query.data || '').slice(0, 24)) : (req.body.message ? 'msg' : Object.keys(req.body || {}).join(',')));
  console.log('tg in', secOk ? 'ok' : 'badauth', kind);
  if (!secOk) return res.sendStatus(403);
  if (!process.env.VERCEL) res.sendStatus(200);
  const cb = req.body && req.body.callback_query;
  if (cb && cb.message && cb.message.chat) {
    const cid = String(cb.message.chat.id), data = cb.data || '';
    // stop the button spinner first, never behind DB work
    tgApi('answerCallbackQuery', { callback_query_id: cb.id }).catch(e => console.error('tg cb answer', e.message));
    const cbJob = (async () => {
      console.log('tg cb', cid, JSON.stringify(data).slice(0, 40));
      await withTimeout(dbReady, 8000, 'db');
      if (data === 'more' || data === 'menu' || data.startsWith('act:')) {
        return withTimeout(tgAction(cid, data.startsWith('act:') ? data.slice(4) : 'menu'), 25000, 'action');
      }
      if (data.startsWith('menu:')) {
        const key = data.slice(5);
        const map = {
          chat: 'chat', search: 'search', deep_research: 'research', translate: 'translate',
          gen_image: 'image', edit_image: 'edit', analyze_image: 'analyze', analyze_file: 'files',
          flow_video: 'flow', gemini_pro: 'gemini', models: 'models', assistants: 'agents',
          files: 'files', settings: 'memory', help: 'help',
        };
        if (map[key]) return withTimeout(tgAction(cid, map[key]), 25000, 'menu action');
        if (key === 'instinct_status') {
          const st = await v2.instinct.getDeviceStatus(cid);
          return tgSend(cid, st.connected ? `🟢 Instinct متصل: ${st.device.device_name} (${st.device.os_version})` : `🔴 Instinct غير متصل (${st.reason || 'لا يوجد Heartbeat حديث'})`);
        }
        if (key === 'projects') {
          const ps = await v2.projects.listProjects(cid);
          return tgSend(cid, ps.length ? '📂 مشاريعك:\n' + ps.map(p => `• ${p.name} (${p.status})`).join('\n') : 'لا توجد مشاريع بعد. استخدم /newproject لإنشاء مشروع.');
        }
        if (key === 'tasks_active' || key === 'tasks_history') {
          const ts = await v2.tasks.listByChat(cid, 10);
          return tgSend(cid, ts.length ? '📋 سجل المهام:\n' + ts.map(t => `• #${t.id} [${t.status}] ${t.description}`).join('\n') : 'لا توجد مهام مسجلة حتى الآن.');
        }
        if (key === 'outputs') return tgSend(cid, '📦 الملفات الناتجة من المهام بتتبعتلك هنا مباشرة فور اكتمال كل مهمة.');
      }
      if (await withTimeout(flowHooks.callback(cid, data), 20000, 'flow cb')) return;
      if (data.startsWith('auto_ok:') || data.startsWith('auto_no:')) {
        const yes = data.startsWith('auto_ok:');
        const tid = data.slice(8);
        try {
          const out = await autonomy.engine.approve(tid, { userId: cid, approved: yes });
          return tgSend(cid, yes ? `✅ تمت الموافقة على المهمة (${tid.slice(0, 8)})، الحالة: ${out.status}` : `❌ تم إلغاء المهمة (${tid.slice(0, 8)}).`);
        } catch (e) {
          return tgSend(cid, 'تعذر تنفيذ الموافقة: ' + String(e.message || e).slice(0, 120));
        }
      }
      if (data.startsWith('v2ok:') || data.startsWith('v2no:')) {
        const yes = data.startsWith('v2ok:');
        const tid = Number(data.slice(5));
        const out = await v2.tasks.approveTask(tid, cid, yes);
        if (!out.ok) return tgSend(cid, out.error || 'المهمة غير متاحة للموافقة.');
        return tgSend(cid, yes ? `✅ تمت الموافقة على المهمة #${tid} وجاري تنفيذها على جهازك الآن.` : `❌ تم إلغاء المهمة #${tid}.`);
      }
      if (data.startsWith('sendexe:')) {
        const tid = Number(data.slice(8));
        const origTask = await v2.tasks.getTask(tid, cid);
        const files = origTask && Array.isArray(origTask.result_files) ? origTask.result_files : [];
        const exeRel = files.find(f => /\.exe$/i.test(String(f)));
        if (!exeRel) return tgSend(cid, 'لم يتم العثور على ملف EXE لهذه المهمة.');
        const st = await v2.instinct.getDeviceStatus(cid);
        if (!st.connected || !st.device) return tgSend(cid, '🔴 الجهاز غير متصل حالياً.');
        await v2.tasks.createTask({
          chatId: cid,
          deviceId: st.device.device_id,
          executionTarget: 'local_agent',
          description: `رفع ${exeRel} إلى تيليجرام`,
          commandPayload: JSON.stringify({ type: 'upload_file', path: exeRel }),
        });
        return tgSend(cid, `📤 جاري رفع ${exeRel} من جهازك إلى تيليجرام...`);
      }
      if (data.startsWith('cuok:') || data.startsWith('cuno:')) {
        const yes = data.startsWith('cuok:');
        const row = await agentBridge.decideAsk(Number(data.slice(5)), yes);
        if (!row) return tgSend(cid, 'الطلب ده مش مستني رد خلاص.');
        return tgSend(cid, yes ? '✅ تمام، هنفذ الخطوة.' : '❌ وقفت، الخطوة ما اتنفذتش.');
      }
      if (data.startsWith('agok:') || data.startsWith('agno:')) {
        const tid = Number(data.slice(5));
        if (data.startsWith('agok:')) {
          const ok = await agentBridge.approve(tid);
          return tgSend(cid, ok ? 'اتوافق على الأمر رقم ' + ok.id + ' وبيتنفذ دلوقتي على جهازك.' : 'مفيش أمر مستني موافقة بالرقم ده.');
        }
        const cx = await agentBridge.cancel(tid);
        return tgSend(cid, cx ? 'اتلغى الأمر رقم ' + cx.id + '.' : 'مفيش أمر بالرقم ده.');
      }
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
    if (process.env.VERCEL) { await cbJob; res.sendStatus(200); }
    return;
  }
  const m = req.body && req.body.message;
  if (!m || !m.chat) { if (process.env.VERCEL) res.sendStatus(200); return; }
  const fullName = [m.from && m.from.first_name, m.from && m.from.last_name].filter(Boolean).join(' ');
  const bestPhoto = Array.isArray(m.photo) && m.photo.length ? m.photo[m.photo.length - 1] : null;
  const voiceFile = m.voice || m.audio;
  const docFile = m.document && m.document.mime_type && (m.document.mime_type === 'application/pdf' || m.document.mime_type.startsWith('image/')) ? m.document : null;
  const docAny = m.document || null;
  const apkDoc = docAny && ((/\.apk$/i.test(docAny.file_name || '')) || /android\.package-archive/i.test(docAny.mime_type || '')) ? docAny : null;
  const msgJob = (async () => {
    await dbReady;
    const domainLookup=parsePublicLookup(m.text);
    if(domainLookup) {
      if(process.env.PUBLIC_LOOKUP_ENABLED!=='1') return tgSend(String(m.chat.id),'استعلامات النطاق مش مفعّلة دلوقتي.');
      return tgPublicLookup(m.chat,domainLookup,m.message_id);
    }
    const researchAsk=parseResearchCommand(m.text);
    if(researchAsk) return tgResearch(String(m.chat.id),researchAsk).catch(e=>console.error('tg research route',e.message));
    const multiAsk=parseMultiCommand(m.text);
    if(multiAsk) return multiSearchReport(String(m.chat.id),multiAsk).catch(e=>{console.error('tg multi route',e.message); return tgSend(String(m.chat.id),'مشكلة في البحث المتعدد: '+String(e.message).slice(0,150));});
    const jobAsk=parseJobCommand(m.text);
    if(jobAsk) return jobCreate(String(m.chat.id),jobAsk).then(id=>jobRun(id)).catch(e=>{console.error('tg job route',e.message); return tgSend(String(m.chat.id),'مشكلة في المهمة: '+String(e.message).slice(0,150));});
    const jobSt=String(m.text||'').trim().match(/^\/jobstatus\s+([A-Za-z0-9]{4,})$/i);
    if(jobSt) return jobStatusText(jobSt[1]).then(t=>tgSend(String(m.chat.id),t)).catch(e=>console.error('tg jobstatus',e.message));
    let mediaAtt = null;
    if (bestPhoto) mediaAtt = await tgDownloadFile(bestPhoto.file_id);
    else if (voiceFile) mediaAtt = await tgDownloadFile(voiceFile.file_id, voiceFile.mime_type || 'audio/ogg');
    else if (docFile) mediaAtt = await tgDownloadFile(docFile.file_id, docFile.mime_type);
    const cidS = String(m.chat.id);
    const said = (typeof m.text === 'string' ? m.text : '').trim();
    const actEarly = TG_ACTIONS[said] || tgMatchAction(said);
    if (actEarly) return tgAction(cidS, actEarly);
    {
      const st = (await pool.query('SELECT pending, apk_path FROM tg_users WHERE chat_id=$1', [cidS])).rows[0] || {};
      let pend = st.pending || '';
      const apkFail = (tag) => (e) => { console.error(tag, cidS, e.message); return tgSend(cidS, 'حصلت مشكلة: ' + String(e.message).slice(0, 200)); };
      if (docAny && pend === 'putfile') {
        const dl = await tgDownloadFile(docAny.file_id, docAny.mime_type || 'application/octet-stream');
        const buf = dl && dl.data ? Buffer.from(dl.data, 'base64') : null;
        if (!buf) {
          await pool.query("UPDATE tg_users SET pending=NULL WHERE chat_id=$1", [cidS]);
          return tgSend(cidS, 'تعذر تحميل الملف (تأكد أنه أقل من 8 ميجابايت).');
        }
        const acc = await agentBridge.acceptFile(cidS, docAny.file_name || 'file.bin', buf);
        await pool.query("UPDATE tg_users SET pending=NULL WHERE chat_id=$1", [cidS]);
        if (acc.error) return tgSend(cidS, 'الوكيل مش متصل، الملف ماتبعتش.');
        return tgSend(cidS, 'استلمت ' + (docAny.file_name || 'الملف') + ' وحطيته في طابور الجهاز، هيتكتب جوه Instinct Workspace.');
      }
      if (apkDoc) {
        console.log('tg apk doc route', cidS, apkDoc.file_name || '', apkDoc.file_size || 0, apkDoc.mime_type || '');
        return handleApkUpload(cidS, apkDoc).catch(apkFail('apk upload'));
      }
      if (docAny && (pend === 'apk' || pend === 'apk_edit')) {
        if (pend === 'apk_edit' && /^image\//.test(docAny.mime_type || '')) {
          const iconAtt2 = await tgDownloadFile(docAny.file_id, docAny.mime_type);
          console.log('tg apk icon route', cidS, docAny.file_name || '', docAny.file_size || 0, docAny.mime_type || '');
          return handleApkEdit(cidS, (m.caption || '').trim() || 'الأيقونة', iconAtt2).catch(apkFail('apk icon'));
        }
        console.log('tg apk doc route state=' + pend, cidS, docAny.file_name || '', docAny.file_size || 0, docAny.mime_type || '');
        return handleApkUpload(cidS, docAny).catch(apkFail('apk upload'));
      }
      if (said && (pend === 'apk_edit' || (!pend && st.apk_path))) {
        const reason = apkProtectionReason(said);
        if (reason && apkWantsCode(said)) return apkRefuseCode(cidS, reason);
        const spec = apkParseEdits(said);
        if (spec.name || spec.pkg || spec.versionName || spec.versionCode || spec.stringFrom || (spec.icon && mediaAtt)) {
          return handleApkEdit(cidS, said, mediaAtt).catch(apkFail('apk edit'));
        }
        if (pend === 'apk_edit' && apkWantsCode(said) && !apkWantsUpload(said)) return apkRefuseCode(cidS, 'source_required');
        if (pend === 'apk_edit' && !apkWantsUpload(said)) {
          await pool.query("UPDATE tg_users SET pending=NULL WHERE chat_id=$1 AND pending='apk_edit'", [cidS]);
          console.log('tg apk edit exit-to-chat', cidS);
          pend = '';
        }
      }
      if (said && apkWantsUpload(said)) {
        console.log('tg apk intent', cidS);
        return tgAction(cidS, 'apk');
      }
      if (pend === 'apk' && said) {
        await pool.query('UPDATE tg_users SET pending=NULL WHERE chat_id=$1', [cidS]);
        console.log('tg apk upload exit-to-chat', cidS, said.slice(0, 50));
        pend = '';
      }
    }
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
  if (process.env.VERCEL) { await msgJob; res.sendStatus(200); }
});
async function setupTelegramWebhook(explicitBaseUrl) {
  const token = process.env.TELEGRAM_BOT_TOKEN || process.env.TG_TOKEN;
  if (!process.env.VERCEL && process.env.TG_POLLING === '1' && token) {
    const { startTelegramPolling } = require('./src/tg-polling');
    startTelegramPolling({
      token,
      secretToken: process.env.TG_WEBHOOK_SECRET || process.env.TG_SECRET || TG_SECRET,
      localPort: Number(process.env.PORT || 3000),
    });
    return;
  }
  const baseUrl = (explicitBaseUrl || process.env.TG_WEBHOOK_URL || process.env.RENDER_EXTERNAL_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL : '')).replace(/\/+$/, '');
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
app.post('/api/v2/telegram/ensure-webhook', async (req, res) => {
  try {
    await dbReady;
    const hostUrl = req.get('host') ? `https://${req.get('host')}` : '';
    await setupTelegramWebhook(hostUrl);
    res.json({ ok: true, hostUrl });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});
app.get('/healthz', (req, res) => res.send('ok ' + (process.env.RENDER_GIT_COMMIT || process.env.VERCEL_GIT_COMMIT_SHA || 'dev')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
if (!process.env.VERCEL) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => { console.log('up on', port, 'build', process.env.RENDER_GIT_COMMIT || 'dev'); });
  dbReady.then(() => setupTelegramWebhook()).then(() => resumePendingJobs()).catch(e => console.error('db init failed', e.message));
}
module.exports = app;
