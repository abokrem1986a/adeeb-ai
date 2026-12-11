// Local agent bridge: queue of tasks for a Windows/Linux agent, with approval gate.
const crypto = require('crypto');
module.exports = function registerAgent(app, deps) {
  const { pool, tgSend } = deps;
  const cuStep = deps.cuStep;
  const ready = pool.query(`
    CREATE TABLE IF NOT EXISTS agents (
      id SERIAL PRIMARY KEY, machine TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
      last_seen TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS agent_tasks (
      id SERIAL PRIMARY KEY, agent_id INT REFERENCES agents(id) ON DELETE CASCADE,
      chat_id TEXT NOT NULL, command TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'awaiting_approval',
      source TEXT DEFAULT 'user',
      stdout TEXT, stderr TEXT, exit_code INT, created_at TIMESTAMPTZ DEFAULT now(),
      started_at TIMESTAMPTZ, finished_at TIMESTAMPTZ);
    ALTER TABLE agents ADD COLUMN IF NOT EXISTS owner_chat TEXT;
    ALTER TABLE agent_tasks ADD COLUMN IF NOT EXISTS approved BOOLEAN NOT NULL DEFAULT false;
    CREATE TABLE IF NOT EXISTS agent_files (
      id SERIAL PRIMARY KEY, agent_id INT REFERENCES agents(id) ON DELETE CASCADE,
      direction TEXT NOT NULL, name TEXT NOT NULL, mime TEXT, bytes BYTEA,
      created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS agent_asks (
      id SERIAL PRIMARY KEY, agent_id INT, chat_id TEXT, text TEXT, kind TEXT,
      status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS agent_reports (
      id SERIAL PRIMARY KEY, agent_id INT REFERENCES agents(id) ON DELETE CASCADE,
      machine TEXT, report TEXT NOT NULL, delivered BOOLEAN NOT NULL DEFAULT false,
      send_error TEXT, created_at TIMESTAMPTZ DEFAULT now());
  `).catch(e => console.error('agent tables', e.message));

  const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');
  const auth = async req => {
    const t = String(req.headers['x-agent-token'] || '');
    if (!t) return null;
    const r = await pool.query('SELECT id,machine FROM agents WHERE token_hash=$1', [hash(t)]);
    if (!r.rows.length) return null;
    await pool.query('UPDATE agents SET last_seen=now() WHERE id=$1', [r.rows[0].id]);
    return r.rows[0];
  };

  async function register(machine, token, chatId) {
    await ready;
    const r = await pool.query('INSERT INTO agents(machine,token_hash,owner_chat) VALUES($1,$2,$3) ON CONFLICT(token_hash) DO UPDATE SET machine=$1, owner_chat=COALESCE($3, agents.owner_chat) RETURNING id,machine', [String(machine).slice(0,80), hash(token), chatId ? String(chatId) : null]);
    if (chatId) await pool.query('UPDATE agents SET owner_chat=NULL WHERE owner_chat=$1 AND id<>$2', [String(chatId), r.rows[0].id]);
    return r.rows[0];
  }
  async function online(chatId) {
    await ready;
    if (chatId) {
      const b = await pool.query("SELECT id,machine,version,last_seen FROM agents WHERE owner_chat=$1 AND last_seen > now() - interval '45 seconds' ORDER BY last_seen DESC LIMIT 1", [String(chatId)]);
      if (b.rows[0]) return b.rows[0];
      const bound = await pool.query('SELECT id,machine,version,last_seen FROM agents WHERE owner_chat=$1 ORDER BY last_seen DESC NULLS LAST LIMIT 1', [String(chatId)]);
      if (bound.rows[0]) return bound.rows[0];
    }
    const r = await pool.query("SELECT id,machine,version,last_seen FROM agents WHERE last_seen > now() - interval '45 seconds' ORDER BY last_seen DESC LIMIT 1");
    return r.rows[0] || null;
  }
  async function list() {
    await ready;
    await pool.query('ALTER TABLE agents ADD COLUMN IF NOT EXISTS version TEXT');
    const r = await pool.query("SELECT id,machine,owner_chat,version,last_seen,(last_seen > now() - interval '45 seconds') AS connected FROM agents ORDER BY id");
    return r.rows;
  }
  async function remove(id) {
    await ready;
    const r = await pool.query('DELETE FROM agents WHERE id=$1 RETURNING id,machine', [Number(id)]);
    return r.rows[0] || null;
  }
  async function ownerChat(agentId) {
    try {
      const r = await pool.query('SELECT owner_chat FROM agents WHERE id=$1', [agentId]);
      if (r.rows[0] && r.rows[0].owner_chat) return String(r.rows[0].owner_chat);
      const t = await pool.query('SELECT chat_id FROM agent_tasks WHERE agent_id=$1 ORDER BY id DESC LIMIT 1', [agentId]);
      if (t.rows[0]) return String(t.rows[0].chat_id);
    } catch (e) { console.error('owner chat', e.message); }
    return process.env.OWNER_CHAT_ID ? String(process.env.OWNER_CHAT_ID) : null;
  }

  async function queue(chatId, command, needApproval, agentId, source) {
    await ready;
    let a;
    if (agentId) {
      const r = await pool.query('SELECT id,machine FROM agents WHERE id=$1', [Number(agentId)]);
      a = r.rows[0] || null;
    } else {
      a = await online(chatId);
    }
    if (!a) return { error: 'offline' };
    const st = needApproval ? 'awaiting_approval' : 'queued';
    try { await pool.query('ALTER TABLE agent_tasks ADD COLUMN IF NOT EXISTS source TEXT'); } catch (e) {}
    const r = await pool.query('INSERT INTO agent_tasks(agent_id,chat_id,command,status,source) VALUES($1,$2,$3,$4,$5) RETURNING id,command,status,source', [a.id, String(chatId), String(command).slice(0,2000), st, String(source || 'user').slice(0, 20)]);
    return r.rows[0];
  }
  async function approve(id) {
    await ready;
    const r = await pool.query("UPDATE agent_tasks SET status='queued', approved=true WHERE id=$1 AND status='awaiting_approval' RETURNING id,command", [Number(id)]);
    return r.rows[0] || null;
  }
  async function stopAll(chatId) {
    await ready;
    const r = await pool.query("UPDATE agent_tasks SET status='stopped', finished_at=now() WHERE chat_id=$1 AND status IN ('queued','running') RETURNING id", [String(chatId)]);
    return r.rowCount;
  }
  async function cancel(id) {
    await ready;
    const r = await pool.query("UPDATE agent_tasks SET status='canceled', finished_at=now() WHERE id=$1 AND status IN ('awaiting_approval','queued','running') RETURNING id,command", [Number(id)]);
    return r.rows[0] || null;
  }
  async function pending(id) {
    await ready;
    const r = await pool.query("SELECT id,chat_id,command FROM agent_tasks WHERE id=$1 AND status IN ('queued','running')", [Number(id)]);
    return r.rows[0] || null;
  }

  app.post('/api/agent/poll', async (req, res) => {
    const a = await auth(req); if (!a) return res.status(401).json({ error: 'bad token' });
    await ready;
    const r = await pool.query("UPDATE agent_tasks SET status='running', started_at=now() WHERE id=(SELECT id FROM agent_tasks WHERE agent_id=$1 AND status='queued' ORDER BY id LIMIT 1) RETURNING id,chat_id,command,approved", [a.id]);
    res.json({ task: r.rows[0] || null });
  });
  app.post('/api/agent/result', async (req, res) => {
    const a = await auth(req); if (!a) return res.status(401).json({ error: 'bad token' });
    const { id, stdout, stderr, exit_code, hostname } = req.body || {};
    const r = await pool.query("UPDATE agent_tasks SET status='done', stdout=$2, stderr=$3, exit_code=$4, finished_at=now() WHERE id=$1 AND agent_id=$5 RETURNING chat_id,command", [Number(id), String(stdout || '').slice(0, 8000), String(stderr || '').slice(0, 8000), Number(exit_code || 0), a.id]);
    if (!r.rows.length) return res.json({ ok: false });
    const t = r.rows[0];
    const body = 'الأمر: ' + t.command + '\nالجهاز: ' + String(hostname || a.machine || 'غير معروف').slice(0, 60) + '\nالنتيجة: ' + (Number(exit_code) === 0 ? 'نجح' : 'فشل (' + exit_code + ')') + '\n\n' + (String(stdout || '').slice(0, 1500) || '(مفيش مخرج)') + (String(stderr || '').trim() ? '\n\nأخطاء:\n' + String(stderr).slice(0, 800) : '');
    try {
      await pool.query("INSERT INTO tg_messages(chat_id,role,content) VALUES($1,'assistant',$2)", [String(t.chat_id), body]);
    } catch (e) { console.error('agent result store', e.message); }
    try { await tgSend(t.chat_id, body); }
    catch (e) {
      console.error('agent result send failed', e.message);
      try { await pool.query("INSERT INTO tg_messages(chat_id,role,content) VALUES($1,'assistant',$2)", [String(t.chat_id), '(الإرسال لتليجرام فشل: ' + String(e.message || e).slice(0, 120) + ')']); } catch (e2) {}
    }
    res.json({ ok: true, stored: true });
  });
  // vision step for computer use: the model looks at a screenshot and picks one action
  app.post('/api/agent/cu-step', async (req, res) => {
    const a = await auth(req); if (!a) return res.status(401).json({ error: 'bad token' });
    if (typeof cuStep !== 'function') return res.json({ error: 'cu not configured on server' });
    try {
      const out = await cuStep(req.body || {});
      return res.json(out);
    } catch (e) {
      console.error('cu-step', e && e.message);
      return res.json({ error: String((e && e.message) || e).slice(0, 200) });
    }
  });
  // mid-run approval: send buttons to the owner chat, agent polls the answer
  app.post('/api/agent/confirm', async (req, res) => {
    const a = await auth(req); if (!a) return res.status(401).json({ error: 'bad token' });
    await ready;
    const text = String((req.body && req.body.text) || '').slice(0, 900);
    if (!text) return res.status(400).json({ error: 'empty' });
    const chatId = await ownerChat(a.id);
    if (!chatId) return res.status(409).json({ error: 'no owner chat' });
    const ins = await pool.query("INSERT INTO agent_asks(agent_id,chat_id,text,kind) VALUES($1,$2,$3,$4) RETURNING id", [a.id, chatId, text, String((req.body && req.body.kind) || 'cu').slice(0, 20)]);
    const id = ins.rows[0].id;
    try {
      await tgSend(chatId, '⚠️ ' + text, { reply_markup: { inline_keyboard: [[{ text: '✅ موافق', callback_data: 'cuok:' + id }, { text: '❌ لأ', callback_data: 'cuno:' + id }]] } });
    } catch (e) {
      return res.status(500).json({ error: String((e && e.message) || e).slice(0, 120), id });
    }
    return res.json({ ok: true, id });
  });
  app.get('/api/agent/confirm', async (req, res) => {
    const a = await auth(req); if (!a) return res.status(401).json({ error: 'bad token' });
    await ready;
    const r = await pool.query('SELECT id,status FROM agent_asks WHERE id=$1 AND agent_id=$2', [Number(req.query.id), a.id]);
    return res.json(r.rows[0] || { status: 'unknown' });
  });
  async function decideAsk(id, yes) {
    await ready;
    const r = await pool.query("UPDATE agent_asks SET status=$2 WHERE id=$1 AND status='pending' RETURNING id,chat_id", [Number(id), yes ? 'yes' : 'no']);
    return r.rows[0] || null;
  }

  app.post('/admin/agent-publish', async (req, res) => {
    const want = process.env.ADMIN_TOKEN || '';
    if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
    const b64 = String((req.body && req.body.content_base64) || '');
    const version = String((req.body && req.body.version) || '').slice(0, 40);
    const notes = String((req.body && req.body.notes) || '').slice(0, 400);
    if (!b64 || !version) return res.status(400).json({ error: 'bad input' });
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length || buf.length > 5 * 1024 * 1024) return res.status(400).json({ error: 'bad size' });
    await ready;
    await pool.query('CREATE TABLE IF NOT EXISTS agent_release (id SERIAL PRIMARY KEY, version TEXT NOT NULL, sha256 TEXT NOT NULL, bytes BYTEA NOT NULL, notes TEXT, created_at TIMESTAMPTZ DEFAULT now())');
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    const r = await pool.query('INSERT INTO agent_release(version,sha256,bytes,notes) VALUES($1,$2,$3,$4) RETURNING id', [version, sha, buf, notes]);
    return res.json({ ok: true, id: r.rows[0].id, version, sha256: sha, size: buf.length });
  });
  app.get('/api/agent/version', async (req, res) => {
    try {
      await ready;
      await pool.query('CREATE TABLE IF NOT EXISTS agent_release (id SERIAL PRIMARY KEY, version TEXT NOT NULL, sha256 TEXT NOT NULL, bytes BYTEA NOT NULL, notes TEXT, created_at TIMESTAMPTZ DEFAULT now())');
      const r = await pool.query('SELECT version,sha256,notes,created_at FROM agent_release ORDER BY id DESC LIMIT 1');
      if (!r.rows.length) return res.json({ version: null });
      const row = r.rows[0];
      return res.json({ version: row.version, sha256: row.sha256, notes: row.notes, url: '/api/agent/download', at: row.created_at });
    } catch (e) { return res.status(500).json({ error: String(e.message || e).slice(0, 160) }); }
  });
  app.get('/api/agent/download', async (req, res) => {
    const a = await auth(req); if (!a) return res.status(401).json({ error: 'bad token' });
    const r = await pool.query('SELECT bytes FROM agent_release ORDER BY id DESC LIMIT 1');
    if (!r.rows.length) return res.status(404).json({ error: 'none' });
    res.setHeader('content-type', 'application/javascript; charset=utf-8');
    return res.send(Buffer.from(r.rows[0].bytes));
  });
  app.post('/api/agent/heartbeat', async (req, res) => {
    const a = await auth(req); if (!a) return res.status(401).json({ error: 'bad token' });
    const v = String((req.body && req.body.version) || '').slice(0, 40);
    try { await pool.query('ALTER TABLE agents ADD COLUMN IF NOT EXISTS version TEXT'); await pool.query('UPDATE agents SET version=$2 WHERE id=$1', [a.id, v]); } catch (e) {}
    return res.json({ ok: true, version: v });
  });
  app.post('/api/agent/report', async (req, res) => {
    const a = await auth(req); if (!a) return res.status(401).json({ error: 'bad token' });
    await ready;
    const text = String((req.body || {}).report || '').slice(0, 4000);
    if (!text.trim()) return res.status(400).json({ error: 'empty report' });
    const chatId = await ownerChat(a.id);
    const ins = await pool.query('INSERT INTO agent_reports(agent_id,machine,report) VALUES($1,$2,$3) RETURNING id', [a.id, a.machine, text]);
    if (!chatId) {
      await pool.query('UPDATE agent_reports SET send_error=$2 WHERE id=$1', [ins.rows[0].id, 'no owner chat known']);
      return res.json({ ok: true, stored: true, delivered: false, reason: 'no owner chat' });
    }
    const body = '🖥️ تقرير الجهاز — ' + a.machine + '\n\n' + text;
    try { await pool.query("INSERT INTO tg_messages(chat_id,role,content) VALUES($1,'assistant',$2)", [chatId, body]); }
    catch (e) { console.error('agent report store', e.message); }
    try {
      await tgSend(chatId, body);
      await pool.query('UPDATE agent_reports SET delivered=true WHERE id=$1', [ins.rows[0].id]);
      return res.json({ ok: true, stored: true, delivered: true, report_id: ins.rows[0].id, chat_id: chatId });
    } catch (e) {
      const msg = String(e.message || e).slice(0, 160);
      console.error('agent report send failed', msg);
      await pool.query('UPDATE agent_reports SET send_error=$2 WHERE id=$1', [ins.rows[0].id, msg]);
      try { await pool.query("INSERT INTO tg_messages(chat_id,role,content) VALUES($1,'assistant',$2)", [chatId, '(إرسال تقرير الجهاز لتليجرام فشل: ' + msg.slice(0, 120) + ')']); } catch (e2) {}
      return res.json({ ok: true, stored: true, delivered: false, error: msg });
    }
  });
  async function tgSendFile(chatId, buf, name, caption) {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token) throw new Error('no bot token');
    const fd = new FormData();
    fd.append('chat_id', String(chatId));
    if (caption) fd.append('caption', String(caption).slice(0, 900));
    const isImg = /\.(jpe?g|png)$/i.test(String(name || ''));
    fd.append(isImg ? 'photo' : 'document', new Blob([buf]), String(name || 'file.bin').slice(0, 120));
    const api = isImg ? 'sendPhoto' : 'sendDocument';
    const r = await fetch('https://api.telegram.org/bot' + token + '/' + api, { method: 'POST', body: fd });
    if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error(api + ' ' + r.status + ' ' + t.slice(0, 120)); }
  }

  // agent -> chat: a file produced on the machine
  app.post('/api/agent/file', async (req, res) => {
    const a = await auth(req); if (!a) return res.status(401).json({ error: 'bad token' });
    await ready;
    const { name, content_base64, caption } = req.body || {};
    if (!content_base64) return res.status(400).json({ error: 'no content' });
    const buf = Buffer.from(String(content_base64), 'base64');
    if (!buf.length) return res.status(400).json({ error: 'empty file' });
    if (buf.length > 45 * 1024 * 1024) return res.status(413).json({ error: 'too big' });
    const chatId = await ownerChat(a.id);
    const ins = await pool.query("INSERT INTO agent_files(agent_id,direction,name,bytes) VALUES($1,'out',$2,$3) RETURNING id", [a.id, String(name || 'file.bin').slice(0, 120), buf]);
    if (!chatId) return res.json({ ok: true, stored: true, delivered: false, reason: 'no owner chat' });
    try { await tgSendFile(chatId, buf, name, caption); }
    catch (e) {
      console.error('agent file send failed', e.message);
      try { await pool.query("INSERT INTO tg_messages(chat_id,role,content) VALUES($1,'assistant',$2)", [chatId, '(إرسال الملف ' + String(name || '') + ' فشل: ' + String(e.message || e).slice(0, 120) + ')']); } catch (e2) {}
      return res.json({ ok: true, stored: true, delivered: false, error: String(e.message || e).slice(0, 160) });
    }
    try { await pool.query("INSERT INTO tg_messages(chat_id,role,content) VALUES($1,'assistant',$2)", [chatId, '📎 ملف من الجهاز: ' + String(name || '')]); } catch (e) {}
    res.json({ ok: true, stored: true, delivered: true, file_id: ins.rows[0].id });
  });

  // chat -> agent: hand a file to the machine
  async function acceptFile(chatId, name, buf, agentId) {
    await ready;
    let a;
    if (agentId) {
      const r = await pool.query('SELECT id,machine FROM agents WHERE id=$1', [Number(agentId)]);
      a = r.rows[0] || null;
    } else {
      a = await online(chatId);
    }
    if (!a) return { error: 'offline' };
    const ins = await pool.query("INSERT INTO agent_files(agent_id,direction,name,bytes) VALUES($1,'in',$2,$3) RETURNING id", [a.id, String(name || 'file.bin').slice(0, 120), buf]);
    const q = await queue(chatId, '@putfile ' + ins.rows[0].id + ' ' + String(name || 'file.bin').slice(0, 120), false, a.id);
    return { ok: true, id: ins.rows[0].id, task: q.id };
  }

  app.get('/admin/agent-file', async (req, res) => {
    const want = process.env.ADMIN_TOKEN || '';
    if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
    await ready;
    const r = await pool.query("SELECT id,name,bytes FROM agent_files WHERE direction='out' ORDER BY id DESC LIMIT 1");
    if (!r.rows.length) return res.sendStatus(404);
    res.setHeader('content-type', 'application/octet-stream');
    res.setHeader('x-file-name', encodeURIComponent(String(r.rows[0].name || 'file')));
    return res.send(Buffer.from(r.rows[0].bytes));
  });
  app.post('/admin/agent-bundle', async (req, res) => {
    const want = process.env.ADMIN_TOKEN || '';
    if (!want || (req.headers['x-admin-token'] || '') !== want) return res.sendStatus(403);
    const b64 = String((req.body && req.body.content_base64) || '');
    if (!b64) return res.status(400).json({ error: 'no content' });
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length) return res.status(400).json({ error: 'empty' });
    await ready;
    await pool.query('CREATE TABLE IF NOT EXISTS agent_bundle (id SERIAL PRIMARY KEY, sha256 TEXT NOT NULL, bytes BYTEA NOT NULL, created_at TIMESTAMPTZ DEFAULT now())');
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    const r = await pool.query('INSERT INTO agent_bundle(sha256,bytes) VALUES($1,$2) RETURNING id', [sha, buf]);
    return res.json({ ok: true, id: r.rows[0].id, sha256: sha, size: buf.length });
  });
  app.get('/api/agent/bundle', async (req, res) => {
    const a = await auth(req); if (!a) return res.status(401).json({ error: 'bad token' });
    await ready;
    const r = await pool.query('SELECT bytes,sha256 FROM agent_bundle ORDER BY id DESC LIMIT 1');
    if (!r.rows.length) return res.status(404).json({ error: 'no bundle' });
    res.setHeader('x-bundle-sha256', String(r.rows[0].sha256 || ''));
    return res.send(Buffer.from(r.rows[0].bytes));
  });
  app.post('/api/agent/file-chunk', async (req, res) => {
    const a = await auth(req); if (!a) return res.status(401).json({ error: 'bad token' });
    await ready;
    const b = req.body || {};
    const id = String(b.id || '').slice(0, 40);
    const idx = Number(b.index);
    const total = Number(b.total);
    const b64 = String(b.content_base64 || '');
    if (!id || !b64 || !(idx >= 0) || !(total > 0)) return res.status(400).json({ error: 'bad input' });
    await pool.query('CREATE TABLE IF NOT EXISTS agent_chunks (id TEXT, agent_id INT, idx INT, name TEXT, bytes BYTEA, PRIMARY KEY (id, idx))');
    await pool.query('INSERT INTO agent_chunks(id,agent_id,idx,name,bytes) VALUES($1,$2,$3,$4,$5) ON CONFLICT (id,idx) DO UPDATE SET bytes=EXCLUDED.bytes', [id, a.id, idx, String(b.name || 'file.bin').slice(0, 120), Buffer.from(b64, 'base64')]);
    return res.json({ ok: true, id: id, index: idx, total: total });
  });
  app.post('/api/agent/file-done', async (req, res) => {
    const a = await auth(req); if (!a) return res.status(401).json({ error: 'bad token' });
    await ready;
    const b = req.body || {};
    const id = String(b.id || '').slice(0, 40);
    const total = Number(b.total) || 0;
    const r = await pool.query('SELECT idx,bytes FROM agent_chunks WHERE id=$1 AND agent_id=$2 ORDER BY idx', [id, a.id]);
    if (!r.rows.length) return res.status(404).json({ error: 'no chunks' });
    if (total && r.rows.length !== total) return res.status(400).json({ error: 'missing chunks', have: r.rows.length, want: total });
    const buf = Buffer.concat(r.rows.map(x => Buffer.from(x.bytes)));
    await pool.query('DELETE FROM agent_chunks WHERE id=$1 AND agent_id=$2', [id, a.id]);
    const name = String(b.name || 'file.bin').slice(0, 120);
    await pool.query("INSERT INTO agent_files(agent_id,direction,name,bytes) VALUES($1,'out',$2,$3)", [a.id, name, buf]);
    const chatId = await ownerChat(a.id);
    if (!chatId) return res.json({ ok: true, stored: true, delivered: false, reason: 'no owner chat' });
    try { await tgSendFile(chatId, buf, name, 'من الجهاز: ' + name); }
    catch (e) { return res.json({ ok: true, stored: true, delivered: false, error: String((e && e.message) || e).slice(0, 160) }); }
    return res.json({ ok: true, stored: true, delivered: true, name: name, bytes: buf.length });
  });
  // ---------- External API for ChatGPT Actions (Bearer EXT_API_TOKEN) ----------
  function extGuard(req, res) {
    const want = process.env.EXT_API_TOKEN || '';
    if (!want) { res.status(503).json({ error: 'external api not configured' }); return false; }
    if (String(req.headers.authorization || '') !== 'Bearer ' + want) { res.status(401).json({ error: 'unauthorized' }); return false; }
    return true;
  }
  const EXT_DANGER = /\b(rm|rmdir|rd|del|erase|remove-item|format|shutdown|stop-computer|restart-computer|reg\s+(add|delete)|net\s+user|icacls|takeown|wsl|invoke-expression|iex|pip\s+install|npm\s+i|npm\s+install|apt|choco|winget)\b/i;

  async function extAgent() {
    await ready;
    const r = await pool.query("SELECT id,machine,version,last_seen,owner_chat,(last_seen > now() - interval '45 seconds') AS fresh FROM agents ORDER BY last_seen DESC NULLS LAST LIMIT 1");
    return r.rows[0] || null;
  }

  app.get('/ext/v1/agent', async (req, res) => {
    if (!extGuard(req, res)) return;
    const a = await extAgent();
    if (!a) return res.json({ connected: false, machine: null, version: null, last_seen: null });
    return res.json({ connected: Boolean(a.fresh), machine: a.machine, version: a.version || null, last_seen: a.last_seen, age_seconds: a.last_seen ? Math.round((Date.now() - new Date(a.last_seen).getTime()) / 1000) : null });
  });

  app.post('/ext/v1/tasks', async (req, res) => {
    if (!extGuard(req, res)) return;
    const command = String((req.body && req.body.command) || '').trim().slice(0, 2000);
    if (!command) return res.status(400).json({ error: 'command is required' });
    const a = await extAgent();
    if (!a || !a.fresh) return res.status(409).json({ error: 'agent offline', connected: false });
    const need = EXT_DANGER.test(command) || Boolean(req.body && req.body.need_approval);
    const q = await queue(a.owner_chat || '', command, need, a.id, 'ext');
    if (q && q.error === 'offline') return res.status(409).json({ error: 'agent offline', connected: false });
    return res.status(202).json({ id: q.id, status: q.status, needs_approval: q.status === 'awaiting_approval', agent: a.machine });
  });

  app.get('/ext/v1/tasks', async (req, res) => {
    if (!extGuard(req, res)) return;
    await ready;
    const n = Math.min(Number(req.query.limit) || 10, 50);
    const r = await pool.query('SELECT id,status,command,exit_code,created_at,finished_at FROM agent_tasks ORDER BY id DESC LIMIT ' + String(n));
    return res.json({ tasks: r.rows });
  });

  app.get('/ext/v1/tasks/:id', async (req, res) => {
    if (!extGuard(req, res)) return;
    await ready;
    const r = await pool.query('SELECT id,status,command,stdout,stderr,exit_code,created_at,started_at,finished_at FROM agent_tasks WHERE id=' + String(Number(req.params.id) || 0));
    if (!r.rows.length) return res.status(404).json({ error: 'not found' });
    const t = r.rows[0];
    return res.json({ id: t.id, status: t.status, command: t.command, exit_code: t.exit_code, stdout: t.stdout || '', stderr: t.stderr || '', created_at: t.created_at, started_at: t.started_at, finished_at: t.finished_at });
  });

  app.get('/ext/v1/files/:id', async (req, res) => {
    if (!extGuard(req, res)) return;
    await ready;
    const r = await pool.query('SELECT id,name,bytes,created_at FROM agent_files WHERE id=' + String(Number(req.params.id) || 0));
    if (!r.rows.length) return res.status(404).json({ error: 'not found' });
    const f = r.rows[0];
    const buf = Buffer.from(f.bytes);
    return res.json({ id: f.id, name: f.name, size: buf.length, created_at: f.created_at, content_base64: buf.toString('base64').slice(0, 400000) });
  });

  app.get('/api/agent/filedata', async (req, res) => {
    const a = await auth(req); if (!a) return res.status(401).json({ error: 'bad token' });
    const r = await pool.query("SELECT id,name,bytes FROM agent_files WHERE id=$1 AND agent_id=$2 AND direction='in'", [Number(req.query.id), a.id]);
    if (!r.rows.length) return res.status(404).json({ error: 'not found' });
    res.json({ name: r.rows[0].name, content_base64: Buffer.from(r.rows[0].bytes).toString('base64') });
  });

  return { ready, register, online, queue, approve, stopAll, pending, ownerChat, acceptFile, cancel, list, remove, decideAsk };
};
