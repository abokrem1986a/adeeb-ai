// Project store: projects, project_files, project_steps + file tools.
// State lives in Postgres so it survives restarts and new conversations.
module.exports = function registerProjects(pool) {
  const ready = pool.query(`
    CREATE TABLE IF NOT EXISTS projects (
      id SERIAL PRIMARY KEY, chat_id TEXT NOT NULL, name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active', created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now(),
      UNIQUE(chat_id, name));
    CREATE TABLE IF NOT EXISTS project_files (
      project_id INT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      path TEXT NOT NULL, content TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ DEFAULT now(),
      PRIMARY KEY(project_id, path));
    CREATE TABLE IF NOT EXISTS project_steps (
      id SERIAL PRIMARY KEY, project_id INT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'todo', note TEXT,
      created_at TIMESTAMPTZ DEFAULT now());
  `).catch(e => console.error('project tables', e.message));

  async function create(chatId, name) {
    await ready;
    const r = await pool.query('INSERT INTO projects(chat_id,name) VALUES($1,$2) ON CONFLICT(chat_id,name) DO UPDATE SET updated_at=now() RETURNING id,name', [String(chatId), String(name).slice(0, 80)]);
    return r.rows[0];
  }
  async function active(chatId) {
    await ready;
    const r = await pool.query('SELECT id,name,status FROM projects WHERE chat_id=$1 ORDER BY updated_at DESC LIMIT 1', [String(chatId)]);
    return r.rows[0] || null;
  }
  async function byName(chatId, name) {
    await ready;
    const r = await pool.query('SELECT id,name,status FROM projects WHERE chat_id=$1 AND name=$2 LIMIT 1', [String(chatId), String(name)]);
    return r.rows[0] || null;
  }
  async function touch(id) { await pool.query('UPDATE projects SET updated_at=now() WHERE id=$1', [id]); }
  async function write(pid, p, content) {
    await ready;
    const path = String(p).replace(/^\/+/, '').slice(0, 200);
    await pool.query('INSERT INTO project_files(project_id,path,content) VALUES($1,$2,$3) ON CONFLICT(project_id,path) DO UPDATE SET content=$3, updated_at=now()', [pid, path, String(content)]);
    await touch(pid);
    return path;
  }
  async function read(pid, p) {
    await ready;
    const r = await pool.query('SELECT path,content FROM project_files WHERE project_id=$1 AND path=$2', [pid, String(p).replace(/^\/+/, '')]);
    return r.rows[0] || null;
  }
  async function list(pid) {
    await ready;
    const r = await pool.query('SELECT path,length(content) AS size,updated_at FROM project_files WHERE project_id=$1 ORDER BY path', [pid]);
    return r.rows;
  }
  async function remove(pid, p) {
    await ready;
    const r = await pool.query('DELETE FROM project_files WHERE project_id=$1 AND path=$2', [pid, String(p).replace(/^\/+/, '')]);
    await touch(pid);
    return r.rowCount > 0;
  }
  async function addStep(pid, title) {
    await ready;
    const r = await pool.query('INSERT INTO project_steps(project_id,title) VALUES($1,$2) RETURNING id,title,status', [pid, String(title).slice(0, 200)]);
    await touch(pid);
    return r.rows[0];
  }
  async function doneStep(pid, id) {
    await ready;
    const r = await pool.query("UPDATE project_steps SET status='done' WHERE project_id=$1 AND id=$2 RETURNING id,title", [pid, Number(id)]);
    await touch(pid);
    return r.rows[0] || null;
  }
  async function steps(pid) {
    await ready;
    const r = await pool.query('SELECT id,title,status FROM project_steps WHERE project_id=$1 ORDER BY id', [pid]);
    return r.rows;
  }
  async function tree(pid) {
    const files = await list(pid);
    if (!files.length) return 'مفيش ملفات لسه.';
    return files.map(f => f.path + '  (' + f.size + ' حرف)').join('\n');
  }
  return { ready, create, active, byName, write, read, list, remove, addStep, doneStep, steps, tree };
};
