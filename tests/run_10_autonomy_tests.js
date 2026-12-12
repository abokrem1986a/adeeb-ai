'use strict';
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const express = require('express');

const { createV2Router } = require('../src/v2-routes');
const { createAutonomyBridge } = require('../src/autonomy-bridge');
const { InstinctLocalAgent } = require('../instinct-agent/local-agent-v2');

const ADMIN_TOKEN = 'auto_test_admin_999';
const CHAT_ID = '2014466162';

async function main() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));
  const v2 = createV2Router({ pool: null, adminToken: ADMIN_TOKEN, env: { GEMINI_API_KEY: 'AIzaFake' } });
  app.use('/api/v2', v2.router);

  const server = http.createServer(app);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'adeeb-auto-ws-'));
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adeeb-auto-data-'));
  const reg = await v2.instinct.registerDevice({ ownerChatId: CHAT_ID, deviceName: os.hostname() });
  const agent = new InstinctLocalAgent({ serverUrl: baseUrl, token: reg.rawToken, workspaceDir: ws });
  agent.startLoop();

  const { engine } = createAutonomyBridge({ v2, callGemini: async () => '{}', tgSend: null, tgApi: null, dataDir });
  const results = [];
  const rec = (n, name, steps, output, exitCode, pass) => results.push({ n, name, steps, output: String(output).slice(0, 140), exitCode, status: pass ? 'PASS' : 'FAIL' });

  try {
    await agent.sendHeartbeat();

    // 1 & 2. Submit command & read hostname + Windows version
    const t1 = await engine.submit({
      userId: CHAT_ID,
      chatId: CHAT_ID,
      request: 'اقرأ اسم الجهاز وإصدار Windows',
      planner: async () => ({ steps: [{ tool: 'win_sysinfo', args: {}, reason: 'قراءة معلومات النظام' }] }),
    });
    const r1 = await engine.run(t1.id);
    const sys = JSON.parse(JSON.parse(r1.results[0].output).output);
    rec(1, 'إرسال أمر من المحرك إلى Instinct', 'submit -> run -> win_sysinfo', `task=${r1.id.slice(0, 8)} status=${r1.status}`, 0, r1.status === 'succeeded');
    rec(2, 'قراءة اسم الجهاز وإصدار Windows', 'win_sysinfo', `${sys.hostname} | ${sys.os_version}`, 0, sys.hostname === os.hostname() && Boolean(sys.os_version));

    // 3. Windows UI Automation list_windows
    const t3 = await engine.submit({
      userId: CHAT_ID,
      chatId: CHAT_ID,
      request: 'فحص النوافذ عبر Windows UI Automation',
      planner: async () => ({ steps: [{ tool: 'win_uia', args: { op: 'list_windows' }, reason: 'UIA list_windows' }] }),
    });
    const r3 = await engine.run(t3.id);
    const uiaOut = JSON.parse(JSON.parse(r3.results[0].output).output);
    rec(3, 'Windows UI Automation قراءة النوافذ', 'win_uia list_windows', `windows=${uiaOut.windows?.length}`, 0, r3.status === 'succeeded' && Array.isArray(uiaOut.windows));

    // 4 & 5. Playwright Chrome open public site & extract info
    const t4 = await engine.submit({
      userId: CHAT_ID,
      chatId: CHAT_ID,
      request: 'افتح example.com بـ Playwright واقرأ المحتوى',
      planner: async () => ({ steps: [{ tool: 'browser_playwright', args: { url: 'https://example.com', headless: true, steps: [{ action: 'extract', selector: 'p' }] }, reason: 'Playwright fetch' }] }),
    });
    const r4 = await engine.run(t4.id);
    const pwOut = JSON.parse(JSON.parse(r4.results[0].output).output);
    rec(4, 'Playwright فتح Chrome والدخول لموقع عام', 'browser_playwright goto', `engine=${pwOut.engine} title=${pwOut.title}`, 0, pwOut.ok === true && pwOut.engine === 'playwright');
    rec(5, 'Playwright قراءة النتيجة من الصفحة', 'browser_playwright extract p', pwOut.extracted?.[0] || '', 0, (pwOut.extracted?.[0] || '').includes('documentation examples'));

    // 6. Write & read file in Workspace
    const t6 = await engine.submit({
      userId: CHAT_ID,
      chatId: CHAT_ID,
      request: 'إنشاء وقراءة ملف نصي',
      planner: async () => ({
        steps: [
          { tool: 'file_write', args: { path: 'auto_note.txt', content: 'Autonomy OK' }, reason: 'كتابة' },
          { tool: 'file_read', args: { path: 'auto_note.txt' }, reason: 'قراءة' },
        ],
      }),
    });
    const r6 = await engine.run(t6.id);
    rec(6, 'إنشاء وقراءة ملف في مجلد العمل', 'file_write -> file_read', JSON.parse(r6.results[1].output).output, 0, r6.status === 'succeeded' && JSON.parse(r6.results[1].output).output === 'Autonomy OK');

    // 7 & 8. Multi-step Python project + test
    const t7 = await engine.submit({
      userId: CHAT_ID,
      chatId: CHAT_ID,
      request: 'إنشاء مشروع برمجي وتشغيل اختبار له',
      planner: async () => ({
        steps: [
          { tool: 'file_write', args: { path: 'proj_a/app.py', content: 'assert 2 + 2 == 4\nprint("PROJ_TEST_OK")' }, reason: 'إنشاء الكود' },
          { tool: 'code_run_python', args: { path: 'proj_a/app.py' }, reason: 'تشغيل الاختبار' },
        ],
      }),
    });
    const r7 = await engine.run(t7.id);
    const pyOut = JSON.parse(r7.results[1].output).output.trim();
    rec(7, 'إنشاء مشروع برمجي وتشغيل اختبار له', 'file_write -> code_run_python', pyOut, 0, pyOut.includes('PROJ_TEST_OK'));
    rec(8, 'تنفيذ مهمة متعددة الخطوات', 'progress=100%', `progress=${r7.progress}% steps=${r7.results.length}`, 0, r7.progress === 100 && r7.status === 'succeeded');

    // 9. Disconnect & Reconnect recovery
    v2.instinct.devices.get(reg.deviceId).last_heartbeat = new Date(Date.now() - 90000).toISOString();
    const t9 = await engine.submit({
      userId: CHAT_ID,
      chatId: CHAT_ID,
      request: 'فحص عند الانقطاع',
      planner: async () => ({ steps: [{ tool: 'win_sysinfo', args: {}, reason: 'sysinfo' }] }),
    });
    const r9Fail = await engine.run(t9.id);
    await agent.sendHeartbeat();
    const stRe = await v2.instinct.getDeviceStatus(CHAT_ID);
    rec(9, 'اختبار انقطاع الاتصال وإعادة الاتصال', 'stale -> fail -> heartbeat -> Connected', `whenDown=${r9Fail.status}, afterHB=${stRe.status}`, r9Fail.status === 'failed' && stRe.status === 'Connected' ? 0 : 1, r9Fail.status === 'failed' && stRe.status === 'Connected');

    // 10. Reject destructive operation requiring approval
    const t10 = await engine.submit({
      userId: CHAT_ID,
      chatId: CHAT_ID,
      request: 'حذف ملف auto_note.txt',
      planner: async () => ({ steps: [{ tool: 'file_delete', args: { src: 'auto_note.txt' }, reason: 'حذف' }] }),
    });
    assert.strictEqual(t10.status, 'awaiting_approval');
    const r10 = await engine.approve(t10.id, { userId: CHAT_ID, approved: false });
    const stillExists = fs.existsSync(path.join(ws, 'auto_note.txt'));
    rec(10, 'اختبار رفض العمليات التي تحتاج موافقة', 'awaiting_approval -> reject -> cancelled', `status=${r10.status}, fileKept=${stillExists}`, 0, r10.status === 'cancelled' && stillExists);

    console.log(JSON.stringify({ total: results.length, passed: results.filter(x => x.status === 'PASS').length, results }, null, 2));
    assert.strictEqual(results.every(x => x.status === 'PASS'), true);
  } finally {
    agent.stop();
    server.close();
    fs.rmSync(ws, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
