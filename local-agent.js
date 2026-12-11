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

const MEDIA_EXT = /\.(jpe?g|png|gif|bmp|webp|heic|tiff?|svg|mp4|avi|mkv|mov|wmv|webm|m4v|flv)$/i;
const WRITE_RE = /(>|>>|\bdel\b|\berase\b|\brm\b|\brmdir\b|\bmove\b|\bcopy\b|\bxcopy\b|\bren\b|\bmkdir\b|\bmd\b|\btouch\b|\bpip\s+install|\bnpm\s+i|\bgit\s+clone|\bcurl\s+-o|\bwget\b)/i;

function pathTokens(cmd) {
  return (String(cmd || '').match(/(?:[A-Za-z]:[\\/][^\s"']*|%[A-Za-z_]+%[\\/][^\s"']*|\/[^\s"']+)/g) || []);
}

function outsideWorkspace(tok) {
  if (/%[A-Za-z_]+%/.test(tok)) return true; // env-based path: treat as outside, caller decides
  if (/^[A-Za-z]:[\\/]/.test(tok)) return !inside(tok);
  if (tok.startsWith('/')) return !inside(tok);
  return false;
}

// returns {media} | {jail} | null
function guardCommand(cmd) {
  const s = String(cmd || '');
  if (s.includes('..')) return { jail: 'خروج من المجلد بـ ..' };
  const toks = pathTokens(s);
  const media = toks.filter(t => MEDIA_EXT.test(t) && outsideWorkspace(t));
  if (media.length) return { media: media[0] };
  if (WRITE_RE.test(s)) {
    const bad = toks.filter(t => outsideWorkspace(t));
    if (bad.length) return { jail: 'الكتابة مسموحة جوه مجلد Instinct Workspace بس: ' + bad[0] };
  }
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
  const g = guardCommand(cmd);
  if (g && g.media) return { media: g.media };
  if (g && g.jail) return { jail: g.jail };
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
  const bad = unsafePath(rel);
  if (bad) return { stderr: 'مرفوض: ' + bad, code: 4 };
  const full = path.resolve(DIR, rel);
  if (!inside(rel)) return { stderr: 'مرفوض: الملف بره مجلد Instinct Workspace', code: 4 };
  let buf;
  try { buf = fs.readFileSync(full); } catch (e) { return { stderr: 'مش لاقي الملف: ' + rel, code: 1 }; }
  if (buf.length > 45 * 1024 * 1024) return { stderr: 'الملف أكبر من حد تليجرام (45 ميجا)', code: 1 };
  const j = await post('/api/agent/file', { name: path.basename(full), content_base64: buf.toString('base64'), caption: 'من الجهاز: ' + path.basename(full) });
  return { stdout: j.delivered ? 'الملف اتبعت في الشات: ' + path.basename(full) : 'الملف اتخزن بس الإرسال فشل: ' + (j.error || j.reason || ''), code: j.delivered ? 0 : 1 };
}

function unsafePath(rel) {
  const s2 = String(rel || '');
  if (/[A-Za-z]:[\\/]/.test(s2)) return 'مسار مطلق على ويندوز';
  if (/(^|[\s"'])\//.test(s2)) return 'مسار مطلق';
  if (s2.includes('..')) return 'خروج من المجلد بـ ..';
  return null;
}

function launchGui(rel) {
  const bad = unsafePath(rel);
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

function sh(cmd, args, opts) {
  return new Promise(resolve => {
    require('child_process').execFile(cmd, args, Object.assign({ cwd: DIR, env: childEnv(), timeout: 900000, maxBuffer: 8 * 1024 * 1024 }, opts || {}), (err, stdout, stderr) => {
      resolve({ code: err ? (err.code || 1) : 0, out: String(stdout || ''), err: String(stderr || '') + (err && err.killed ? '\n(timeout)' : '') });
    });
  });
}

async function buildExe(rel, outName) {
  const bad = unsafePath(rel);
  if (bad) return { stderr: 'مرفوض: ' + bad, code: 4 };
  if (!inside(rel)) return { stderr: 'مرفوض: الملف بره مجلد Instinct Workspace', code: 4 };
  const full = path.resolve(DIR, rel);
  if (!fs.existsSync(full)) return { stderr: 'مش لاقي الملف: ' + rel, code: 1 };
  const isWin = process.platform === 'win32';
  const py = isWin ? 'python' : 'python3';
  const venv = path.join(DIR, '.venv');
  const vpy = isWin ? path.join(venv, 'Scripts', 'python.exe') : path.join(venv, 'bin', 'python');
  const vpip = isWin ? path.join(venv, 'Scripts', 'pip.exe') : path.join(venv, 'bin', 'pip');
  const log = [];
  if (!fs.existsSync(vpy)) {
    const r = await sh(py, ['-m', 'venv', venv]);
    log.push('venv: exit ' + r.code + (r.err ? ' | ' + r.err.slice(-300) : ''));
    if (!fs.existsSync(vpy)) return { stderr: 'مش قادر أعمل بيئة بايثون جوه مجلد العمل.\n' + log.join('\n') + '\n' + r.err.slice(-600), code: 1 };
  }
  const inst = await sh(vpip, ['install', '--disable-pip-version-check', 'pyinstaller']);
  log.push('pip install: exit ' + inst.code);
  if (inst.code !== 0) return { stderr: 'فشل تثبيت pyinstaller (غالباً مفيش إنترنت أو pip ممنوع).\n' + (inst.err || inst.out).slice(-1200), code: 1 };
  // install any third-party imports into the same venv before building
  const src = fs.readFileSync(full, 'utf8');
  const mods = Array.from(new Set((src.match(/^\s*(?:from|import)\s+([A-Za-z_][A-Za-z0-9_]*)/gm) || []).map(m => m.replace(/^\s*(?:from|import)\s+/, ''))));
  const std = new Set(['os','sys','time','datetime','math','random','json','re','subprocess','pathlib','shutil','platform','tkinter','csv','sqlite3','threading','queue','collections','itertools','functools','typing','uuid','hashlib','base64','tempfile','socket','urllib','http','argparse','logging','decimal','statistics','string','glob','io','ctypes','webbrowser','textwrap','traceback','warnings','unittest','venv','zipfile','tarfile','gzip','pickle','copy','enum','dataclasses','contextlib','abc','asyncio','concurrent','multiprocessing','secrets','getpass','configparser','email','html','xml','struct','binascii','codecs','difflib','filecmp','fnmatch','fractions','gc','inspect','locale','numbers','operator','pdb','pprint','profile','pstats','select','shelve','shlex','signal','smtplib','ssl','stat','sysconfig','tokenize','unicodedata','weakref','zlib']);
  const third = mods.filter(m => !std.has(m));
  if (third.length) {
    const map = { PIL: 'pillow', customtkinter: 'customtkinter', PyQt5: 'PyQt5', PyQt6: 'PyQt6', PySide2: 'PySide2', PySide6: 'PySide6', cv2: 'opencv-python', yaml: 'pyyaml', bs4: 'beautifulsoup4', docx: 'python-docx', openpyxl: 'openpyxl', qrcode: 'qrcode', matplotlib: 'matplotlib', numpy: 'numpy', pandas: 'pandas', requests: 'requests' };
    const pkgs = third.map(m => map[m] || m);
    const pi = await sh(vpip, ['install', '--disable-pip-version-check'].concat(pkgs));
    log.push('pip extra: ' + pkgs.join(',') + ' exit ' + pi.code);
    if (pi.code !== 0) return { stderr: 'البرنامج محتاج مكتبات مش موجودة ومش قادر أنزّلها: ' + pkgs.join(', ') + '\n' + (pi.err || pi.out).slice(-1200) + '\nمش هبني ملف بايظ.', code: 1 };
  }
  const name = String(outName || path.basename(full, path.extname(full))).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40) || 'app';
  const b = await sh(vpy, ['-m', 'PyInstaller', '--onefile', '--windowed', '--noconfirm', '--name', name,
    '--distpath', path.join(DIR, 'dist'), '--workpath', path.join(DIR, 'build'), '--specpath', DIR, full]);
  log.push('build: exit ' + b.code);
  const exePath = path.join(DIR, 'dist', isWin ? name + '.exe' : name);
  if (b.code !== 0 || !fs.existsSync(exePath)) {
    return { stderr: 'فشل بناء الـ EXE.\n' + log.join('\n') + '\n\nآخر سطور من سجل البناء:\n' + (b.err || b.out).slice(-1500), code: 1 };
  }
  const size = fs.statSync(exePath).size;
  const out = fs.openSync(path.join(DIR, '.gui.log'), 'a');
  const child = require('child_process').spawn(exePath, [], { cwd: DIR, env: childEnv(), detached: true, stdio: ['ignore', out, out] });
  child.unref();
  const pid = child.pid;
  const alive = await new Promise(res => setTimeout(() => {
    try { process.kill(pid, 0); res(true); } catch (e) { res(false); }
  }, 2500));
  if (!alive) {
    let tail = '';
    try { tail = fs.readFileSync(path.join(DIR, '.gui.log'), 'utf8').slice(-900); } catch (e) {}
    return { stderr: 'الـ EXE اتبني بس قفل فوراً من غير ما يفتح نافذة (ممكن الانتي فيرس عزله).\nالملف: ' + exePath + '\n' + tail, code: 1 };
  }
  return { stdout: 'تم بناء الـ EXE وتشغيله.\nالملف: ' + exePath + '\nالحجم: ' + (size / 1048576).toFixed(2) + ' ميجا\nالعملية شغالة (pid ' + pid + ')', code: 0 };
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
        } else if (tc.startsWith('@build ')) {
          const restB = tc.slice(7).trim().split(/\s+/);
          const out = await buildExe(restB[0], restB[1]);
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
          if (out.media) await post('/api/agent/result', { id: task.id, stdout: '', stderr: 'الملف ده صورة/فيديو بره مجلد العمل: ' + out.media + '\nمش هيتم أي لمس ليه (فتح/قراءة/تعديل/حذف/نقل/إرسال) غير بموافقتك الصريحة للملف ده بالذات. اكتب: /approve ' + task.id, exit_code: 5, hostname: os.hostname() });
          else if (out.jail) await post('/api/agent/result', { id: task.id, stdout: '', stderr: 'مرفوض: ' + out.jail + ' - الشغل مسموح جوه مجلد Instinct Workspace بس.', exit_code: 4, hostname: os.hostname() });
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
