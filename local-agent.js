#!/usr/bin/env node
// Instinct Local Agent - runs tasks from the adeeb-ai bot on this machine.
// Usage: node agent.js --url https://adeeb-ai.onrender.com --token YOUR_TOKEN --dir "Instinct Workspace"
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const VERSION = '1.0.0';
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : d; };
const BASE = String(arg('url', '')).replace(/\/$/, '');
const TOKEN = arg('token', '');
const DIR = path.resolve(arg('dir', './work'));
const DANGER = /\b(rm|rmdir|del|erase|format|mkfs|shutdown|reg\s+delete|pip\s+install|npm\s+i|npm\s+install|apt|choco|winget)\b/i;

if (!BASE || !TOKEN) { console.error('Missing --url or --token'); process.exit(1); }

const TMPDIR_W = path.join(path.resolve(arg('dir', './work')), '.tmp');
const LOGFILE = path.join(__dirname, 'agent-log.txt');
let logBroken = false;
function log(line) {
  if (logBroken) return;
  try { fs.appendFileSync(LOGFILE, new Date().toISOString() + ' ' + line + '\n'); }
  catch (e) { logBroken = true; console.error('(log disabled: ' + e.message + ')'); }
}

const LOCK = path.join(__dirname, 'agent.pid');
(function singleInstance() {
  let old = 0;
  try { old = parseInt(fs.readFileSync(LOCK, 'utf8'), 10) || 0; } catch (e) {}
  if (old && old !== process.pid) {
    let alive = false;
    try { process.kill(old, 0); alive = true; } catch (e) { alive = false; }
    if (alive) {
      console.log('Agent is already running (pid ' + old + '). Close that window first.');
      process.exit(0);
    }
  }
  try { fs.writeFileSync(LOCK, String(process.pid)); } catch (e) { console.error('(lock not written: ' + e.message + ')'); }
  const drop = () => { try { if (String(fs.readFileSync(LOCK, 'utf8')).trim() === String(process.pid)) fs.unlinkSync(LOCK); } catch (e) {} };
  process.on('exit', drop);
  process.on('SIGINT', () => { drop(); process.exit(0); });
  process.on('SIGTERM', () => { drop(); process.exit(0); });
})();

try { fs.mkdirSync(DIR, { recursive: true }); } catch (e) { console.error('Cannot create workspace folder: ' + e.message); process.exit(1); }

function childEnv() {
  try { fs.mkdirSync(TMPDIR_W, { recursive: true }); } catch (e) {}
  return Object.assign({}, process.env, { TMP: TMPDIR_W, TEMP: TMPDIR_W, TMPDIR: TMPDIR_W });
}

function unsafe(cmd) {
  const s = String(cmd || '');
  if (/[A-Za-z]:[\\/]/.test(s)) return 'مسار مطلق على ويندوز';
  if (/(^|[\s"'])\//.test(s)) return 'مسار مطلق';
  if (s.includes('..')) return 'خروج من المجلد بـ ..';
  return null;
}

function inside(p) {
  const full = path.resolve(DIR, p || '.');
  return full === DIR || full.startsWith(DIR + path.sep);
}

function disk() {
  try {
    const st = fs.statfsSync(DIR);
    const free = st.bavail * st.bsize, total = st.blocks * st.bsize;
    return Math.round(free / 1073741824) + ' جيجا فاضي من ' + Math.round(total / 1073741824) + ' جيجا';
  } catch (e) { return 'مش متاح'; }
}

function buildReport(connected) {
  const gb = n => Math.round(n / 1073741824 * 10) / 10;
  const load = os.loadavg ? os.loadavg()[0].toFixed(2) : '?';
  return [
    'النظام: ' + process.platform + ' ' + os.release() + (process.platform === 'win32' ? ' (Windows)' : ''),
    'المعمارية: ' + process.arch,
    'نسخة الوكيل: ' + VERSION,
    'نسخة Node: ' + process.version,
    'اسم الجهاز: ' + os.hostname(),
    'مجلد العمل: ' + DIR,
    'الاتصال: ' + (connected ? 'متصل بالبوت' : 'غير متصل'),
    'المعالجات: ' + os.cpus().length + ' نواة، الحمل ' + load,
    'الذاكرة: ' + gb(os.freemem()) + ' جيجا فاضية من ' + gb(os.totalmem()) + ' جيجا',
    'القرص: ' + disk(),
    'الوقت: ' + new Date().toISOString()
  ].join('\n');
}

function diskAscii() {
  try {
    const st = fs.statfsSync(DIR);
    const free = st.bavail * st.bsize, total = st.blocks * st.bsize;
    return Math.round(free / 1073741824) + ' GB free of ' + Math.round(total / 1073741824) + ' GB';
  } catch (e) { return 'not available'; }
}

function consoleReport(connected) {
  const gb = n => Math.round(n / 1073741824 * 10) / 10;
  const load = os.loadavg ? os.loadavg()[0].toFixed(2) : '?';
  return [
    'System: ' + process.platform + ' ' + os.release() + (process.platform === 'win32' ? ' (Windows)' : ''),
    'Arch: ' + process.arch,
    'Agent version: ' + VERSION,
    'Node version: ' + process.version,
    'Hostname: ' + os.hostname(),
    'Workspace: ' + DIR,
    'Connection: ' + (connected ? 'connected' : 'disconnected'),
    'CPU: ' + os.cpus().length + ' cores, load ' + load,
    'RAM: ' + gb(os.freemem()) + ' GB free of ' + gb(os.totalmem()) + ' GB',
    'Disk: ' + diskAscii(),
    'Time: ' + new Date().toISOString()
  ].join('\n');
}

function reportHash() {
  const stable = [process.platform, os.release(), process.arch, VERSION].join('|');
  return require('crypto').createHash('sha1').update(stable).digest('hex');
}

async function sendReport(connected) {
  const text = buildReport(connected);
  try { fs.writeFileSync(path.join(DIR, 'agent-report.txt'), text); } catch (e) { log('report file failed: ' + e.message); }
  console.log(consoleReport(connected));
  try { const j = await post('/api/agent/report', { report: text }); console.log('report sent: delivered=' + j.delivered); }
  catch (e) { console.error('report failed: ' + e.message); }
  try { fs.writeFileSync(path.join(DIR, '.agent-report-hash'), reportHash()); } catch (e) { log('hash write failed: ' + e.message); }
  return text;
}

function run(task) {
  const cmd = String(task.command || '');
  if (DANGER.test(cmd) && !task.approved) return { refused: true };
  const bad = unsafe(cmd);
  if (bad) return { jail: bad };
  const isWin = process.platform === 'win32';
  const shell = isWin ? 'cmd.exe' : '/bin/sh';
  const flag = isWin ? ['/c', cmd] : ['-c', cmd];
  return new Promise(resolve => {
    execFile(shell, flag, { cwd: DIR, env: childEnv(), timeout: 120000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') + (err && err.killed ? '\n(timeout)' : ''), code: err ? (err.code || 1) : 0 });
    });
  });
}

function safeName(n) {
  return String(n || 'file.bin').replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '_').slice(0, 120) || 'file.bin';
}

async function sendFile(rel) {
  const bad = unsafe(rel);
  if (bad) return { stderr: 'مرفوض: ' + bad, code: 4 };
  const full = path.resolve(DIR, rel);
  if (!inside(rel)) return { stderr: 'مرفوض: الملف بره مجلد Instinct Workspace', code: 4 };
  let buf;
  try { buf = fs.readFileSync(full); } catch (e) { return { stderr: 'مش لاقي الملف: ' + rel, code: 1 }; }
  if (buf.length > 45 * 1024 * 1024) return { stderr: 'الملف أكبر من حد تليجرام (45 ميجا)', code: 1 };
  const j = await post('/api/agent/file', { name: path.basename(full), content_base64: buf.toString('base64'), caption: 'من الجهاز: ' + path.basename(full) });
  return { stdout: j.delivered ? 'الملف اتبعت في الشات: ' + path.basename(full) : 'الملف اتخزن بس الإرسال فشل: ' + (j.error || j.reason || ''), code: j.delivered ? 0 : 1 };
}

function launchGui(rel) {
  const bad = unsafe(rel);
  if (bad) return Promise.resolve({ stderr: 'مرفوض: ' + bad, code: 4 });
  if (!inside(rel)) return Promise.resolve({ stderr: 'مرفوض: الملف بره مجلد Instinct Workspace', code: 4 });
  const full = path.resolve(DIR, rel);
  if (!fs.existsSync(full)) return Promise.resolve({ stderr: 'مش لاقي الملف: ' + rel, code: 1 });
  const logPath = path.join(DIR, '.gui.log');
  const isWin = process.platform === 'win32';
  const exe = isWin ? 'pythonw' : 'python3';
  return new Promise(resolve => {
    let child;
    try {
      const out = fs.openSync(logPath, 'a');
      child = require('child_process').spawn(exe, [full], { cwd: DIR, env: childEnv(), detached: true, stdio: ['ignore', out, out] });
    } catch (e) {
      return resolve({ stderr: 'مش قادر أفتح البرنامج: ' + e.message, code: 1 });
    }
    child.on('error', e => resolve({ stderr: 'مش قادر أشغل ' + exe + ': ' + e.message + (isWin ? ' (ممكن بايثون مش متثبت أو pythonw مش في المسار)' : ''), code: 1 }));
    child.unref();
    const pid = child.pid;
    setTimeout(() => {
      let alive = true;
      try { process.kill(pid, 0); } catch (e) { alive = false; }
      if (alive) return resolve({ stdout: 'تم فتح البرنامج في نافذة مستقلة.\nالملف: ' + full + '\nالعملية شغالة (pid ' + pid + ')', code: 0 });
      let tail = '';
      try { tail = fs.readFileSync(logPath, 'utf8').slice(-900); } catch (e) {}
      resolve({ stdout: '', stderr: 'البرنامج قفل فوراً من غير ما يفتح نافذة.\n' + (tail || '(مفيش تفاصيل)'), code: 1 });
    }, 2500);
  });
}

async function getFile(id, name) {
  const r = await fetch(BASE + '/api/agent/filedata?id=' + encodeURIComponent(id), { headers: { 'x-agent-token': TOKEN } });
  if (!r.ok) return { stderr: 'مش قادر أجيب الملف من السيرفر (' + r.status + ')', code: 1 };
  const j = await r.json();
  const target = path.join(DIR, safeName(name || j.name));
  fs.writeFileSync(target, Buffer.from(j.content_base64, 'base64'));
  return { stdout: 'الملف اتكتب: ' + target, code: 0 };
}

async function post(p, body) {
  const r = await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-agent-token': TOKEN }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(p + ' ' + r.status);
  return r.json();
}

(async () => {
  try { process.title = 'Instinct Local Agent'; } catch (e) {}
  console.log('Instinct Local Agent ' + VERSION + ' - workspace: ' + DIR);
  log('start pid=' + process.pid + ' dir=' + DIR);
  let connected = false, lastHash = '';
  try { lastHash = fs.readFileSync(path.join(DIR, '.agent-report-hash'), 'utf8').trim(); } catch (e) {}
  for (;;) {
    try {
      const { task } = await post('/api/agent/poll', {});
      if (!connected) {
        connected = true;
        try { process.title = 'Instinct Local Agent - متصل'; } catch (e) {}
        const h = reportHash();
        if (h !== lastHash) await sendReport(true);
      }
      if (task) {
        const tc = String(task.command).trim();
        if (tc.startsWith('@sendfile ')) {
          const out = await sendFile(tc.slice(10).trim());
          await post('/api/agent/result', { id: task.id, stdout: out.stdout || '', stderr: out.stderr || '', exit_code: out.code, hostname: os.hostname() });
        } else if (tc.startsWith('@putfile ')) {
          const rest = tc.slice(9).trim();
          const sp = rest.indexOf(' ');
          const fid = sp > 0 ? rest.slice(0, sp) : rest;
          const nm = sp > 0 ? rest.slice(sp + 1) : '';
          const out = await getFile(fid, nm);
          await post('/api/agent/result', { id: task.id, stdout: out.stdout || '', stderr: out.stderr || '', exit_code: out.code, hostname: os.hostname() });
        } else if (tc.startsWith('@gui ')) {
          const out = await launchGui(tc.slice(5).trim());
          await post('/api/agent/result', { id: task.id, stdout: out.stdout || '', stderr: out.stderr || '', exit_code: out.code, hostname: os.hostname() });
        } else if (tc === '@report') {
          await sendReport(true);
          await post('/api/agent/result', { id: task.id, stdout: 'تقرير الجهاز اتبعت في الشات.', stderr: '', exit_code: 0, hostname: os.hostname() });
        } else {
          console.log('task ' + task.id + ': ' + String(task.command).replace(/[^\x20-\x7E]/g, '?'));
          if (!inside('.')) throw new Error('jail');
          const out = await run(task);
          if (out.jail) await post('/api/agent/result', { id: task.id, stdout: '', stderr: 'مرفوض: ' + out.jail + ' - الشغل مسموح جوه مجلد Instinct Workspace بس.', exit_code: 4, hostname: os.hostname() });
          else if (out.refused) await post('/api/agent/result', { id: task.id, stdout: '', stderr: 'الأمر ده محتاج موافقة من الشات قبل التنفيذ.', exit_code: 3, hostname: os.hostname() });
          else await post('/api/agent/result', { id: task.id, stdout: out.stdout, stderr: out.stderr, exit_code: out.code, hostname: os.hostname() });
        }
      }
    } catch (e) {
      console.error('agent loop ' + e.message);
      log('loop error: ' + e.message);
      if (connected) { try { process.title = 'Instinct Local Agent - غير متصل'; } catch (e) {} }
      connected = false;
    }
    await new Promise(r => setTimeout(r, 5000));
  }
})();
