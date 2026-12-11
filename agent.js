// Local agent bridge: queue of tasks for a Windows/Linux agent, with approval gate.
const crypto = require('crypto');
module.exports = function registerAgent(app, deps) {
  const { pool, tgSend } = deps;
  const ready = pool.query(`
    CREATE TABLE IF NOT EXISTS agents (
      id SERIAL PRIMARY KEY, machine TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
      last_seen TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS agent_tasks (
      id SERIAL PRIMARY KEY, agent_id INT REFERENCES agents(id) ON DELETE CASCADE,
      chat_id TEXT NOT NULL, command TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'awaiting_approval',
      stdout TEXT, stderr TEXT, exit_code INT, created_at TIMESTAMPTZ DEFAULT now(),
      started_at TIMESTAMPTZ, finished_at TIMESTAMPTZ);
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

  async function register(machine, token) {
    await ready;
    const r = await pool.query('INSERT INTO agents(machine,token_hash) VALUES($1,$2) ON CONFLICT(token_hash) DO UPDATE SET machine=$1 RETURNING id,machine', [String(machine).slice(0,80), hash(token)]);
    return r.rows[0];
  }
  async function online() {
    await ready;
    const r = await pool.query("SELECT id,machine,last_seen FROM agents WHERE last_seen > now() - interval '45 seconds' ORDER BY last_seen DESC LIMIT 1");
    return r.rows[0] || null;
  }
  async function queue(chatId, command, needApproval) {
    await ready;
    const a = await online();
    if (!a) return { error: 'offline' };
    const st = needApproval ? 'awaiting_approval' : 'queued';
    const r = await pool.query('INSERT INTO agent_tasks(agent_id,chat_id,command,status) VALUES($1,$2,$3,$4) RETURNING id,command,status', [a.id, String(chatId), String(command).slice(0,2000), st]);
    return r.rows[0];
  }
  async function approve(id) {
    await ready;
    const r = await pool.query("UPDATE agent_tasks SET status='queued' WHERE id=$1 AND status='awaiting_approval' RETURNING id,command", [Number(id)]);
    return r.rows[0] || null;
  }
  async function stopAll(chatId) {
    await ready;
    const r = await pool.query("UPDATE agent_tasks SET status='stopped', finished_at=now() WHERE chat_id=$1 AND status IN ('queued','running') RETURNING id", [String(chatId)]);
    return r.rowCount;
  }
  async function pending(id) {
    await ready;
    const r = await pool.query("SELECT id,chat_id,command FROM agent_tasks WHERE id=$1 AND status IN ('queued','running')", [Number(id)]);
    return r.rows[0] || null;
  }

  app.post('/api/agent/poll', async (req, res) => {
    const a = await auth(req); if (!a) return res.status(401).json({ error: 'bad token' });
    await ready;
    const r = await pool.query("UPDATE agent_tasks SET status='running', started_at=now() WHERE id=(SELECT id FROM agent_tasks WHERE agent_id=$1 AND status='queued' ORDER BY id LIMIT 1) RETURNING id,chat_id,command", [a.id]);
    res.json({ task: r.rows[0] || null });
  });
  app.post('/api/agent/result', async (req, res) => {
    const a = await auth(req); if (!a) return res.status(401).json({ error: 'bad token' });
    const { id, stdout, stderr, exit_code } = req.body || {};
    const r = await pool.query("UPDATE agent_tasks SET status='done', stdout=$2, stderr=$3, exit_code=$4, finished_at=now() WHERE id=$1 AND agent_id=$5 RETURNING chat_id,command", [Number(id), String(stdout || '').slice(0, 8000), String(stderr || '').slice(0, 8000), Number(exit_code || 0), a.id]);
    if (!r.rows.length) return res.json({ ok: false });
    const t = r.rows[0];
    const body = 'الأمر: ' + t.command + '\nالنتيجة: ' + (Number(exit_code) === 0 ? 'نجح' : 'فشل (' + exit_code + ')') + '\n\n' + (String(stdout || '').slice(0, 1500) || '(مفيش مخرج)') + (String(stderr || '').trim() ? '\n\nأخطاء:\n' + String(stderr).slice(0, 800) : '');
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
  return { ready, register, online, queue, approve, stopAll, pending };
};
