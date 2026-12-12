'use strict';

/**
 * Custom User Assistants Manager (scoped per chat_id).
 */
class CustomAssistantManager {
  constructor(pool = null) {
    this.pool = pool;
    this.mem = [];
    this.seq = 1;
    this.ready = pool ? this._initTable() : Promise.resolve();
  }

  async _initTable() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS adeeb_custom_assistants (
        id SERIAL PRIMARY KEY,
        chat_id TEXT NOT NULL,
        name TEXT NOT NULL,
        specialty TEXT NOT NULL DEFAULT 'general',
        instructions TEXT NOT NULL DEFAULT '',
        allowed_tools JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE(chat_id, name)
      );
    `);
  }

  async create(chatId, { name, specialty = 'general', instructions = '', allowedTools = [] }) {
    await this.ready;
    const chat = String(chatId);
    const cleanName = String(name || 'مساعد_مخصص').trim().slice(0, 80);

    if (!this.pool) {
      const item = { id: this.seq++, chat_id: chat, name: cleanName, specialty, instructions, allowed_tools: allowedTools };
      this.mem.push(item);
      return item;
    }

    const r = await this.pool.query(
      `INSERT INTO adeeb_custom_assistants (chat_id, name, specialty, instructions, allowed_tools)
       VALUES ($1,$2,$3,$4,$5::jsonb)
       ON CONFLICT (chat_id, name) DO UPDATE SET specialty=$3, instructions=$4, allowed_tools=$5::jsonb
       RETURNING *`,
      [chat, cleanName, specialty, instructions, JSON.stringify(allowedTools)]
    );
    return r.rows[0];
  }

  async list(chatId) {
    await this.ready;
    if (!this.pool) return this.mem.filter(x => x.chat_id === String(chatId));
    const r = await this.pool.query('SELECT * FROM adeeb_custom_assistants WHERE chat_id=$1 ORDER BY id DESC', [String(chatId)]);
    return r.rows;
  }
}

module.exports = { CustomAssistantManager };
