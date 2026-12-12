'use strict';

/**
 * ADEEB AI - AUTONOMY ENGINE
 * Node.js >= 18
 * CommonJS
 *
 * محرك إدارة المهام والتخطيط والتنفيذ.
 * يحتاج إلى ربط أدوات Gemini وInstinct والمتصفح من المشروع الأساسي.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const EventEmitter = require('events');

const TERMINAL = new Set([
  'succeeded',
  'failed',
  'cancelled',
  'awaiting_approval'
]);

const DEFAULTS = {
  dataDir: path.join(process.cwd(), 'adeeb-data'),
  maxSteps: 20,
  maxRetries: 1,
  stepTimeoutMs: 120000,
  taskTimeoutMs: 20 * 60 * 1000,
  maxOutputChars: 12000,
  requireApprovalForUnknownTools: true
};

function createId() {
  return crypto.randomUUID();
}

function getTime() {
  return new Date().toISOString();
}

function limitText(value, max) {
  return String(value == null ? '' : value).slice(0, max);
}

class AutonomyEngine extends EventEmitter {

  constructor(options = {}) {
    super();

    this.options = {
      ...DEFAULTS,
      ...options
    };

    this.tools = new Map();
    this.tasks = new Map();
    this.running = new Set();
    this.stopping = new Set();

    fs.mkdirSync(this.options.dataDir, {
      recursive: true
    });

    this.stateFile = path.join(
      this.options.dataDir,
      'autonomy-tasks.json'
    );

    this.loadTasks();
  }

  // =====================================
  // تسجيل الأدوات
  // =====================================

  registerTool(name, definition) {

    if (!/^[a-z][a-z0-9_.-]{1,63}$/i.test(name)) {
      throw new Error('Invalid tool name');
    }

    if (!definition || typeof definition.execute !== 'function') {
      throw new Error(
        'Tool must provide execute(args, context)'
      );
    }

    const allowedRisks = [
      'read',
      'normal',
      'sensitive',
      'destructive'
    ];

    const risk = allowedRisks.includes(definition.risk)
      ? definition.risk
      : 'normal';

    this.tools.set(name, {
      description: limitText(
        definition.description || '',
        500
      ),

      inputSchema: definition.inputSchema || {},

      risk,

      execute: definition.execute
    });

    return true;
  }

  // =====================================
  // عرض الأدوات المتاحة
  // =====================================

  listTools() {

    return [...this.tools.entries()].map(
      ([name, tool]) => ({
        name,
        description: tool.description,
        risk: tool.risk,
        inputSchema: tool.inputSchema
      })
    );

  }

  // =====================================
  // تحميل المهام المحفوظة
  // =====================================

  loadTasks() {

    try {

      const raw = JSON.parse(
        fs.readFileSync(this.stateFile, 'utf8')
      );

      for (const task of raw.tasks || []) {

        // لا نستأنف التنفيذ تلقائيًا بعد إعادة التشغيل.
        if (task.status === 'running') {
          task.status = 'queued';
        }

        this.tasks.set(task.id, task);
      }

    } catch (error) {

      // ملف غير موجود أو قاعدة بيانات جديدة.
    }

  }

  // =====================================
  // حفظ المهام
  // =====================================

  saveTasks() {

    const temporaryFile = this.stateFile + '.tmp';

    const data = JSON.stringify({
      savedAt: getTime(),
      tasks: [...this.tasks.values()].slice(-500)
    }, null, 2);

    fs.writeFileSync(
      temporaryFile,
      data,
      { mode: 0o600 }
    );

    fs.renameSync(
      temporaryFile,
      this.stateFile
    );

  }

  // =====================================
  // نسخة آمنة من المهمة
  // =====================================

  publicTask(task) {

    return JSON.parse(
      JSON.stringify(task)
    );

  }

  // =====================================
  // إنشاء مهمة جديدة والتخطيط لها
  // =====================================

  async submit({
    userId,
    chatId,
    request,
    planner,
    metadata = {}
  }) {

    if (typeof planner !== 'function') {
      throw new Error(
        'A planner adapter is required'
      );
    }

    const requestText = limitText(
      request,
      4000
    ).trim();

    if (!requestText) {
      throw new Error('Request is empty');
    }

    const task = {

      id: createId(),

      userId: String(userId || ''),

      chatId: String(chatId || ''),

      request: requestText,

      metadata,

      status: 'planning',

      progress: 0,

      createdAt: getTime(),

      updatedAt: getTime(),

      plan: [],

      currentStep: 0,

      results: [],

      error: null,

      approval: null

    };

    this.tasks.set(task.id, task);

    this.saveTasks();

    this.emit(
      'task',
      this.publicTask(task)
    );

    try {

      // استدعاء مخطط Gemini الذي يربطه المطور.

      const plan = await planner({

        request: requestText,

        tools: this.listTools(),

        constraints: [

          'Return JSON: {"steps":[{"tool":"tool_name","args":{},"reason":"..."}]}',

          'Only use tools listed in the tools array.',

          'Never claim execution without tool confirmation.',

          'Maximum steps: ' + this.options.maxSteps,

          'Do not perform payments, purchases, deletion, sending messages, publishing, or security changes without approval.'

        ]

      });

      const steps = Array.isArray(plan)
        ? plan
        : plan && plan.steps;

      if (!Array.isArray(steps) || !steps.length) {

        throw new Error(
          'Planner returned no executable steps'
        );

      }

      if (steps.length > this.options.maxSteps) {

        throw new Error(
          'Plan exceeds maximum step count'
        );

      }

      // التأكد من أن الأدوات موجودة.

      task.plan = steps.map((step, index) => {

        const toolName = String(
          step.tool || ''
        );

        if (!this.tools.has(toolName)) {

          throw new Error(
            'Unknown tool: ' + toolName
          );

        }

        return {

          index,

          tool: toolName,

          args: step.args &&
            typeof step.args === 'object'
            ? step.args
            : {},

          reason: limitText(
            step.reason || '',
            300
          ),

          status: 'queued',

          attempts: 0,

          output: null,

          error: null

        };

      });

      // مراجعة صلاحيات الأدوات.

      const approvalStep = task.plan.find(
        step => {

          const tool = this.tools.get(
            step.tool
          );

          return [
            'sensitive',
            'destructive'
          ].includes(tool.risk);

        }
      );

      if (approvalStep) {

        task.status = 'awaiting_approval';

        task.approval = {

          stepIndex: approvalStep.index,

          reason:
            'الخطوة ' +
            approvalStep.tool +
            ' تحتاج موافقتك.',

          requestedAt: getTime()

        };

      } else {

        task.status = 'queued';

      }

      task.updatedAt = getTime();

      this.saveTasks();

      this.emit(
        'task',
        this.publicTask(task)
      );

      return this.publicTask(task);

    } catch (error) {

      task.status = 'failed';

      task.error = limitText(
        error.message || error,
        1000
      );

      task.updatedAt = getTime();

      this.saveTasks();

      this.emit(
        'task',
        this.publicTask(task)
      );

      throw error;

    }

  }

  // =====================================
  // الموافقة على التنفيذ
  // =====================================

  async approve(taskId, {
    userId,
    approved
  }) {

    const task = this.tasks.get(taskId);

    if (!task) {
      throw new Error('Task not found');
    }

    if (
      String(task.userId) !== String(userId)
    ) {

      throw new Error('Not authorized');

    }

    if (task.status !== 'awaiting_approval') {

      throw new Error(
        'Task is not awaiting approval'
      );

    }

    if (!approved) {

      task.status = 'cancelled';

      task.error =
        'رفض المستخدم تنفيذ الخطوة التي تحتاج موافقة.';

      task.updatedAt = getTime();

      this.saveTasks();

      this.emit(
        'task',
        this.publicTask(task)
      );

      return this.publicTask(task);

    }

    task.approval.approvedAt = getTime();

    task.approval.approved = true;

    task.status = 'queued';

    task.updatedAt = getTime();

    this.saveTasks();

    this.emit(
      'task',
      this.publicTask(task)
    );

    return this.run(taskId);

  }

  // =====================================
  // تنفيذ المهمة
  // =====================================

  async run(taskId) {

    const task = this.tasks.get(taskId);

    if (!task) {
      throw new Error('Task not found');
    }

    if (this.running.has(taskId)) {

      return this.publicTask(task);

    }

    if (
      !['queued', 'running'].includes(task.status)
    ) {

      return this.publicTask(task);

    }

    this.running.add(taskId);

    this.stopping.delete(taskId);

    const deadline =
      Date.now() + this.options.taskTimeoutMs;

    task.status = 'running';

    task.updatedAt = getTime();

    this.saveTasks();

    try {

      for (
        let i = task.currentStep;
        i < task.plan.length;
        i++
      ) {

        if (this.stopping.has(taskId)) {

          task.status = 'cancelled';

          break;

        }

        if (Date.now() > deadline) {

          throw new Error(
            'Task timeout reached'
          );

        }

        const step = task.plan[i];

        const tool = this.tools.get(
          step.tool
        );

        if (!tool) {

          throw new Error(
            'Tool unavailable: ' + step.tool
          );

        }

        // فحص الموافقة قبل التنفيذ.

        if (
          ['sensitive', 'destructive'].includes(tool.risk) &&
          !(
            task.approval &&
            task.approval.approved &&
            task.approval.stepIndex === i
          )
        ) {

          task.status = 'awaiting_approval';

          task.approval = {

            stepIndex: i,

            reason:
              'موافقة مطلوبة قبل تنفيذ ' +
              step.tool,

            requestedAt: getTime()

          };

          break;

        }

        step.status = 'running';

        step.attempts++;

        task.currentStep = i;

        task.updatedAt = getTime();

        this.saveTasks();

        this.emit(
          'task',
          this.publicTask(task)
        );

        try {

          const result = await this.withTimeout(

            tool.execute(
              step.args,
              {

                taskId,

                userId: task.userId,

                chatId: task.chatId,

                request: task.request,

                stepIndex: i,

                emitProgress: (
                  message,
                  progress
                ) => {

                  task.progress = Math.max(
                    task.progress,
                    Math.min(
                      99,
                      Number(progress) || task.progress
                    )
                  );

                  task.updatedAt = getTime();

                  this.emit(
                    'progress',
                    {

                      taskId,

                      message: limitText(
                        message,
                        500
                      ),

                      progress: task.progress

                    }
                  );

                  this.saveTasks();

                }

              }
            ),

            this.options.stepTimeoutMs

          );

          if (result && result.ok === false) {

            throw new Error(
              result.error || 'Tool failed'
            );

          }

          step.status = 'succeeded';

          step.output = limitText(

            typeof result === 'string'
              ? result
              : JSON.stringify(
                  result == null ? null : result
                ),

            this.options.maxOutputChars

          );

          step.error = null;

          task.results.push({

            step: i,

            tool: step.tool,

            ok: true,

            output: step.output,

            at: getTime()

          });

        } catch (error) {

          step.error = limitText(
            error.message || error,
            1500
          );

          if (
            step.attempts <= this.options.maxRetries
          ) {

            step.status = 'queued';

            i--;

            continue;

          }

          step.status = 'failed';

          task.results.push({

            step: i,

            tool: step.tool,

            ok: false,

            error: step.error,

            at: getTime()

          });

          throw error;

        }

        task.currentStep = i + 1;

        task.progress = Math.floor(
          (task.currentStep / task.plan.length) * 100
        );

        task.updatedAt = getTime();

        this.saveTasks();

        this.emit(
          'task',
          this.publicTask(task)
        );

      }

      if (task.status === 'running') {

        task.status = 'succeeded';

        task.progress = 100;

      }

    } catch (error) {

      task.status = 'failed';

      task.error = limitText(
        error.message || error,
        1500
      );

    } finally {

      task.updatedAt = getTime();

      this.running.delete(taskId);

      this.saveTasks();

      this.emit(
        'task',
        this.publicTask(task)
      );

    }

    return this.publicTask(task);

  }

  // =====================================
  // مهلة تنفيذ الأدوات
  // =====================================

  async withTimeout(promise, milliseconds) {

    let timer;

    try {

      return await Promise.race([

        promise,

        new Promise((resolve, reject) => {

          timer = setTimeout(
            () => reject(
              new Error('Tool timeout')
            ),
            milliseconds
          );

        })

      ]);

    } finally {

      clearTimeout(timer);

    }

  }

  // =====================================
  // إلغاء مهمة
  // =====================================

  cancel(taskId, userId) {

    const task = this.tasks.get(taskId);

    if (!task) {
      throw new Error('Task not found');
    }

    if (
      String(task.userId) !== String(userId)
    ) {

      throw new Error('Not authorized');

    }

    if (
      TERMINAL.has(task.status)
    ) {

      return this.publicTask(task);

    }

    this.stopping.add(taskId);

    task.status = 'cancelled';

    task.updatedAt = getTime();

    this.saveTasks();

    this.emit(
      'task',
      this.publicTask(task)
    );

    return this.publicTask(task);

  }

  // =====================================
  // الحصول على مهمة
  // =====================================

  get(taskId, userId) {

    const task = this.tasks.get(taskId);

    if (
      !task ||
      String(task.userId) !== String(userId)
    ) {

      return null;

    }

    return this.publicTask(task);

  }

  // =====================================
  // قائمة المهام
  // =====================================

  list(userId, limit = 20) {

    return [...this.tasks.values()]

      .filter(
        task =>
          String(task.userId) === String(userId)
      )

      .sort(
        (a, b) =>
          b.createdAt.localeCompare(a.createdAt)
      )

      .slice(
        0,
        Math.max(
          1,
          Math.min(100, Number(limit) || 20)
        )
      )

      .map(
        task => this.publicTask(task)
      );

  }

  // =====================================
  // إيقاف كل المهام
  // =====================================

  stopAll() {

    for (const taskId of this.running) {

      this.stopping.add(taskId);

    }

  }

}

module.exports = {
  AutonomyEngine
};
