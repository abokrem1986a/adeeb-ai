'use strict';
const assert = require('assert');
const http = require('http');
const express = require('express');
const { createV2Router } = require('../src/v2-routes');

const ADMIN_TOKEN = 'v3_test_admin_token';
const CHAT_A = '10001';
const CHAT_B = '10002';

async function main() {
  const app = express();
  app.use(express.json());
  const v2 = createV2Router({ pool: null, adminToken: ADMIN_TOKEN, env: { GEMINI_API_KEY: 'AIzaTestKey' } });
  app.use('/api/v2', v2.router);

  const server = http.createServer(app);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const hdr = { 'Content-Type': 'application/json', 'x-admin-token': ADMIN_TOKEN };

  try {
    // 1. Orchestrate multi-stage store website request
    const orch = await (await fetch(`${baseUrl}/api/v2/orchestrate`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ chatId: CHAT_A, text: 'أنشئ لي موقعاً إلكترونياً لإدارة متجر' }),
    })).json();
    assert.strictEqual(orch.ok, true);
    assert.strictEqual(orch.plan.complexity, 'multi_stage_project');
    assert.strictEqual(orch.plan.stages.length, 8);
    assert.ok(orch.agents.some(a => a.id === 'coder'));
    assert.ok(orch.agents.some(a => a.id === 'security'));
    assert.ok(orch.agents.some(a => a.id === 'reviewer'));

    // 2. Tools registry & 12-agent count
    const toolsRes = await (await fetch(`${baseUrl}/api/v2/tools`)).json();
    assert.strictEqual(toolsRes.agentsCount, 12);
    assert.ok(toolsRes.tools.length >= 8);

    // 3. Multi-Agent conflict lock
    const l1 = v2.coordinator.acquireLock('store_repo', 'coder');
    const l2 = v2.coordinator.acquireLock('store_repo', 'debugger');
    assert.strictEqual(l1.ok, true);
    assert.strictEqual(l2.ok, false);
    v2.coordinator.releaseLock('store_repo', 'coder');

    // 4. 6-Level Memory CRUD + user isolation
    const mSave = await (await fetch(`${baseUrl}/api/v2/memory`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ chatId: CHAT_A, type: 'procedural', keyLabel: 'deploy', content: 'استخدم فرع dev قبل الدمج' }),
    })).json();
    assert.strictEqual(mSave.ok, true);
    const mSearchB = await (await fetch(`${baseUrl}/api/v2/memory?chatId=${CHAT_B}&q=dev`, { headers: hdr })).json();
    assert.strictEqual(mSearchB.items.length, 0); // Isolated from Chat B
    const mUpd = await (await fetch(`${baseUrl}/api/v2/memory/${mSave.memory.id}`, {
      method: 'PUT',
      headers: hdr,
      body: JSON.stringify({ chatId: CHAT_A, content: 'استخدم فرع dev واختبر 18 اختباراً' }),
    })).json();
    assert.ok(mUpd.memory.content.includes('18'));
    const mDel = await (await fetch(`${baseUrl}/api/v2/memory/${mSave.memory.id}?chatId=${CHAT_A}`, { method: 'DELETE', headers: hdr })).json();
    assert.strictEqual(mDel.ok, true);

    // 5. Code Review Engine catches secrets & stubs
    const crBad = await (await fetch(`${baseUrl}/api/v2/code-review`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ files: [{ path: 'app.js', content: 'const k = "AIzaSySecretKey12345678901234567890";' }] }),
    })).json();
    assert.strictEqual(crBad.review.passed, false);
    assert.ok(crBad.review.securityFindings.length > 0);

    // 6. Self-Verification blocks false success
    const svFail = await (await fetch(`${baseUrl}/api/v2/self-verify`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ exitCode: 1, output: '', error: 'Command failed' }),
    })).json();
    assert.strictEqual(svFail.verification.canDeliver, false);
    assert.strictEqual(svFail.verification.verdict, 'VERIFICATION_FAILED');

    const svOk = await (await fetch(`${baseUrl}/api/v2/self-verify`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ exitCode: 0, output: 'OK', expectedFiles: ['a.js'], actualFiles: ['a.js'] }),
    })).json();
    assert.strictEqual(svOk.verification.canDeliver, true);

    // 7. Custom Assistants & Dashboard
    const ast = await (await fetch(`${baseUrl}/api/v2/assistants`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ chatId: CHAT_A, name: 'مساعد العقارات', specialty: 'real_estate', instructions: 'ساعدني في إدارة العقارات' }),
    })).json();
    assert.strictEqual(ast.ok, true);

    const dash = await (await fetch(`${baseUrl}/api/v2/dashboard?chatId=${CHAT_A}`, { headers: hdr })).json();
    assert.strictEqual(dash.ok, true);
    assert.strictEqual(dash.server.status, 'Online');

    console.log('ALL V3 INTELLIGENCE TESTS PASSED (7/7)!');
  } finally {
    server.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
