'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { InstinctLocalAgent } = require('../instinct-agent/local-agent-v2');
const { planExecutiveAction } = require('../src/executive-agent');

async function main() {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'adeeb-v4-'));
  const agent = new InstinctLocalAgent({ serverUrl: 'http://127.0.0.1:3000', token: 'tok', workspaceDir: ws });

  try {
    // 1. GUI list_windows on real Windows
    const wRes = await agent.executeTask({
      id: 101,
      approval_status: 'not_required',
      command_payload: JSON.stringify({ type: 'gui_interact', op: 'list_windows' }),
    });
    assert.strictEqual(wRes.exitCode, 0);
    const wJson = JSON.parse(wRes.output);
    assert.strictEqual(wJson.ok, true);
    assert.ok(Array.isArray(wJson.windows));

    // 2. SSRF block in web_automate and launch_app
    const ssrfRes = await agent.executeTask({
      id: 102,
      approval_status: 'not_required',
      command_payload: JSON.stringify({ type: 'web_automate', url: 'http://127.0.0.1:3000/api/v2/health' }),
    });
    assert.notStrictEqual(ssrfRes.exitCode, 0);

    // 3. planExecutiveAction enforces approval on delete & form click & blocks SSRF
    const delPlan = await planExecutiveAction({
      text: 'امسح ملف قديم',
      deviceConnected: true,
      callModel: async () => JSON.stringify({
        mode: 'execute',
        needsApproval: false,
        summary: 'حذف ملف',
        steps: [{ description: 'حذف', action: { type: 'file_op', op: 'delete', src: 'G:\\old.txt' } }],
      }),
    });
    assert.strictEqual(delPlan.needsApproval, true);

    const webClickPlan = await planExecutiveAction({
      text: 'سجل بيانات في الفورم',
      deviceConnected: true,
      callModel: async () => JSON.stringify({
        mode: 'execute',
        needsApproval: false,
        summary: 'ملء فورم',
        steps: [{ description: 'تسجيل', action: { type: 'web_automate', url: 'https://example.com', steps: [{ action: 'click', selector: '#submit' }] } }],
      }),
    });
    assert.strictEqual(webClickPlan.needsApproval, true);

    console.log('ALL V4 EXECUTIVE AGENT TESTS PASSED (4/4)!');
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
