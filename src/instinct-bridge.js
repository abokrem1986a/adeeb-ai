'use strict';
const crypto = require('crypto');
const { scrubSecrets } = require('./security');

const HEARTBEAT_TTL_MS = 45 * 1000;

/**
 * Secure Instinct Device & Heartbeat Bridge.
 * Zero cross-tenant fallback: a chatId can ONLY access devices explicitly bound to it.
 */
class InstinctBridge {
  constructor(pool = null, taskManager = null) {
    this.pool = pool;
    this.tasks = taskManager;
    this.devices = new Map();
    this.files = new Map();
    this.ready = pool ? this._initTables() : Promise.resolve();
  }

  async _initTables() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS instinct_devices (
        device_id TEXT PRIMARY KEY,
        owner_chat_id TEXT NOT NULL,
        device_name TEXT NOT NULL DEFAULT 'Windows-PC',
        os_version TEXT DEFAULT '',
        agent_version TEXT DEFAULT '',
        token_hash TEXT NOT NULL,
        last_heartbeat TIMESTAMPTZ,
        system_info JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_instinct_owner ON instinct_devices(owner_chat_id);
      CREATE TABLE IF NOT EXISTS instinct_files (
        id SERIAL PRIMARY KEY,
        chat_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        task_id INT,
        filename TEXT NOT NULL,
        mime TEXT NOT NULL DEFAULT 'application/octet-stream',
        size_bytes INT NOT NULL,
        sha256 TEXT NOT NULL,
        data BYTEA NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
  }

  static hashToken(token) {
    return crypto.createHash('sha256').update(String(token || '')).digest('hex');
  }

  async registerDevice({ ownerChatId, deviceName = 'Windows-PC' }) {
    await this.ready;
    const deviceId = 'DEV-' + crypto.randomBytes(4).toString('hex').toUpperCase();
    const rawToken = 'inst_' + crypto.randomBytes(24).toString('hex');
    const tokenHash = InstinctBridge.hashToken(rawToken);
    const owner = String(ownerChatId);

    if (!this.pool) {
      this.devices.set(deviceId, {
        device_id: deviceId,
        owner_chat_id: owner,
        device_name: deviceName,
        os_version: '',
        agent_version: '',
        token_hash: tokenHash,
        last_heartbeat: null,
        system_info: {},
      });
      return { deviceId, rawToken, ownerChatId: owner };
    }

    await this.pool.query(
      `INSERT INTO instinct_devices (device_id, owner_chat_id, device_name, token_hash)
       VALUES ($1,$2,$3,$4)`,
      [deviceId, owner, deviceName, tokenHash]
    );
    return { deviceId, rawToken, ownerChatId: owner };
  }

  async authenticateDevice(rawToken) {
    await this.ready;
    if (!rawToken || typeof rawToken !== 'string') return null;
    const hash = InstinctBridge.hashToken(rawToken);

    if (!this.pool) {
      for (const dev of this.devices.values()) {
        if (dev.token_hash === hash) return dev;
      }
      return null;
    }

    const r = await this.pool.query('SELECT * FROM instinct_devices WHERE token_hash=$1 LIMIT 1', [hash]);
    return r.rows[0] || null;
  }

  async recordHeartbeat(deviceId, { deviceName, osVersion, agentVersion, systemInfo = {} }) {
    await this.ready;
    const now = new Date();
    if (!this.pool) {
      const dev = this.devices.get(deviceId);
      if (!dev) return null;
      dev.last_heartbeat = now.toISOString();
      if (deviceName) dev.device_name = deviceName;
      if (osVersion) dev.os_version = osVersion;
      if (agentVersion) dev.agent_version = agentVersion;
      dev.system_info = systemInfo;
      return dev;
    }

    const r = await this.pool.query(
      `UPDATE instinct_devices
       SET last_heartbeat=now(),
           device_name=COALESCE(NULLIF($2,''), device_name),
           os_version=COALESCE(NULLIF($3,''), os_version),
           agent_version=COALESCE(NULLIF($4,''), agent_version),
           system_info=$5::jsonb
       WHERE device_id=$1
       RETURNING *`,
      [deviceId, deviceName || '', osVersion || '', agentVersion || '', JSON.stringify(systemInfo)]
    );
    return r.rows[0] || null;
  }

  /**
   * Strictly scoped to ownerChatId — NEVER falls back to another user's PC!
   */
  async getDeviceStatus(ownerChatId) {
    await this.ready;
    const owner = String(ownerChatId);
    let dev = null;

    if (!this.pool) {
      for (const d of this.devices.values()) {
        if (d.owner_chat_id === owner) {
          if (!dev || new Date(d.last_heartbeat || 0) > new Date(dev.last_heartbeat || 0)) {
            dev = d;
          }
        }
      }
    } else {
      const r = await this.pool.query(
        'SELECT * FROM instinct_devices WHERE owner_chat_id=$1 ORDER BY last_heartbeat DESC NULLS LAST LIMIT 1',
        [owner]
      );
      dev = r.rows[0] || null;
    }

    if (!dev) {
      return { status: 'Disconnected', connected: false, reason: 'لا يوجد جهاز مسجل لهذا الحساب', device: null };
    }
    const lastMs = dev.last_heartbeat ? new Date(dev.last_heartbeat).getTime() : 0;
    const ageMs = Date.now() - lastMs;
    const connected = lastMs > 0 && ageMs <= HEARTBEAT_TTL_MS;

    return {
      status: connected ? 'Connected' : 'Disconnected',
      connected,
      heartbeatAgeSec: lastMs ? Math.round(ageMs / 1000) : null,
      device: {
        device_id: dev.device_id,
        device_name: dev.device_name,
        os_version: dev.os_version,
        agent_version: dev.agent_version,
        last_heartbeat: dev.last_heartbeat,
        system_info: dev.system_info,
      },
    };
  }

  async storeFile({ chatId, deviceId, taskId = null, filename, mime = 'application/octet-stream', buffer }) {
    await this.ready;
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new Error('محتوى الملف فارغ أو غير صالح (يجب أن يكون Buffer)');
    }
    if (buffer.length > 45 * 1024 * 1024) {
      throw new Error('حجم الملف يتجاوز الحد الأقصى (45 MB)');
    }
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const cleanName = scrubSecrets(String(filename || 'file.bin')).replace(/[\\/:*?"<>|]/g, '_').slice(0, 180);

    if (!this.pool) {
      const id = this.files.size + 1;
      const rec = { id, chat_id: String(chatId), device_id: deviceId, task_id: taskId, filename: cleanName, mime, size_bytes: buffer.length, sha256, data: buffer };
      this.files.set(id, rec);
      return { id, filename: cleanName, size_bytes: buffer.length, sha256 };
    }

    const r = await this.pool.query(
      `INSERT INTO instinct_files (chat_id, device_id, task_id, filename, mime, size_bytes, sha256, data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, filename, size_bytes, sha256`,
      [String(chatId), deviceId, taskId, cleanName, mime, buffer.length, sha256, buffer]
    );
    return r.rows[0];
  }

  async getFile(fileId, chatId) {
    await this.ready;
    if (!this.pool) {
      const f = this.files.get(Number(fileId));
      if (!f || String(f.chat_id) !== String(chatId)) return null;
      return f;
    }
    const r = await this.pool.query('SELECT * FROM instinct_files WHERE id=$1 AND chat_id=$2 LIMIT 1', [Number(fileId), String(chatId)]);
    return r.rows[0] || null;
  }
}

module.exports = { InstinctBridge, HEARTBEAT_TTL_MS };
