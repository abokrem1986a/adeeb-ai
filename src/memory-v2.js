'use strict';
const { scrubSecrets } = require('./security');

/**
 * 6-Level User-Isolated Memory System:
 * 1. conversation  2. personal  3. project  4. long_term  5. procedural  6. error_lesson
 */
const MEMORY_TYPES = new Set([
  'conversation',
  'personal',
  'project',
  'long_term',
  'procedural',
  'error_lesson',
]);

class MemoryManager {
  constructor(pool = null) {
    this.pool = pool;
    this.memStore = [];
    this.seq = 1;
    this.ready = pool ? this._initTable() : Promise.resolve();
  }

  async _initTable() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS adeeb_memory_v2 (
        id SERIAL PRIMARY KEY,
        chat_id TEXT NOT NULL,
        memory_type TEXT NOT NULL,
        project_name TEXT DEFAULT '',
        key_label TEXT NOT NULL,
        content TEXT NOT NULL,
        confirmed BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_adeeb_mem_v2_chat ON adeeb_memory_v2(chat_id, memory_type, updated_at DESC);
    `);
  }

  async save(chatId, { type = 'long_term', keyLabel, content, projectName = '', confirmed = true }) {
    await this.ready;
    if (!MEMORY_TYPES.has(type)) throw new Error(`نوع ذاكرة غير صالح: ${type}`);
    const chat = String(chatId);
    const cleanContent = scrubSecrets(String(content || '')).slice(0, 4000);
    const cleanKey = scrubSecrets(String(keyLabel || type)).slice(0, 120);

    if (!this.pool) {
      const row = {
        id: this.seq++,
        chat_id: chat,
        memory_type: type,
        project_name: String(projectName || ''),
        key_label: cleanKey,
        content: cleanContent,
        confirmed: Boolean(confirmed),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      this.memStore.push(row);
      return row;
    }

    const r = await this.pool.query(
      `INSERT INTO adeeb_memory_v2 (chat_id, memory_type, project_name, key_label, content, confirmed)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [chat, type, String(projectName || ''), cleanKey, cleanContent, Boolean(confirmed)]
    );
    return r.rows[0];
  }

  async search(chatId, query = '', type = null) {
    await this.ready;
    const chat = String(chatId);
    const q = String(query || '').trim().toLowerCase();

    if (!this.pool) {
      return this.memStore
        .filter(m => m.chat_id === chat && (!type || m.memory_type === type))
        .filter(m => !q || m.content.toLowerCase().includes(q) || m.key_label.toLowerCase().includes(q) || m.project_name.toLowerCase().includes(q))
        .sort((a, b) => b.id - a.id)
        .slice(0, 20);
    }

    const params = [chat];
    let sql = 'SELECT * FROM adeeb_memory_v2 WHERE chat_id=$1';
    if (type) {
      params.push(type);
      sql += ` AND memory_type=$${params.length}`;
    }
    if (q) {
      params.push(`%${q}%`);
      sql += ` AND (LOWER(content) LIKE $${params.length} OR LOWER(key_label) LIKE $${params.length} OR LOWER(project_name) LIKE $${params.length})`;
    }
    sql += ' ORDER BY updated_at DESC LIMIT 20';
    const r = await this.pool.query(sql, params);
    return r.rows;
  }

  async update(id, chatId, newContent) {
    await this.ready;
    const clean = scrubSecrets(String(newContent || '')).slice(0, 4000);
    if (!this.pool) {
      const m = this.memStore.find(x => x.id === Number(id) && x.chat_id === String(chatId));
      if (!m) return null;
      m.content = clean;
      m.updated_at = new Date().toISOString();
      return m;
    }
    const r = await this.pool.query(
      'UPDATE adeeb_memory_v2 SET content=$3, updated_at=now() WHERE id=$1 AND chat_id=$2 RETURNING *',
      [Number(id), String(chatId), clean]
    );
    return r.rows[0] || null;
  }

  async remove(id, chatId) {
    await this.ready;
    if (!this.pool) {
      const idx = this.memStore.findIndex(x => x.id === Number(id) && x.chat_id === String(chatId));
      if (idx === -1) return false;
      this.memStore.splice(idx, 1);
      return true;
    }
    const r = await this.pool.query('DELETE FROM adeeb_memory_v2 WHERE id=$1 AND chat_id=$2', [Number(id), String(chatId)]);
    return r.rowCount > 0;
  }
}

module.exports = { MemoryManager, MEMORY_TYPES };
