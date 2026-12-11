#!/usr/bin/env node
// Instinct Local Agent - runs tasks from the adeeb-ai bot on this machine.
// Usage: node local-agent.js --url https://adeeb-ai.onrender.com --token YOUR_TOKEN --dir C:\work
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : d; };
const BASE = String(arg('url', '')).replace(/\/$/, '');
const TOKEN = arg('token', '');
const DIR = path.resolve(arg('dir', './work'));
const DANGER = /\b(rm|rmdir|del|erase|format|mkfs|shutdown|reg\s+delete|pip\s+install|npm\s+i|npm\s+install|apt|choco|winget|curl\s+-o|Invoke-WebRequest)\b/i;

if (!BASE || !TOKEN) { console.error('محتاج --url و --token'); process.exit(1); }
fs.mkdirSync(DIR, { recursive: true });

function inside(p) {
  const full = path.resolve(DIR, p || '.');
  return full === DIR || full.startsWith(DIR + path.sep);
}

function run(task) {
  const cmd = String(task.command || '');
  if (DANGER.test(cmd)) return { refused: true };
  const isWin = process.platform === 'win32';
  const shell = isWin ? 'cmd.exe' : '/bin/sh';
  const flag = isWin ? ['/c', cmd] : ['-c', cmd];
  return new Promise(resolve => {
    execFile(shell, flag, { cwd: DIR, timeout: 120000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') + (err && err.killed ? '\n(timeout)' : ''), code: err ? (err.code || 1) : 0 });
    });
  });
}

async function post(p, body) {
  const r = await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-agent-token': TOKEN }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(p + ' ' + r.status);
  return r.json();
}

(async () => {
  console.log('Agent up. dir=' + DIR);
  for (;;) {
    try {
      const { task } = await post('/api/agent/poll', {});
      if (task) {
        console.log('task ' + task.id + ': ' + task.command);
        if (!inside('.')) throw new Error('jail');
        const out = await run(task);
        if (out.refused) {
          await post('/api/agent/result', { id: task.id, stdout: '', stderr: 'الأمر ده محتاج موافقة من الشات قبل التنفيذ.', exit_code: 3 });
        } else {
          await post('/api/agent/result', { id: task.id, stdout: out.stdout, stderr: out.stderr, exit_code: out.code });
        }
      }
    } catch (e) {
      console.error('agent loop', e.message);
    }
    await new Promise(r => setTimeout(r, 5000));
  }
})();
