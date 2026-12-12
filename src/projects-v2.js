'use strict';

/**
 * Per-user isolated Project Manager (Postgres or in-memory for tests).
 * Every query is strictly scoped by chat_id.
 */
class ProjectManager {
  constructor(pool = null) {
    this.pool = pool;
    this.memProjects = new Map();
    this.seq = 1;
    this.ready = pool ? this._initTables() : Promise.resolve();
  }

  async _initTables() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS adeeb_projects (
        id SERIAL PRIMARY KEY,
        chat_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        plan JSONB NOT NULL DEFAULT '[]'::jsonb,
        status TEXT NOT NULL DEFAULT 'active',
        changelog JSONB NOT NULL DEFAULT '[]'::jsonb,
        output_files JSONB NOT NULL DEFAULT '[]'::jsonb,
        delivery_report TEXT DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE(chat_id, name)
      );
      CREATE INDEX IF NOT EXISTS idx_adeeb_projects_chat ON adeeb_projects(chat_id, updated_at DESC);
    `);
  }

  async createProject(chatId, { name, description = '', plan = [] }) {
    await this.ready;
    const chat = String(chatId);
    const cleanName = String(name || 'مشروع_جديد').trim().slice(0, 80);

    if (!this.pool) {
      for (const p of this.memProjects.values()) {
        if (p.chat_id === chat && p.name === cleanName) {
          p.updated_at = new Date().toISOString();
          return p;
        }
      }
      const id = this.seq++;
      const proj = {
        id,
        chat_id: chat,
        name: cleanName,
        description,
        plan,
        status: 'active',
        changelog: [{ at: new Date().toISOString(), note: 'تم إنشاء المشروع' }],
        output_files: [],
        delivery_report: '',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      this.memProjects.set(id, proj);
      return proj;
    }

    const r = await this.pool.query(
      `INSERT INTO adeeb_projects (chat_id, name, description, plan, changelog)
       VALUES ($1,$2,$3,$4::jsonb,$5::jsonb)
       ON CONFLICT (chat_id, name) DO UPDATE SET updated_at=now()
       RETURNING *`,
      [chat, cleanName, description, JSON.stringify(plan), JSON.stringify([{ at: new Date().toISOString(), note: 'تم إنشاء المشروع' }])]
    );
    return r.rows[0];
  }

  async listProjects(chatId) {
    await this.ready;
    const chat = String(chatId);
    if (!this.pool) {
      return Array.from(this.memProjects.values())
        .filter(p => p.chat_id === chat)
        .sort((a, b) => (b.updated_at > a.updated_at ? 1 : -1));
    }
    const r = await this.pool.query('SELECT * FROM adeeb_projects WHERE chat_id=$1 ORDER BY updated_at DESC LIMIT 20', [chat]);
    return r.rows;
  }

  async addChangelog(projectId, chatId, note, outputFiles = []) {
    await this.ready;
    const chat = String(chatId);
    if (!this.pool) {
      const p = this.memProjects.get(Number(projectId));
      if (!p || p.chat_id !== chat) return null;
      p.changelog.push({ at: new Date().toISOString(), note });
      for (const f of outputFiles) {
        if (!p.output_files.includes(f)) p.output_files.push(f);
      }
      p.updated_at = new Date().toISOString();
      return p;
    }
    const r = await this.pool.query(
      `UPDATE adeeb_projects
       SET changelog = changelog || $3::jsonb,
           output_files = output_files || $4::jsonb,
           updated_at = now()
       WHERE id=$1 AND chat_id=$2
       RETURNING *`,
      [Number(projectId), chat, JSON.stringify([{ at: new Date().toISOString(), note }]), JSON.stringify(outputFiles)]
    );
    return r.rows[0] || null;
  }
}

module.exports = { ProjectManager };
