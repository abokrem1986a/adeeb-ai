'use strict';
const express = require('express');
const { timingSafeEqualStr, scrubSecrets } = require('./security');
const { TaskManager } = require('./tasks');
const { InstinctBridge } = require('./instinct-bridge');
const { ProjectManager } = require('./projects-v2');
const { GeminiClient } = require('./gemini');
const { planUserRequest } = require('./brain');
const { getMainMenuMarkup } = require('./telegram-menu');

function createV2Router({ pool = null, adminToken = process.env.ADMIN_TOKEN || '', env = process.env } = {}) {
  const router = express.Router();
  const tasks = new TaskManager(pool);
  const instinct = new InstinctBridge(pool, tasks);
  const projects = new ProjectManager(pool);
  const gemini = new GeminiClient(env);

  function requireAdmin(req, res, next) {
    const provided = String(req.headers['x-admin-token'] || '');
    if (!adminToken || !timingSafeEqualStr(provided, adminToken)) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }
    next();
  }

  async function requireAgent(req, res, next) {
    const token = String(req.headers['x-agent-token'] || '');
    const dev = await instinct.authenticateDevice(token);
    if (!dev) return res.status(401).json({ ok: false, error: 'Invalid device token' });
    req.device = dev;
    next();
  }

  router.get('/health', (req, res) => {
    res.json({ ok: true, service: 'adeeb-ai-v2', gemini: gemini.getStatus() });
  });

  // Device registration (admin-only)
  router.post('/instinct/register', requireAdmin, async (req, res) => {
    try {
      const { ownerChatId, deviceName } = req.body || {};
      if (!ownerChatId) return res.status(400).json({ ok: false, error: 'ownerChatId required' });
      const reg = await instinct.registerDevice({ ownerChatId, deviceName });
      res.json({ ok: true, ...reg });
    } catch (e) {
      res.status(500).json({ ok: false, error: scrubSecrets(e.message) });
    }
  });

  router.post('/instinct/heartbeat', requireAgent, async (req, res) => {
    const updated = await instinct.recordHeartbeat(req.device.device_id, req.body || {});
    res.json({ ok: true, deviceId: updated.device_id, status: 'Connected' });
  });

  router.get('/instinct/poll', requireAgent, async (req, res) => {
    const task = await tasks.claimNextForDevice(req.device.device_id);
    res.json({ ok: true, task: task || null });
  });

  router.post('/instinct/result', requireAgent, async (req, res) => {
    const { taskId, exitCode, output, error, resultFiles } = req.body || {};
    const done = await tasks.completeTask(taskId, { exitCode, output, error, resultFiles });
    if (!done) return res.status(404).json({ ok: false, error: 'Task not found' });
    res.json({ ok: true, task: done });
  });

  router.post('/instinct/upload', requireAgent, async (req, res) => {
    try {
      const { taskId, filename, mime, contentBase64 } = req.body || {};
      const buf = Buffer.from(String(contentBase64 || ''), 'base64');
      const saved = await instinct.storeFile({
        chatId: req.device.owner_chat_id,
        deviceId: req.device.device_id,
        taskId: taskId || null,
        filename,
        mime,
        buffer: buf,
      });
      res.json({ ok: true, file: saved });
    } catch (e) {
      res.status(400).json({ ok: false, error: scrubSecrets(e.message) });
    }
  });

  router.get('/instinct/status', requireAdmin, async (req, res) => {
    const chatId = String(req.query.chatId || '');
    if (!chatId) return res.status(400).json({ ok: false, error: 'chatId required' });
    res.json({ ok: true, ...(await instinct.getDeviceStatus(chatId)) });
  });

  // Tasks & Approvals (strictly scoped to chatId)
  router.post('/tasks', requireAdmin, async (req, res) => {
    try {
      const { chatId, description, commandPayload, executionTarget, idempotencyKey, forceApproval } = req.body || {};
      if (!chatId || !description) return res.status(400).json({ ok: false, error: 'chatId and description required' });

      let deviceId = null;
      if (executionTarget === 'local_agent') {
        const st = await instinct.getDeviceStatus(chatId);
        if (!st.connected || !st.device) {
          return res.status(409).json({ ok: false, error: 'الجهاز غير متصل عبر Instinct حالياً', deviceStatus: st });
        }
        deviceId = st.device.device_id;
      }

      const created = await tasks.createTask({
        chatId,
        deviceId,
        executionTarget: executionTarget || 'server',
        description,
        commandPayload,
        idempotencyKey,
        forceApproval,
      });
      res.json({ ok: true, ...created });
    } catch (e) {
      res.status(500).json({ ok: false, error: scrubSecrets(e.message) });
    }
  });

  router.post('/tasks/:id/approve', requireAdmin, async (req, res) => {
    const { chatId, approved = true } = req.body || {};
    if (!chatId) return res.status(400).json({ ok: false, error: 'chatId required' });
    const out = await tasks.approveTask(req.params.id, chatId, Boolean(approved));
    res.status(out.ok ? 200 : 400).json(out);
  });

  router.get('/tasks', requireAdmin, async (req, res) => {
    const chatId = String(req.query.chatId || '');
    if (!chatId) return res.status(400).json({ ok: false, error: 'chatId required' });
    res.json({ ok: true, tasks: await tasks.listByChat(chatId) });
  });

  // Projects (strictly scoped to chatId)
  router.post('/projects', requireAdmin, async (req, res) => {
    const { chatId, name, description, plan } = req.body || {};
    if (!chatId || !name) return res.status(400).json({ ok: false, error: 'chatId and name required' });
    const proj = await projects.createProject(chatId, { name, description, plan });
    res.json({ ok: true, project: proj });
  });

  router.get('/projects', requireAdmin, async (req, res) => {
    const chatId = String(req.query.chatId || '');
    if (!chatId) return res.status(400).json({ ok: false, error: 'chatId required' });
    res.json({ ok: true, projects: await projects.listProjects(chatId) });
  });

  // Brain & Telegram Menu & Gemini Pro info
  router.post('/brain/plan', requireAdmin, async (req, res) => {
    const { chatId, text } = req.body || {};
    const st = chatId ? await instinct.getDeviceStatus(chatId) : { connected: false };
    res.json({ ok: true, plan: planUserRequest(text, { deviceConnected: st.connected }) });
  });

  router.get('/telegram/menu', (req, res) => {
    res.json({ ok: true, reply_markup: getMainMenuMarkup() });
  });

  router.get('/gemini/pro-info', (req, res) => {
    res.json({ ok: true, ...gemini.getGeminiProInfo() });
  });

  return { router, tasks, instinct, projects, gemini };
}

module.exports = { createV2Router };
