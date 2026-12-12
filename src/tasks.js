'use strict';
const crypto = require('crypto');
const { scrubSecrets } = require('./security');
const { classifyActionRisk } = require('./approvals');

const TASK_STATES = {
  WAITING: 'Waiting',
  RUNNING: 'Running',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  AWAITING_APPROVAL: 'Awaiting Approval',
};

/**
 * Full-lifecycle Task Manager backed by Postgres (or in-memory store for tests).
 */
class TaskManager {
  constructor(pool = null) {
    this.pool = pool;
    this.memoryTasks = new Map();
    this.seq = 1;
    this.ready = pool ? this._initTable() : Promise.resolve();
  }

  async _initTable() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS adeeb_tasks (
        id SERIAL PRIMARY KEY,
        task_uid TEXT UNIQUE NOT NULL,
        idempotency_key TEXT UNIQUE,
        chat_id TEXT NOT NULL,
        device_id TEXT,
        execution_target TEXT NOT NULL DEFAULT 'server',
        description TEXT NOT NULL,
        command_payload TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'Waiting',
        approval_status TEXT NOT NULL DEFAULT 'not_required',
        approval_reason TEXT,
        output TEXT DEFAULT '',
        error TEXT DEFAULT '',
        exit_code INT,
        result_files JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        started_at TIMESTAMPTZ,
        finished_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_adeeb_tasks_chat ON adeeb_tasks(chat_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_adeeb_tasks_status ON adeeb_tasks(status, device_id);
    `);
  }

  async createTask({
    chatId,
    deviceId = null,
    executionTarget = 'server',
    description,
    commandPayload = '',
    idempotencyKey = null,
    forceApproval = false,
  }) {
    await this.ready;
    const chat = String(chatId);
    const risk = classifyActionRisk(commandPayload || description, executionTarget);
    const needApproval = forceApproval || risk.needApproval;
    const status = needApproval ? TASK_STATES.AWAITING_APPROVAL : TASK_STATES.WAITING;
    const approvalStatus = needApproval ? 'pending' : 'not_required';
    const uid = 'TSK-' + crypto.randomBytes(4).toString('hex').toUpperCase();

    if (idempotencyKey) {
      const existing = await this.findByIdempotency(idempotencyKey);
      if (existing) return { task: existing, deduplicated: true };
    }

    if (!this.pool) {
      const id = this.seq++;
      const row = {
        id,
        task_uid: uid,
        idempotency_key: idempotencyKey,
        chat_id: chat,
        device_id: deviceId,
        execution_target: executionTarget,
        description: scrubSecrets(description),
        command_payload: commandPayload,
        status,
        approval_status: approvalStatus,
        approval_reason: needApproval ? risk.reason : null,
        output: '',
        error: '',
        exit_code: null,
        result_files: [],
        created_at: new Date().toISOString(),
        started_at: null,
        finished_at: null,
      };
      this.memoryTasks.set(id, row);
      return { task: row, deduplicated: false };
    }

    const r = await this.pool.query(
      `INSERT INTO adeeb_tasks
       (task_uid, idempotency_key, chat_id, device_id, execution_target, description, command_payload, status, approval_status, approval_reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [uid, idempotencyKey, chat, deviceId, executionTarget, scrubSecrets(description), commandPayload, status, approvalStatus, needApproval ? risk.reason : null]
    );
    return { task: r.rows[0], deduplicated: false };
  }

  async findByIdempotency(key) {
    if (!key) return null;
    if (!this.pool) {
      for (const t of this.memoryTasks.values()) {
        if (t.idempotency_key === key) return t;
      }
      return null;
    }
    const r = await this.pool.query('SELECT * FROM adeeb_tasks WHERE idempotency_key=$1 LIMIT 1', [key]);
    return r.rows[0] || null;
  }

  async getTask(taskId, chatId) {
    await this.ready;
    if (!this.pool) {
      const t = this.memoryTasks.get(Number(taskId));
      if (!t || String(t.chat_id) !== String(chatId)) return null;
      return t;
    }
    const r = await this.pool.query('SELECT * FROM adeeb_tasks WHERE id=$1 AND chat_id=$2 LIMIT 1', [Number(taskId), String(chatId)]);
    return r.rows[0] || null;
  }

  async approveTask(taskId, chatId, approved = true) {
    await this.ready;
    const task = await this.getTask(taskId, chatId);
    if (!task) return { ok: false, error: 'المهمة غير موجودة أو لا تملك صلاحيتها' };
    if (task.status !== TASK_STATES.AWAITING_APPROVAL) {
      return { ok: false, error: `المهمة ليست بانتظار الموافقة (الحالة الحالية: ${task.status})` };
    }
    const nextStatus = approved ? TASK_STATES.WAITING : TASK_STATES.FAILED;
    const nextApproval = approved ? 'approved' : 'rejected';
    const errMsg = approved ? '' : 'تم رفض المهمة من قِبل المستخدم';

    if (!this.pool) {
      task.status = nextStatus;
      task.approval_status = nextApproval;
      task.error = errMsg;
      if (!approved) task.finished_at = new Date().toISOString();
      return { ok: true, task };
    }

    const r = await this.pool.query(
      `UPDATE adeeb_tasks
       SET status=$3, approval_status=$4, error=$5, finished_at=CASE WHEN $3='Failed' THEN now() ELSE finished_at END
       WHERE id=$1 AND chat_id=$2
       RETURNING *`,
      [Number(taskId), String(chatId), nextStatus, nextApproval, errMsg]
    );
    return { ok: true, task: r.rows[0] };
  }

  async claimNextForDevice(deviceId) {
    await this.ready;
    if (!this.pool) {
      for (const t of this.memoryTasks.values()) {
        if (t.execution_target === 'local_agent' && t.device_id === deviceId && t.status === TASK_STATES.WAITING) {
          t.status = TASK_STATES.RUNNING;
          t.started_at = new Date().toISOString();
          return t;
        }
      }
      return null;
    }
    const r = await this.pool.query(
      `UPDATE adeeb_tasks
       SET status='Running', started_at=now()
       WHERE id = (
         SELECT id FROM adeeb_tasks
         WHERE execution_target='local_agent' AND device_id=$1 AND status='Waiting'
         ORDER BY created_at ASC LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING *`,
      [deviceId]
    );
    return r.rows[0] || null;
  }

  async completeTask(taskId, { exitCode, output = '', error = '', resultFiles = [] }) {
    await this.ready;
    const code = Number.isFinite(Number(exitCode)) ? Number(exitCode) : 1;
    const status = code === 0 ? TASK_STATES.COMPLETED : TASK_STATES.FAILED;
    const cleanOut = scrubSecrets(output).slice(0, 64000);
    const cleanErr = scrubSecrets(error).slice(0, 16000);

    if (!this.pool) {
      const t = this.memoryTasks.get(Number(taskId));
      if (!t) return null;
      t.status = status;
      t.exit_code = code;
      t.output = cleanOut;
      t.error = cleanErr;
      t.result_files = resultFiles;
      t.finished_at = new Date().toISOString();
      return t;
    }

    const r = await this.pool.query(
      `UPDATE adeeb_tasks
       SET status=$2, exit_code=$3, output=$4, error=$5, result_files=$6::jsonb, finished_at=now()
       WHERE id=$1
       RETURNING *`,
      [Number(taskId), status, code, cleanOut, cleanErr, JSON.stringify(resultFiles)]
    );
    return r.rows[0] || null;
  }

  async listByChat(chatId, limit = 15) {
    await this.ready;
    const lim = Math.min(Math.max(Number(limit) || 15, 1), 50);
    if (!this.pool) {
      return Array.from(this.memoryTasks.values())
        .filter(t => String(t.chat_id) === String(chatId))
        .sort((a, b) => b.id - a.id)
        .slice(0, lim);
    }
    const r = await this.pool.query(
      'SELECT * FROM adeeb_tasks WHERE chat_id=$1 ORDER BY created_at DESC LIMIT $2',
      [String(chatId), lim]
    );
    return r.rows;
  }
}

module.exports = { TaskManager, TASK_STATES };
