'use strict';
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const express = require('express');

const { createV2Router } = require('../src/v2-routes');
const { GeminiClient } = require('../src/gemini');
const { scrubSecrets } = require('../src/security');
const { InstinctLocalAgent } = require('../instinct-agent/local-agent-v2');

const ADMIN_TOKEN = 'test_admin_secret_12345';
const CHAT_ID = '99887766';

async function main() {
  const results = [];
  const record = (num, name, expected, actual, exitCode, pass) => {
    results.push({ num, name, expected, actual, exitCode, status: pass ? 'PASS' : 'FAIL' });
  };

  // Boot real Express server on ephemeral port
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  const v2 = createV2Router({
    pool: null,
    adminToken: ADMIN_TOKEN,
    env: { GEMINI_API_KEY: 'AIzaSyFakeTestKey12345678901234567890' },
  });
  app.use('/api/v2', v2.router);

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const adminHdr = { 'Content-Type': 'application/json', 'x-admin-token': ADMIN_TOKEN };

  const testWorkspace = fs.mkdtempSync(path.join(os.tmpdir(), 'adeeb-instinct-test-'));
  let agent = null;
  let reg = null;

  try {
    // 1. Server health
    const r1 = await fetch(`${baseUrl}/api/v2/health`);
    const j1 = await r1.json();
    record(1, 'اختبار السيرفر', 'HTTP 200 & ok=true', `HTTP ${r1.status}, ok=${j1.ok}`, r1.status === 200 && j1.ok ? 0 : 1, r1.status === 200 && j1.ok);

    // 2. API (20-section menu & Gemini Pro info)
    const r2a = await fetch(`${baseUrl}/api/v2/telegram/menu`);
    const j2a = await r2a.json();
    const btnCount = j2a.reply_markup.inline_keyboard.flat().length;
    const r2b = await fetch(`${baseUrl}/api/v2/gemini/pro-info`);
    const j2b = await r2b.json();
    record(2, 'اختبار API', '20 قسم تيليجرام + فصل Gemini Pro', `أقسام=${btnCount}, proInfo=${Boolean(j2b.explanation)}`, btnCount === 20 ? 0 : 1, btnCount === 20 && j2b.ok);

    // 3. Auth
    const r3a = await fetch(`${baseUrl}/api/v2/tasks?chatId=${CHAT_ID}`);
    const r3b = await fetch(`${baseUrl}/api/v2/instinct/poll`, { headers: { 'x-agent-token': 'invalid_tok' } });
    const r3c = await fetch(`${baseUrl}/api/v2/tasks?chatId=${CHAT_ID}`, { headers: adminHdr });
    const pass3 = r3a.status === 401 && r3b.status === 401 && r3c.status === 200;
    record(3, 'اختبار المصادقة', '401 بدون توكن، 200 بتوكن صحيح', `adminNoTok=${r3a.status}, badAgent=${r3b.status}, validAdmin=${r3c.status}`, pass3 ? 0 : 1, pass3);

    // 4. Telegram menu & secret scrubbing
    const leaked = scrubSecrets('Key is AIzaSyFakeTestKey12345678901234567890 and token 123456789:AAHabcdefghijklmnop123456789012345');
    const pass4 = btnCount === 20 && !leaked.includes('AIza') && !leaked.includes('AAH');
    record(4, 'اختبار Telegram وحماية الأسرار', '20 قسماً وحجب المفاتيح والتوكنات', `redacted="${leaked}"`, pass4 ? 0 : 1, pass4);

    // 5. Gemini 429/503 rotation & fallback
    const gem = new GeminiClient({
      GEMINI_KEYS: 'AIzaSyKeyOne1111111111111111111111111,AIzaSyKeyTwo2222222222222222222222222',
    });
    let callNum = 0;
    const mockFetch = async () => {
      callNum++;
      if (callNum === 1) return { ok: false, status: 429, json: async () => ({}) };
      if (callNum === 2) return { ok: false, status: 503, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'تم الرد بنجاح' }] } }] }) };
    };
    const gRes = await gem.generate({ contents: [{ role: 'user', parts: [{ text: 'أهلاً' }] }], fetchImpl: mockFetch });
    const pass5 = gRes.ok && gRes.text === 'تم الرد بنجاح' && !JSON.stringify(gem.getStatus()).includes('AIza');
    record(5, 'اختبار Gemini (429/503)', 'تدوير المفاتيح والنجاح بعد 429 و503', `ok=${gRes.ok}, model=${gRes.model}, calls=${callNum}`, pass5 ? 0 : 1, pass5);

    // 6. Instinct registration & initial Disconnected state
    const r6 = await fetch(`${baseUrl}/api/v2/instinct/register`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({ ownerChatId: CHAT_ID, deviceName: os.hostname() }),
    });
    reg = await r6.json();
    const stBefore = await (await fetch(`${baseUrl}/api/v2/instinct/status?chatId=${CHAT_ID}`, { headers: adminHdr })).json();
    const pass6 = reg.ok && stBefore.status === 'Disconnected';
    record(6, 'اختبار اتصال Instinct', 'تسجيل الجهاز وحالته Disconnected قبل Heartbeat', `deviceId=${reg.deviceId}, status=${stBefore.status}`, pass6 ? 0 : 1, pass6);

    // 7. Heartbeat
    agent = new InstinctLocalAgent({ serverUrl: baseUrl, token: reg.rawToken, workspaceDir: testWorkspace });
    const hb = await agent.sendHeartbeat();
    const stAfter = await (await fetch(`${baseUrl}/api/v2/instinct/status?chatId=${CHAT_ID}`, { headers: adminHdr })).json();
    const pass7 = hb.ok && stAfter.status === 'Connected' && stAfter.connected === true;
    record(7, 'اختبار Heartbeat', 'الحالة تصبح Connected بعد Heartbeat', `status=${stAfter.status}, age=${stAfter.heartbeatAgeSec}s`, pass7 ? 0 : 1, pass7);

    // 8, 9, 10. Receive task, hostname, Windows version
    const tSys = await (await fetch(`${baseUrl}/api/v2/tasks`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({
        chatId: CHAT_ID,
        executionTarget: 'local_agent',
        description: 'قراءة معلومات النظام',
        commandPayload: JSON.stringify({ type: 'sysinfo' }),
      }),
    })).json();
    const pollRes = await agent.pollOnce();
    const sysJson = JSON.parse(pollRes.output || '{}');
    const pass8 = pollRes.taskId === tSys.task.id && pollRes.exitCode === 0;
    const pass9 = sysJson.hostname === os.hostname();
    const pass10 = Boolean(sysJson.os_version && sysJson.os_release);
    record(8, 'اختبار استقبال مهمة', 'استلام المهمة وتنفيذها عبر pollOnce', `taskId=${pollRes.taskId}, exit=${pollRes.exitCode}`, pollRes.exitCode, pass8);
    record(9, 'اختبار قراءة اسم الجهاز', os.hostname(), sysJson.hostname, pass9 ? 0 : 1, pass9);
    record(10, 'اختبار قراءة إصدار Windows', 'إصدار Windows حقيقي', `${sysJson.os_version} (${sysJson.os_release})`, pass10 ? 0 : 1, pass10);

    // 11. Create text file inside Workspace
    await fetch(`${baseUrl}/api/v2/tasks`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({
        chatId: CHAT_ID,
        executionTarget: 'local_agent',
        description: 'إنشاء ملف نصي',
        commandPayload: JSON.stringify({ type: 'write_file', path: 'notes/adeeb_test.txt', content: 'مرحباً من أديب وInstinct' }),
      }),
    });
    const r11 = await agent.pollOnce();
    const fileExists = fs.existsSync(path.join(testWorkspace, 'notes', 'adeeb_test.txt'));
    record(11, 'اختبار إنشاء ملف نصي داخل Workspace', 'إنشاء notes/adeeb_test.txt', `exists=${fileExists}`, r11.exitCode, r11.exitCode === 0 && fileExists);

    // 12. Read file
    await fetch(`${baseUrl}/api/v2/tasks`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({
        chatId: CHAT_ID,
        executionTarget: 'local_agent',
        description: 'قراءة ملف نصي',
        commandPayload: JSON.stringify({ type: 'read_file', path: 'notes/adeeb_test.txt' }),
      }),
    });
    const r12 = await agent.pollOnce();
    const pass12 = r12.exitCode === 0 && r12.output.includes('مرحباً من أديب وInstinct');
    record(12, 'اختبار قراءة الملف', 'محتوى الملف مطابق', r12.output, r12.exitCode, pass12);

    // 13. Upload file & verify Telegram-ready delivery
    const upRes = await agent._fetchJson('/api/v2/instinct/upload', {
      method: 'POST',
      body: JSON.stringify({
        taskId: r12.taskId,
        filename: 'adeeb_test.txt',
        mime: 'text/plain',
        contentBase64: Buffer.from(r12.output, 'utf8').toString('base64'),
      }),
    });
    const storedFile = await v2.instinct.getFile(upRes.file.id, CHAT_ID);
    const pass13 = upRes.ok && storedFile && storedFile.data.toString('utf8').includes('مرحباً من أديب');
    record(13, 'اختبار إرسال الملف إلى تيليجرام/السيرفر', 'رفع الملف والتحقق من SHA-256 وBuffer', `fileId=${upRes.file.id}, bytes=${upRes.file.size_bytes}`, pass13 ? 0 : 1, pass13);

    // 14. Approvals workflow
    const tAppr = await (await fetch(`${baseUrl}/api/v2/tasks`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({
        chatId: CHAT_ID,
        executionTarget: 'local_agent',
        description: 'تثبيت حزمة أو عملية تتطلب موافقة',
        commandPayload: JSON.stringify({ type: 'cmd', command: 'echo approved_ok' }),
        forceApproval: true,
      }),
    })).json();
    const pollBeforeApprove = await agent.pollOnce();
    const apprDone = await (await fetch(`${baseUrl}/api/v2/tasks/${tAppr.task.id}/approve`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({ chatId: CHAT_ID, approved: true }),
    })).json();
    const pollAfterApprove = await agent.pollOnce();
    const pass14 = tAppr.task.status === 'Awaiting Approval' && pollBeforeApprove === null && apprDone.ok && pollAfterApprove.exitCode === 0;
    record(14, 'اختبار الموافقات', 'لا ينفذ قبل الموافقة، وينفذ بعدها', `before=${tAppr.task.status}, afterExit=${pollAfterApprove?.exitCode}`, pollAfterApprove?.exitCode ?? 1, pass14);

    // 15. Reject dangerous command & path traversal
    const r15a = await agent.executeTask({ approval_status: 'not_required', command_payload: JSON.stringify({ type: 'cmd', command: 'del C:\\Windows\\System32\\calc.exe' }) });
    const r15b = await agent.executeTask({ approval_status: 'not_required', command_payload: JSON.stringify({ type: 'read_file', path: '..\\..\\Windows\\win.ini' }) });
    const pass15 = r15a.exitCode !== 0 && r15b.exitCode !== 0;
    record(15, 'اختبار رفض أمر خطر ومسار خارجي', 'رفض التنفيذ بـ Exit Code != 0', `dangerExit=${r15a.exitCode}, traversalExit=${r15b.exitCode}`, r15a.exitCode, pass15);

    // 16. Disconnect detection (simulate stale heartbeat > 45s)
    const devObj = v2.instinct.devices.get(reg.deviceId);
    devObj.last_heartbeat = new Date(Date.now() - 60000).toISOString();
    const stDisc = await (await fetch(`${baseUrl}/api/v2/instinct/status?chatId=${CHAT_ID}`, { headers: adminHdr })).json();
    record(16, 'اختبار انقطاع الاتصال', 'تحول الحالة إلى Disconnected عند توقف Heartbeat', `status=${stDisc.status}, age=${stDisc.heartbeatAgeSec}s`, stDisc.status === 'Disconnected' ? 0 : 1, stDisc.status === 'Disconnected');

    // 17. Reconnect & resume
    await agent.sendHeartbeat();
    const stReconn = await (await fetch(`${baseUrl}/api/v2/instinct/status?chatId=${CHAT_ID}`, { headers: adminHdr })).json();
    record(17, 'اختبار استعادة الاتصال', 'عودة الحالة إلى Connected تلقائياً', `status=${stReconn.status}`, stReconn.status === 'Connected' ? 0 : 1, stReconn.status === 'Connected');

    // 18. Multi-step software project (Project -> Write Python -> Run Python -> Changelog)
    const projRes = await (await fetch(`${baseUrl}/api/v2/projects`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({ chatId: CHAT_ID, name: 'adeeb-calc', description: 'سكريبت بايثون تجريبي', plan: ['إنشاء السكريبت', 'تشغيله'] }),
    })).json();
    await fetch(`${baseUrl}/api/v2/tasks`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({
        chatId: CHAT_ID,
        executionTarget: 'local_agent',
        description: 'كتابة سكريبت بايثون',
        commandPayload: JSON.stringify({ type: 'write_file', path: 'adeeb-calc/calc.py', content: 'print("ADEEB_PY_OK", 21 * 2)' }),
      }),
    });
    await agent.pollOnce();
    await fetch(`${baseUrl}/api/v2/tasks`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({
        chatId: CHAT_ID,
        executionTarget: 'local_agent',
        description: 'تشغيل سكريبت بايثون',
        commandPayload: JSON.stringify({ type: 'run_python', path: 'adeeb-calc/calc.py' }),
      }),
    });
    const pyRun = await agent.pollOnce();
    const pass18 = projRes.ok && pyRun.exitCode === 0 && pyRun.output.includes('ADEEB_PY_OK 42');
    record(18, 'اختبار مشروع برمجي متعدد الخطوات', 'إنشاء مشروع + كتابة Python + تشغيله', `proj=${projRes.project.name}, out="${pyRun.output.trim()}"`, pyRun.exitCode, pass18);

    console.log(JSON.stringify({ total: results.length, passed: results.filter(r => r.status === 'PASS').length, results }, null, 2));
    assert.strictEqual(results.every(r => r.status === 'PASS'), true, 'Some tests failed');
  } finally {
    server.close();
    fs.rmSync(testWorkspace, { recursive: true, force: true });
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
