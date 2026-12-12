'use strict';
const path = require('path');
const { AutonomyEngine } = require('../adeeb-autonomy-engine');
const { isSafeExternalUrl, scrubSecrets } = require('./security');

/**
 * Connects AutonomyEngine to real Instinct (Windows PC), Playwright, UIAutomation,
 * Projects/Files, and Gemini Planner.
 */
function createAutonomyBridge({ v2, callGemini, tgSend, tgApi, dataDir = (process.env.VERCEL ? '/tmp/adeeb-data' : path.join(process.cwd(), 'adeeb-data')) }) {
  const engine = new AutonomyEngine({ dataDir });

  // Helper: dispatch an action to connected Instinct device and wait for real result
  async function dispatchToInstinct(context, description, actionObj, timeoutMs = 110000) {
    const st = await v2.instinct.getDeviceStatus(String(context.chatId));
    if (!st.connected || !st.device) {
      throw new Error('جهاز Windows غير متصل عبر Instinct حالياً (لا يوجد Heartbeat حديث)');
    }
    const { task } = await v2.tasks.createTask({
      chatId: String(context.chatId),
      deviceId: st.device.device_id,
      executionTarget: 'local_agent',
      description,
      commandPayload: JSON.stringify(actionObj),
    });

    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const cur = await v2.tasks.getTask(task.id, String(context.chatId));
      if (cur && (cur.status === 'Completed' || cur.status === 'Failed')) {
        if (cur.status === 'Failed' || Number(cur.exit_code) !== 0) {
          throw new Error(cur.error || cur.output || `فشلت المهمة برمز خروج ${cur.exit_code}`);
        }
        return {
          ok: true,
          taskId: cur.id,
          exitCode: cur.exit_code,
          output: cur.output,
          resultFiles: cur.result_files || [],
        };
      }
      await new Promise(r => setTimeout(r, 1200));
    }
    throw new Error(`انتهت مهلة انتظار استجابة Instinct للمهمة #${task.id}`);
  }

  // Register real tools
  engine.registerTool('win_sysinfo', {
    description: 'قراءة اسم جهاز Windows وإصدار النظام والمواصفات الحقيقية',
    risk: 'read',
    inputSchema: {},
    execute: async (args, ctx) => dispatchToInstinct(ctx, 'قراءة معلومات النظام', { type: 'sysinfo' }),
  });

  engine.registerTool('win_launch_app', {
    description: 'فتح برنامج مثبت على Windows (notepad, calc, chrome, msedge, blender, vscode...) أو رابط',
    risk: 'normal',
    inputSchema: { app: 'string', args: 'array' },
    execute: async (args, ctx) => dispatchToInstinct(ctx, `تشغيل ${args.app}`, { type: 'launch_app', app: args.app, args: args.args || [] }),
  });

  engine.registerTool('win_close_app', {
    description: 'إغلاق برنامج مفتوح على Windows',
    risk: 'sensitive',
    inputSchema: { app: 'string' },
    execute: async (args, ctx) => dispatchToInstinct(ctx, `إغلاق ${args.app}`, { type: 'close_app', app: args.app }),
  });

  engine.registerTool('win_uia', {
    description: 'التحكم في عناصر واجهة Windows عبر UI Automation (قراءة العناصر، النقر، كتابة نص)',
    risk: 'normal',
    inputSchema: { op: 'inspect|click|set_text', windowTitle: 'string', controlName: 'string', text: 'string' },
    execute: async (args, ctx) => dispatchToInstinct(ctx, `UI Automation (${args.op || 'inspect'})`, { type: 'uia', ...args }),
  });

  engine.registerTool('win_gui', {
    description: 'التحكم في الشاشة والماوس والكيبورد (screenshot, list_windows, focus, click, type, press, vision_gui)',
    risk: 'normal',
    inputSchema: { op: 'string', windowTitle: 'string', text: 'string', key: 'string', x: 'number', y: 'number', goal: 'string' },
    execute: async (args, ctx) => {
      if (args.goal && !args.op) {
        return dispatchToInstinct(ctx, `تحكم بصري: ${args.goal}`, { type: 'vision_gui', goal: args.goal, maxSteps: args.maxSteps || 8 });
      }
      return dispatchToInstinct(ctx, `GUI (${args.op || 'screenshot'})`, { type: 'gui_interact', ...args });
    },
  });

  engine.registerTool('browser_playwright', {
    description: 'تصفح المواقع بـ Playwright على Windows: فتح رابط، البحث، قراءة المحتوى، لقطة شاشة، أو ملء الحقول',
    risk: 'normal',
    inputSchema: { url: 'string', steps: 'array', screenshot: 'boolean', keepSession: 'boolean' },
    execute: async (args, ctx) => {
      if (!isSafeExternalUrl(args.url)) throw new Error('الرابط غير مسموح به أمنياً');
      return dispatchToInstinct(ctx, `تصفح Playwright: ${args.url}`, { type: 'web_automate', ...args });
    },
  });

  engine.registerTool('browser_submit', {
    description: 'إرسال/نقر زر تسجيل أو إرسال نموذج ويب عبر Playwright (يتطلب موافقة المستخدم)',
    risk: 'sensitive',
    inputSchema: { url: 'string', steps: 'array', screenshot: 'boolean' },
    execute: async (args, ctx) => {
      if (!isSafeExternalUrl(args.url)) throw new Error('الرابط غير مسموح به أمنياً');
      return dispatchToInstinct(ctx, `إرسال نموذج ويب: ${args.url}`, { type: 'web_automate', ...args });
    },
  });

  engine.registerTool('file_list', {
    description: 'عرض الملفات داخل G:\\AdeebWorkspace',
    risk: 'read',
    inputSchema: { path: 'string' },
    execute: async (args, ctx) => dispatchToInstinct(ctx, 'عرض الملفات', { type: 'list_files', path: args.path || '' }),
  });

  engine.registerTool('file_read', {
    description: 'قراءة ملف داخل G:\\AdeebWorkspace',
    risk: 'read',
    inputSchema: { path: 'string' },
    execute: async (args, ctx) => dispatchToInstinct(ctx, `قراءة ${args.path}`, { type: 'read_file', path: args.path }),
  });

  engine.registerTool('file_search', {
    description: 'البحث عن ملفات/صور في G:\\ أو Downloads أو Desktop وإرسالها إلى تيليجرام',
    risk: 'read',
    inputSchema: { root: 'string', extensions: 'array', query: 'string', sendFirst: 'boolean' },
    execute: async (args, ctx) => dispatchToInstinct(ctx, `بحث في ${args.root || 'G:\\'}`, { type: 'search_files', ...args }),
  });

  engine.registerTool('file_write', {
    description: 'إنشاء أو تعديل ملف داخل G:\\AdeebWorkspace',
    risk: 'normal',
    inputSchema: { path: 'string', content: 'string' },
    execute: async (args, ctx) => dispatchToInstinct(ctx, `كتابة ${args.path}`, { type: 'write_file', path: args.path, content: args.content }),
  });

  engine.registerTool('file_delete', {
    description: 'حذف ملف أو مجلد (عملية خطرة تتطلب موافقة صريحة)',
    risk: 'destructive',
    inputSchema: { src: 'string' },
    execute: async (args, ctx) => dispatchToInstinct(ctx, `حذف ${args.src}`, { type: 'file_op', op: 'delete', src: args.src }),
  });

  engine.registerTool('project_build_exe', {
    description: 'إنشاء مشروع Python كامل واختباره وبناء ملف EXE في G:\\AdeebWorkspace\\exports\\',
    risk: 'normal',
    inputSchema: { path: 'string', name: 'string', code: 'string' },
    execute: async (args, ctx) => dispatchToInstinct(ctx, `بناء EXE: ${args.name || args.path}`, { type: 'build_exe', path: args.path, name: args.name, code: args.code }),
  });

  engine.registerTool('code_run_python', {
    description: 'تشغيل سكريبت Python أو اختبار داخل G:\\AdeebWorkspace',
    risk: 'normal',
    inputSchema: { path: 'string', args: 'array', code: 'string' },
    execute: async (args, ctx) => {
      if (args.code) {
        return dispatchToInstinct(ctx, 'تشغيل كود Python', { type: 'run_python_inline', code: args.code });
      }
      return dispatchToInstinct(ctx, `تشغيل ${args.path}`, { type: 'run_python', path: args.path, args: args.args || [] });
    },
  });

  // Gemini Planner Adapter
  async function geminiPlanner({ request, tools, constraints }) {
    const sys = [
      'أنت مخطط المهام الذكي لنظام أديب AI.',
      'الأدوات المتاحة:',
      JSON.stringify(tools.map(t => ({ name: t.name, risk: t.risk, desc: t.description, schema: t.inputSchema }))),
      'القيود:',
      ...constraints,
    ].join('\n');

    let raw;
    try {
      raw = await callGemini(sys, [{ role: 'user', content: request }], null, false, 'gemini-4-hydrogen', { json: true, temperature: 0.2 });
    } catch (_) {
      raw = await callGemini(sys, [{ role: 'user', content: request }], null, false, 'gemini-3.8-flash', { json: true, temperature: 0.2 });
    }
    const cleaned = String(raw || '').replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    return JSON.parse(cleaned);
  }

  // Telegram live notifications on task status & approval
  if (tgSend && tgApi) {
    engine.on('task', async (t) => {
      try {
        if (!t.chatId) return;
        if (t.status === 'awaiting_approval' && t.approval) {
          await tgApi('sendMessage', {
            chat_id: t.chatId,
            text: `⚠️ المهمة (${t.id.slice(0, 8)}) بانتظار موافقتك:\n${t.approval.reason}\nالطلب: ${t.request}`,
            reply_markup: {
              inline_keyboard: [[
                { text: '✅ موافق على التنفيذ', callback_data: `auto_ok:${t.id}` },
                { text: '❌ إلغاء', callback_data: `auto_no:${t.id}` },
              ]],
            },
          });
        } else if (t.status === 'succeeded') {
          const summary = t.results.map(r => `• [${r.tool}] ✅`).join('\n');
          const lastOut = t.results.length ? String(t.results[t.results.length - 1].output || '').slice(0, 1800) : '';
          await tgSend(t.chatId, `✅ اكتملت المهمة (${t.id.slice(0, 8)}) بنسبة 100%\n${summary}\n\n${lastOut}`);
        } else if (t.status === 'failed') {
          await tgSend(t.chatId, `❌ فشلت المهمة (${t.id.slice(0, 8)}): ${scrubSecrets(t.error || 'خطأ غير معروف')}`);
        }
      } catch (e) {
        console.error('autonomy tg notify', e.message);
      }
    });
  }

  return { engine, geminiPlanner };
}

module.exports = { createAutonomyBridge };
