'use strict';
const express = require('express');
const { timingSafeEqualStr, scrubSecrets } = require('./security');
const { TaskManager } = require('./tasks');
const { InstinctBridge } = require('./instinct-bridge');
const { ProjectManager } = require('./projects-v2');
const { GeminiClient } = require('./gemini');
const { planUserRequest } = require('./brain');
const { getMainMenuMarkup } = require('./telegram-menu');
const { listTools, selectToolsForRequest } = require('./tools-registry');
const { selectModelChain } = require('./model-router');
const { MemoryManager } = require('./memory-v2');
const { AgentCoordinator, SPECIALIZED_AGENTS } = require('./multi-agent');
const { buildExecutionPlan } = require('./planner');
const { verifyExecution } = require('./self-verify');
const { reviewCodeFiles } = require('./code-review');
const { CustomAssistantManager } = require('./custom-assistants');

function createV2Router({ pool = null, adminToken = process.env.ADMIN_TOKEN || '', env = process.env, onTaskCompleted = null, onFileUploaded = null } = {}) {
  const router = express.Router();
  const tasks = new TaskManager(pool);
  const instinct = new InstinctBridge(pool, tasks);
  const projects = new ProjectManager(pool);
  const gemini = new GeminiClient(env);
  const memory = new MemoryManager(pool);
  const coordinator = new AgentCoordinator();
  const assistants = new CustomAssistantManager(pool);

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
    if (typeof onTaskCompleted === 'function') {
      Promise.resolve(onTaskCompleted(done)).catch(e => console.error('onTaskCompleted', e.message));
    }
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
      if (typeof onFileUploaded === 'function') {
        Promise.resolve(onFileUploaded({ chatId: req.device.owner_chat_id, filename: saved.filename, mime: mime || 'application/octet-stream', buffer: buf })).catch(e => console.error('onFileUploaded', e.message));
      }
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

  // Intelligence Orchestrator (Brain + Tools + Model Router + 12 Agents + Multi-Stage Planner)
  router.post('/orchestrate', requireAdmin, async (req, res) => {
    const { chatId, text } = req.body || {};
    if (!text) return res.status(400).json({ ok: false, error: 'text required' });
    const tools = selectToolsForRequest(text);
    const modelRouting = selectModelChain(text, tools);
    const agents = coordinator.selectAgents(text, tools);
    const devStatus = chatId ? await instinct.getDeviceStatus(chatId) : { connected: false };
    const plan = buildExecutionPlan(text, { tools, agents, deviceConnected: devStatus.connected });
    const brainDecision = planUserRequest(text, { deviceConnected: devStatus.connected });
    const recalledMemory = chatId ? await memory.search(chatId, text.slice(0, 40)) : [];
    res.json({
      ok: true,
      brainDecision,
      tools: tools.map(t => ({ name: t.name, target: t.target })),
      modelRouting,
      agents: agents.map(a => ({ id: a.id, name: a.name })),
      plan,
      recalledMemoryCount: recalledMemory.length,
    });
  });

  router.get('/tools', (req, res) => {
    res.json({ ok: true, tools: listTools(), agentsCount: SPECIALIZED_AGENTS.length });
  });

  // 6-Level Memory CRUD (strictly user-scoped)
  router.post('/memory', requireAdmin, async (req, res) => {
    try {
      const { chatId, type, keyLabel, content, projectName, confirmed } = req.body || {};
      if (!chatId || !content) return res.status(400).json({ ok: false, error: 'chatId and content required' });
      const saved = await memory.save(chatId, { type, keyLabel, content, projectName, confirmed });
      res.json({ ok: true, memory: saved });
    } catch (e) {
      res.status(400).json({ ok: false, error: scrubSecrets(e.message) });
    }
  });

  router.get('/memory', requireAdmin, async (req, res) => {
    const chatId = String(req.query.chatId || '');
    if (!chatId) return res.status(400).json({ ok: false, error: 'chatId required' });
    const items = await memory.search(chatId, String(req.query.q || ''), req.query.type || null);
    res.json({ ok: true, items });
  });

  router.put('/memory/:id', requireAdmin, async (req, res) => {
    const { chatId, content } = req.body || {};
    if (!chatId || !content) return res.status(400).json({ ok: false, error: 'chatId and content required' });
    const updated = await memory.update(req.params.id, chatId, content);
    if (!updated) return res.status(404).json({ ok: false, error: 'Memory not found' });
    res.json({ ok: true, memory: updated });
  });

  router.delete('/memory/:id', requireAdmin, async (req, res) => {
    const chatId = String(req.query.chatId || '');
    if (!chatId) return res.status(400).json({ ok: false, error: 'chatId required' });
    const removed = await memory.remove(req.params.id, chatId);
    res.json({ ok: removed });
  });

  // Code Review & Self-Verification
  router.post('/code-review', requireAdmin, (req, res) => {
    const { files } = req.body || {};
    res.json({ ok: true, review: reviewCodeFiles(files) });
  });

  router.post('/self-verify', requireAdmin, (req, res) => {
    res.json({ ok: true, verification: verifyExecution(req.body || {}) });
  });

  // Custom Assistants
  router.post('/assistants', requireAdmin, async (req, res) => {
    const { chatId, name, specialty, instructions, allowedTools } = req.body || {};
    if (!chatId || !name) return res.status(400).json({ ok: false, error: 'chatId and name required' });
    const created = await assistants.create(chatId, { name, specialty, instructions, allowedTools });
    res.json({ ok: true, assistant: created });
  });

  router.get('/assistants', requireAdmin, async (req, res) => {
    const chatId = String(req.query.chatId || '');
    if (!chatId) return res.status(400).json({ ok: false, error: 'chatId required' });
    res.json({ ok: true, assistants: await assistants.list(chatId) });
  });

  // Vision-Guided GUI Step for Instinct (powered by Gemini 4 Hydrogen -> 3.8 Flash)
  router.post('/instinct/vision-step', requireAgent, async (req, res) => {
    try {
      const { goal, imageBase64, width = 1366, height = 768, stepHistory = [] } = req.body || {};
      if (!goal || !imageBase64) return res.status(400).json({ ok: false, error: 'goal and imageBase64 required' });
      const sys = `أنت وكيل تحكم ذكي في شاشة Windows. حجم الشاشة ${width}x${height} بكسل. انظر للقطة الشاشة وحدد الخطوة التالية لتحقيق الهدف: "${goal}".
الخطوات السابقة: ${JSON.stringify(stepHistory.slice(-5))}
أرجع JSON فقط بأحد هذه الأشكال:
- {"op":"click","x":123,"y":456,"clicks":1,"reason":"..."}
- {"op":"type","text":"...","pressEnter":true,"reason":"..."}
- {"op":"press","key":"enter|tab|escape|alt+f4|ctrl+n","reason":"..."}
- {"op":"scroll","clicks":-4,"reason":"..."}
- {"op":"done","summary":"تم إنجاز المطلوب على الشاشة","reason":"..."}
ممنوع تخمين إحداثيات عشوائية؛ حدد مركز العنصر الظاهر في الصورة بدقة.`;

      const gemRes = await gemini.generate({
        systemInstruction: sys,
        modelChain: ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'],
        contents: [{
          role: 'user',
          parts: [
            { inline_data: { mime_type: 'image/png', data: imageBase64 } },
            { text: `نفذ الخطوة التالية للهدف: ${goal}` },
          ],
        }],
      });
      if (!gemRes.ok) return res.status(502).json({ ok: false, error: gemRes.error });
      const cleaned = String(gemRes.text || '').replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
      const step = JSON.parse(cleaned);
      res.json({ ok: true, step, model: gemRes.model });
    } catch (e) {
      res.status(500).json({ ok: false, error: scrubSecrets(e.message) });
    }
  });

  // Full System Dashboard & Telemetry
  router.get('/dashboard', requireAdmin, async (req, res) => {
    const chatId = String(req.query.chatId || '');
    const devStatus = chatId ? await instinct.getDeviceStatus(chatId) : { status: 'Unknown', connected: false };
    const taskList = chatId ? await tasks.listByChat(chatId, 50) : [];
    const projList = chatId ? await projects.listProjects(chatId) : [];
    res.json({
      ok: true,
      server: { status: 'Online', uptimeSec: Math.round(process.uptime()), memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)) },
      database: { connected: Boolean(pool) },
      gemini: gemini.getStatus(),
      instinct: devStatus,
      tasks: {
        total: taskList.length,
        completed: taskList.filter(t => t.status === 'Completed').length,
        failed: taskList.filter(t => t.status === 'Failed').length,
        running: taskList.filter(t => t.status === 'Running').length,
        awaitingApproval: taskList.filter(t => t.status === 'Awaiting Approval').length,
      },
      projectsCount: projList.length,
    });
  });

  return { router, tasks, instinct, projects, gemini, memory, coordinator, assistants };
}

module.exports = { createV2Router };
