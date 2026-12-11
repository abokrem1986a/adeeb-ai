#!/usr/bin/env node
// Instinct Local Agent - runs tasks from the adeeb-ai bot on this machine.
// Usage: node agent.js --url https://adeeb-ai.onrender.com --token YOUR_TOKEN --dir "Instinct Workspace"
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const VERSION = '1.9.3';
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
      console.log('Replacing an older copy of the agent (pid ' + old + ')...');
      try { log('replacing stale pid ' + old); } catch (e) {}
      try {
        if (process.platform === 'win32') require('child_process').execFileSync('taskkill', ['/f', '/pid', String(old)], { stdio: 'ignore' });
        else process.kill(old, 'SIGKILL');
      } catch (e) { console.log('could not stop the old copy: ' + e.message); }
      try { fs.unlinkSync(LOCK); } catch (e) {}
      const t0 = Date.now();
      while (Date.now() - t0 < 3000) {
        let still = true;
        try { process.kill(old, 0); } catch (e) { still = false; }
        if (!still) break;
      }
      console.log('Older copy stopped. Starting the new one.');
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

// ===================== Computer Use (CU) — vision + real input =====================
const CU_DIR = path.join(DIR, '.cu');
const CU_PS1 = path.join(CU_DIR, 'cu.ps1');
const CU_PS = "param([string]$Op='shot',[int]$X=0,[int]$Y=0,[int]$X2=0,[int]$Y2=0,[string]$Text='',[string]$Key='',[int]$Amount=3,[string]$Target='',[string]$Out='')\n$ErrorActionPreference = 'Stop'\nAdd-Type -AssemblyName System.Windows.Forms\nAdd-Type -AssemblyName System.Drawing\nAdd-Type -Namespace CU -Name N -MemberDefinition @'\n[DllImport(\"user32.dll\")] public static extern bool SetProcessDPIAware();\n[DllImport(\"user32.dll\")] public static extern bool SetCursorPos(int X, int Y);\n[DllImport(\"user32.dll\")] public static extern void mouse_event(uint f, uint dx, uint dy, int d, System.UIntPtr e);\n[DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(System.IntPtr h);\n[DllImport(\"user32.dll\")] public static extern bool ShowWindow(System.IntPtr h, int c);\n[DllImport(\"user32.dll\")] public static extern System.IntPtr GetForegroundWindow();\n'@\n[CU.N]::SetProcessDPIAware() | Out-Null\n\nfunction DoShot($outPath) {\n  if (Get-Process LogonUI -ErrorAction SilentlyContinue) { return 'LOCKED' }\n  $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen\n  $bmp = New-Object System.Drawing.Bitmap $vs.Width, $vs.Height\n  $g = [System.Drawing.Graphics]::FromImage($bmp)\n  $g.CopyFromScreen($vs.Left, $vs.Top, 0, 0, $bmp.Size)\n  $maxW = 1440\n  $iw = [Math]::Min($maxW, $vs.Width)\n  $ih = [int][Math]::Round($vs.Height * $iw / $vs.Width)\n  $sm = New-Object System.Drawing.Bitmap $iw, $ih\n  $g2 = [System.Drawing.Graphics]::FromImage($sm)\n  $g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic\n  $g2.DrawImage($bmp, 0, 0, $iw, $ih)\n  $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }\n  $ep = New-Object System.Drawing.Imaging.EncoderParameters 1\n  $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 72\n  $sm.Save($outPath, $codec, $ep)\n  $g.Dispose(); $g2.Dispose(); $bmp.Dispose(); $sm.Dispose()\n  $fg = [CU.N]::GetForegroundWindow()\n  $sb = New-Object System.Text.StringBuilder 512\n  $null = [void][CU.N]::GetForegroundWindow()\n  $title = ''\n  try {\n    $p = Get-Process | Where-Object { $_.MainWindowHandle -eq $fg } | Select-Object -First 1\n    if ($p) { $title = $p.ProcessName + ' :: ' + $p.MainWindowTitle }\n  } catch {}\n  return \"$($vs.Left),$($vs.Top)|$($vs.Width)x$($vs.Height)|$($iw)x$($ih)|$title\"\n}\n\nswitch ($Op) {\n  'shot' { DoShot $Out }\n  'move' { [CU.N]::SetCursorPos($X, $Y) | Out-Null; \"OK\" }\n  'click' {\n    [CU.N]::SetCursorPos($X, $Y) | Out-Null\n    Start-Sleep -Milliseconds 60\n    [CU.N]::mouse_event(0x0002, 0, 0, 0, [System.UIntPtr]::Zero)\n    Start-Sleep -Milliseconds 40\n    [CU.N]::mouse_event(0x0004, 0, 0, 0, [System.UIntPtr]::Zero)\n    \"OK\"\n  }\n  'dclick' {\n    [CU.N]::SetCursorPos($X, $Y) | Out-Null\n    Start-Sleep -Milliseconds 60\n    1..2 | ForEach-Object {\n      [CU.N]::mouse_event(0x0002, 0, 0, 0, [System.UIntPtr]::Zero)\n      Start-Sleep -Milliseconds 35\n      [CU.N]::mouse_event(0x0004, 0, 0, 0, [System.UIntPtr]::Zero)\n      Start-Sleep -Milliseconds 80\n    }\n    \"OK\"\n  }\n  'rclick' {\n    [CU.N]::SetCursorPos($X, $Y) | Out-Null\n    Start-Sleep -Milliseconds 60\n    [CU.N]::mouse_event(0x0008, 0, 0, 0, [System.UIntPtr]::Zero)\n    Start-Sleep -Milliseconds 40\n    [CU.N]::mouse_event(0x0010, 0, 0, 0, [System.UIntPtr]::Zero)\n    \"OK\"\n  }\n  'drag' {\n    [CU.N]::SetCursorPos($X, $Y) | Out-Null\n    Start-Sleep -Milliseconds 80\n    [CU.N]::mouse_event(0x0002, 0, 0, 0, [System.UIntPtr]::Zero)\n    $steps = 14\n    for ($i = 1; $i -le $steps; $i++) {\n      $nx = [int]($X + ($X2 - $X) * $i / $steps)\n      $ny = [int]($Y + ($Y2 - $Y) * $i / $steps)\n      [CU.N]::SetCursorPos($nx, $ny) | Out-Null\n      Start-Sleep -Milliseconds 25\n    }\n    [CU.N]::mouse_event(0x0004, 0, 0, 0, [System.UIntPtr]::Zero)\n    \"OK\"\n  }\n  'scroll' {\n    $d = -120 * $Amount\n    [CU.N]::mouse_event(0x0800, 0, 0, $d, [System.UIntPtr]::Zero)\n    \"OK\"\n  }\n  'type' {\n    Set-Clipboard -Value $Text\n    Start-Sleep -Milliseconds 180\n    [System.Windows.Forms.SendKeys]::SendWait('^v')\n    if ($Amount -eq 1) { Start-Sleep -Milliseconds 350; Set-Clipboard -Value ' ' }\n    \"OK\"\n  }\n  'key' {\n    [System.Windows.Forms.SendKeys]::SendWait($Key)\n    \"OK\"\n  }\n  'focus' {\n    $p = Get-Process | Where-Object { $_.MainWindowTitle -and ($_.MainWindowTitle -match $Target -or $_.ProcessName -match $Target) } | Select-Object -First 1\n    if (-not $p) { \"NOTFOUND\" }\n    else {\n      [CU.N]::ShowWindow($p.MainWindowHandle, 9) | Out-Null\n      [CU.N]::SetForegroundWindow($p.MainWindowHandle) | Out-Null\n      \"OK|\" + $p.ProcessName + ' :: ' + $p.MainWindowTitle\n    }\n  }\n  'launch' {\n    $cands = @()\n    switch -Regex ($Target) {\n      '^(chrome|\u0643\u0631\u0648\u0645|\u062c\u0648\u062c\u0644 \u0643\u0631\u0648\u0645)$' { $cands = @(\"$env:ProgramFiles\\Google\\Chrome\\Application\\chrome.exe\", \"${env:ProgramFiles(x86)}\\Google\\Chrome\\Application\\chrome.exe\", \"$env:LOCALAPPDATA\\Google\\Chrome\\Application\\chrome.exe\") }\n      '^(edge|\u0625\u064a\u062f\u062c|\u0627\u062f\u062c|\u0627\u064a\u062f\u062c|msedge)$' { $cands = @(\"$env:ProgramFiles\\Microsoft\\Edge\\Application\\msedge.exe\", \"${env:ProgramFiles(x86)}\\Microsoft\\Edge\\Application\\msedge.exe\") }\n      '^(explorer|\u0645\u0633\u062a\u0643\u0634\u0641)$' { $cands = @(\"C:\\Windows\\explorer.exe\") }\n      default { $cands = @() }\n    }\n    $exe = $cands | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1\n    if ($exe) { Start-Process -FilePath $exe; \"OK|$exe\" }\n    elseif ($Target -match '^(https?://|www\\.)') { Start-Process $Target; \"OK|$Target\" }\n    else { Start-Process $Target; \"OK|$Target\" }\n  }\n  'windows' {\n    (Get-Process | Where-Object { $_.MainWindowTitle } | Select-Object -First 30 | ForEach-Object { $_.ProcessName + ' :: ' + $_.MainWindowTitle }) -join \"`n\"\n  }\n  'info' {\n    $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen\n    \"screen=$($vs.Width)x$($vs.Height) user=$env:USERNAME host=$env:COMPUTERNAME ps=$($PSVersionTable.PSVersion)\"\n  }\n  default { \"ERR unknown op $Op\" }\n}\n";
const CU_MAX_STEPS = Number(process.env.CU_MAX_STEPS || 22);
const CU_DRY = process.env.CU_DRY === '1';
let cuPrepared = false;

function cuPrep() {
  if (cuPrepared) return;
  try { fs.mkdirSync(CU_DIR, { recursive: true }); } catch (e) {}
  try { fs.writeFileSync(CU_PS1, CU_PS, 'utf8'); } catch (e) { log('cu ps1 write: ' + e.message); }
  cuPrepared = true;
}

function cuPS(args) {
  cuPrep();
  const isWin = process.platform === 'win32';
  const exe = isWin ? 'powershell.exe' : 'pwsh';
  const full = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', CU_PS1].concat(args);
  return new Promise(resolve => {
    execFile(exe, full, { cwd: CU_DIR, timeout: 70000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || '').trim(), err: (String(stderr || '').trim() || (err ? String(err.message || '') : '')) });
    });
  });
}

async function cuGet(p) {
  const r = await fetch(BASE + p, { headers: { 'x-agent-token': TOKEN } });
  if (!r.ok) throw new Error(p + ' ' + r.status);
  return r.json();
}

const CU_KEYS = {
  enter: '{ENTER}', return: '{ENTER}', tab: '{TAB}', esc: '{ESC}', escape: '{ESC}',
  space: ' ', backspace: '{BACKSPACE}', delete: '{DELETE}', del: '{DELETE}',
  up: '{UP}', down: '{DOWN}', left: '{LEFT}', right: '{RIGHT}',
  home: '{HOME}', end: '{END}', pgup: '{PGUP}', pgdn: '{PGDN}', pageup: '{PGUP}', pagedown: '{PGDN}',
  'ctrl+l': '^l', 'ctrl+t': '^t', 'ctrl+w': '^w', 'ctrl+a': '^a', 'ctrl+c': '^c', 'ctrl+v': '^v',
  'ctrl+x': '^x', 'ctrl+z': '^z', 'ctrl+s': '^s', 'ctrl+f': '^f', 'ctrl+n': '^n', 'ctrl+r': '^r',
  'ctrl+shift+t': '^+t', 'alt+f4': '%{F4}', 'alt+tab': '%{TAB}', 'alt+left': '%{LEFT}', 'alt+right': '%{RIGHT}',
  'shift+tab': '+{TAB}', 'ctrl+plus': '^{ADD}', 'ctrl+minus': '^{SUBTRACT}'
};
function cuKeyToken(k) {
  const s = String(k || '').toLowerCase().trim();
  if (CU_KEYS[s]) return CU_KEYS[s];
  if (/^f([1-9]|1[0-2])$/.test(s)) return '{' + s.toUpperCase() + '}';
  if (s.length === 1) return s;
  return '';
}

async function cuShot() {
  const f = path.join(CU_DIR, 'shot.jpg');
  if (process.env.CU_SHOT_FILE) {
    try { cuPrep(); fs.copyFileSync(process.env.CU_SHOT_FILE, f); } catch (e) { return { error: 'test shot: ' + e.message }; }
    return { file: f, ox: 0, oy: 0, sw: 1920, sh: 1080, w: 1440, h: 810, title: 'test window', bytes: 1 };
  }

  if (process.env.CU_SHOT_FILE) {
    try { cuPrep(); fs.copyFileSync(process.env.CU_SHOT_FILE, f); } catch (e) { return { error: 'test shot: ' + e.message }; }
    return { file: f, sw: 1920, sh: 1080, w: 1440, h: 810, title: 'test window', bytes: 1 };
  }
  const r = await cuPS(['-Op', 'shot', '-Out', f]);
  if (/\bLOCKED\b/.test(r.out)) return { error: 'شاشة الجهاز مقفولة (Lock). افتح القفل من الجهاز نفسه وأنا أكمل.' };
  const allm = String(r.out).match(/(-?\d+),(-?\d+)\|(\d+)x(\d+)\|(\d+)x(\d+)\|?([\s\S]*)/g);
  const m = allm && allm.length ? /(-?\d+),(-?\d+)\|(\d+)x(\d+)\|(\d+)x(\d+)\|?([\s\S]*)/.exec(allm[allm.length - 1]) : null;
  if (!m) return { error: 'الشاشة مش راضية تتصور: ' + (r.err || r.out || 'مفيش رد').slice(0, 300) };
  let size = 0;
  try { size = fs.statSync(f).size; } catch (e) { return { error: 'مفيش ملف صورة: ' + e.message }; }
  if (!size) return { error: 'الصورة طلعت فاضية' };
  return { file: f, ox: Number(m[1]), oy: Number(m[2]), sw: Number(m[3]), sh: Number(m[4]), w: Number(m[5]), h: Number(m[6]), title: String(m[7] || '').trim(), bytes: size };
}

async function cuWindows() {
  const r = await cuPS(['-Op', 'windows']);
  return r.ok ? r.out.slice(0, 1200) : '';
}

async function cuAct(a, shot) {
  const t = String((a && a.type) || '').toLowerCase();
  if (CU_DRY) return { ok: true, note: '(تجريبي) ' + t };
  const ox = Number(shot.ox) || 0, oy = Number(shot.oy) || 0;
  const scx = v => ox + Math.round(Number(v) * shot.sw / shot.w);
  const scy = v => oy + Math.round(Number(v) * shot.sh / shot.h);
  if (t === 'click' || t === 'double_click' || t === 'right_click' || t === 'move' || t === 'drag') {
    const x = scx(a.x), y = scy(a.y);
    if (!isFinite(x) || !isFinite(y)) return { ok: false, note: 'إحداثيات غلط' };
    let op = 'click';
    if (t === 'double_click') op = 'dclick';
    else if (t === 'right_click') op = 'rclick';
    else if (t === 'move') op = 'move';
    else if (t === 'drag') op = 'drag';
    const args = ['-Op', op, '-X', String(x), '-Y', String(y)];
    if (op === 'drag') args.push('-X2', String(scx(a.x2)), '-Y2', String(scy(a.y2)));
    const r = await cuPS(args);
    return { ok: r.ok && !/^ERR/.test(r.out), note: op + ' عند ' + x + ',' + y + (r.ok ? '' : ' — ' + r.err) };
  }
  if (t === 'type') {
    const text = String(a.text || '');
    if (!text) return { ok: false, note: 'مفيش نص' };
    const r = await cuPS(['-Op', 'type', '-Text', text, '-Amount', a.sensitive ? '1' : '0']);
    return { ok: r.ok, note: 'كتب ' + (a.sensitive ? '[نص حساس — مش بيتسجل]' : text.slice(0, 60)) };
  }
  if (t === 'key') {
    const tok = cuKeyToken(a.key);
    if (!tok) return { ok: false, note: 'زرار مش معروف: ' + String(a.key || '') };
    const r = await cuPS(['-Op', 'key', '-Key', tok]);
    return { ok: r.ok, note: 'زرار ' + a.key };
  }
  if (t === 'scroll') {
    const n = Math.max(-10, Math.min(10, Number(a.amount || 3)));
    const r = await cuPS(['-Op', 'scroll', '-Amount', String(n)]);
    return { ok: r.ok, note: 'تمرير ' + n };
  }
  if (t === 'focus') {
    const r = await cuPS(['-Op', 'focus', '-Target', String(a.target || '')]);
    return { ok: r.ok && r.out !== 'NOTFOUND', note: r.out === 'NOTFOUND' ? 'مفيش نافذة بالاسم ده' : ('ركّز على ' + r.out.replace(/^OK\|/, '')) };
  }
  if (t === 'launch') {
    const r = await cuPS(['-Op', 'launch', '-Target', String(a.target || '')]);
    await new Promise(res => setTimeout(res, 2500));
    return { ok: r.ok, note: 'فتح ' + String(a.target || '') + (r.ok ? '' : ' — ' + r.err) };
  }
  if (t === 'wait') {
    await new Promise(res => setTimeout(res, 1500));
    return { ok: true, note: 'استنى' };
  }
  return { ok: false, note: 'نوع حركة مش معروف: ' + t };
}

async function cuSendShot(file, caption) {
  try {
    const buf = fs.readFileSync(file);
    if (buf.length > 44 * 1024 * 1024) return false;
    const j = await post('/api/agent/file', { name: 'cu-' + Date.now() + '.jpg', content_base64: buf.toString('base64'), caption: String(caption || '').slice(0, 800) });
    return Boolean(j && j.delivered);
  } catch (e) { log('cu shot send: ' + e.message); return false; }
}

async function cuConfirm(step, say, action) {
  const text = 'محتاج موافقتك قبل خطوة خطرة (خطوة ' + step + '):\n' + String(say || '').slice(0, 300) +
    '\nالحركة: ' + String((action && action.type) || '') + ' ' + String((action && action.target) || '') + (action && action.text ? ' "' + String(action.text).slice(0, 120) + '"' : '');
  let id = 0;
  try {
    const j = await post('/api/agent/confirm', { text, kind: 'cu' });
    id = Number(j && j.id) || 0;
  } catch (e) { return { ok: false, note: 'مش قادر أبعت طلب الموافقة: ' + e.message }; }
  if (!id) return { ok: false, note: 'طلب الموافقة اتبعت من غير رقم' };
  const until = Date.now() + 180000;
  while (Date.now() < until) {
    await new Promise(r => setTimeout(r, 3000));
    try {
      const st = await cuGet('/api/agent/confirm?id=' + id);
      if (st && st.status === 'yes') return { ok: true, note: 'اتوافق' };
      if (st && st.status === 'no') return { ok: false, note: 'اترفض', denied: true };
    } catch (e) { /* keep waiting */ }
  }
  return { ok: false, note: 'مفيش رد على طلب الموافقة' };
}

async function cuRun(goal) {
  const g = String(goal || '').trim().slice(0, 1200);
  if (!g) return { stdout: '', stderr: 'اكتب المهمة بعد @cu', code: 1 };
  const hist = [];
  const said = [];
  let lastShot = null;
  for (let step = 1; step <= CU_MAX_STEPS; step++) {
    const shot = await cuShot();
    if (shot.error) return { stdout: '', stderr: shot.error, code: 1 };
    lastShot = shot;
    let r = null, lastErr = '';
    for (let attempt = 0; attempt < 2 && !r; attempt++) {
      try {
        r = await post('/api/agent/cu-step', {
          goal: g, step,
          hist: hist.slice(-8),
          image: fs.readFileSync(shot.file).toString('base64'),
          iw: shot.w, ih: shot.h, sw: shot.sw, sh: shot.sh,
          title: shot.title,
          windows: step === 1 ? await cuWindows() : ''
        });
      } catch (e) { lastErr = e.message; }
    }
    if (!r) return { stdout: said.join('\n'), stderr: 'السيرفر مش راضي يرد على خطوة الرؤية: ' + lastErr, code: 1 };
    if (r.error) return { stdout: said.join('\n'), stderr: 'خطوة الرؤية فشلت: ' + String(r.error).slice(0, 300), code: 1 };
    const a = r.action || {};
    const say = String(r.say || '').slice(0, 300);
    if (say) said.push('• ' + say);
    if (r.done || String(a.type).toLowerCase() === 'done') {
      const cap = 'خلصت: ' + String(r.result || say || g).slice(0, 700);
      await cuSendShot(shot.file, cap);
      return { stdout: (said.join('\n') + '\n\nالنتيجة: ' + String(r.result || say || '') + '\n(عدد الخطوات: ' + step + ')'), stderr: '', code: 0 };
    }
    if (String(a.risk || '').toLowerCase() === 'high') {
      const c = await cuConfirm(step, say, a);
      if (!c.ok) {
        await cuSendShot(shot.file, 'وقفت: ' + c.note);
        return { stdout: said.join('\n'), stderr: 'الخطوة الخطرة ما اتنفذتش — ' + c.note, code: c.denied ? 6 : 7 };
      }
    }
    const ex = await cuAct(a, shot);
    hist.push({ step, act: String(a.type || '') + (a.target ? ' ' + a.target : '') + (a.key ? ' ' + a.key : ''), note: String(ex.note || '').slice(0, 160), ok: ex.ok });
    if (!ex.ok) hist.push({ step, act: 'retry', note: 'الحركة فشلت: ' + String(ex.note || '') });
    log('cu step ' + step + ' ' + String(a.type) + ' -> ' + (ex.ok ? 'ok' : 'fail') + ' ' + String(ex.note || '').slice(0, 80));
    if (step % 5 === 0) await cuSendShot(shot.file, 'خطوة ' + step + ': ' + say);
  }
  if (lastShot) await cuSendShot(lastShot.file, 'وصلت لحد الخطوات (' + CU_MAX_STEPS + ') من غير ما أخلص المهمة.');
  return { stdout: said.join('\n'), stderr: 'المهمة ما خلصتش في ' + CU_MAX_STEPS + ' خطوة. آخر حالة محفوظة فوق.', code: 8 };
}
// =================== end Computer Use ===================

function run(task) {
  const cmd = String(task.command || '');
  if (DANGER.test(cmd) && !task.approved) return { refused: true };
  const g = guardCommand(cmd);
  if (g && g.media) return { media: g.media };
  if (g && g.jail && !task.approved) return { jail: g.jail };
  const isWin = process.platform === 'win32';
  let shell = isWin ? 'cmd.exe' : '/bin/sh';
  let flag = isWin ? ['/c', cmd] : ['-c', cmd];
  if (isWin && /["&|]/.test(cmd)) {
    try {
      const tmp = path.join(DIR, '.tmp', 'task_' + Date.now() + '.cmd');
      fs.mkdirSync(path.dirname(tmp), { recursive: true });
      fs.writeFileSync(tmp, '@echo off\r\n' + cmd + '\r\n', 'utf8');
      flag = ['/c', tmp];
    } catch (e) { log('tmp cmd failed: ' + e.message); }
  }
  return new Promise(resolve => {
    execFile(shell, flag, { cwd: DIR, env: childEnv(), timeout: 900000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') + (err && err.killed ? '\n(timeout)' : ''), code: err ? (err.code || 1) : 0 });
    });
  });
}

function safeName(n) {
  return String(n || 'file.bin').replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '_').slice(0, 120) || 'file.bin';
}

async function sendFile(rel) {
  const raw = String(rel || '').trim();
  const isAbs = /^[A-Za-z]:[\\/]/.test(raw) || /^[\\/]/.test(raw);
  if (raw.includes('..')) return { stderr: 'مرفوض: خروج من المجلد بـ ..', code: 4 };
  if (!isAbs) {
    const bad = unsafePath(raw);
    if (bad) return { stderr: 'مرفوض: ' + bad, code: 4 };
    if (!inside(raw)) return { stderr: 'مرفوض: الملف بره مجلد Instinct Workspace', code: 4 };
  }
  const full = isAbs ? path.resolve(raw) : path.resolve(DIR, raw);
  if (isAbs && !inside(full) && MEDIA_EXT.test(full)) return { stderr: 'الملف ده صورة/فيديو بره مجلد العمل، ومحتاج موافقتك الصريحة للملف ده بالذات قبل أي لمس.', code: 5 };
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

function walkFind(roots, target, maxDepth) {
  const hits = [];
  const started = Date.now();
  for (const root of roots) {
    const stack = [{ dir: root, d: 0 }];
    while (stack.length) {
      if (Date.now() - started > 45000 || hits.length >= 6) return hits;
      const it = stack.pop();
      let ents;
      try { ents = fs.readdirSync(it.dir, { withFileTypes: true }); } catch (e) { continue; }
      for (const e of ents) {
        const full = path.join(it.dir, e.name);
        if (e.isFile() && e.name.toLowerCase() === target.toLowerCase()) hits.push(full);
        else if (e.isDirectory() && it.d < maxDepth && !/^(node_modules|\$Recycle\.Bin|System Volume Information|\.git)$/i.test(e.name)) stack.push({ dir: full, d: it.d + 1 });
      }
    }
  }
  return hits;
}

function listDir(dir) { try { return fs.readdirSync(dir).filter(function (n) { return n.charAt(0) !== '.'; }).slice(0, 40); } catch (e) { return []; } }
function readJsonSafe(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } }

function diagAndroid() {
  const roots = ['G:\\', 'G:\\Program Files', 'G:\\Program Files (x86)', 'G:\\Android', 'G:\\Studio', 'G:\\Apps', 'G:\\Users',
    process.env.LOCALAPPDATA || '', process.env.APPDATA || ''].filter(Boolean);
  const out = [];
  out.push('ROOTS: ' + roots.join(' | '));
  const studio = walkFind(roots, 'product-info.json', 4);
  out.push('STUDIO product-info.json: ' + (studio.length ? studio.join(' ; ') : 'NOT FOUND'));
  if (studio.length) {
    const j = readJsonSafe(studio[0]) || {};
    out.push('STUDIO version: ' + (j.version || '?') + ' build ' + (j.buildNumber || '?') + ' at ' + path.dirname(studio[0]));
    const jbr = path.join(path.dirname(studio[0]), 'jbr', 'release');
    try { out.push('STUDIO jbr: ' + fs.readFileSync(jbr, 'utf8').split('\n').slice(0, 3).join(' | ').slice(0, 200)); } catch (e) {}
  }
  const sdkMgr = walkFind(roots, 'sdkmanager.bat', 5);
  out.push('sdkmanager.bat: ' + (sdkMgr.length ? sdkMgr.join(' ; ') : 'NOT FOUND'));
  let sdkRoot = '';
  for (const q of sdkMgr) { const r = path.dirname(path.dirname(q)); if (fs.existsSync(path.join(r, 'platforms')) || fs.existsSync(path.join(r, 'build-tools'))) { sdkRoot = r; break; } }
  if (!sdkRoot) {
    const cands = ['G:\\Android\\Sdk', 'G:\\Android\\sdk', 'G:\\Sdk', (process.env.LOCALAPPDATA || '') + '\\Android\\Sdk'];
    for (const cand of cands) { if (cand && fs.existsSync(path.join(cand, 'platforms'))) { sdkRoot = cand; break; } }
  }
  out.push('SDK root: ' + (sdkRoot || 'NOT FOUND'));
  if (sdkRoot) {
    out.push('SDK platforms: ' + listDir(path.join(sdkRoot, 'platforms')).join(', '));
    out.push('SDK build-tools: ' + listDir(path.join(sdkRoot, 'build-tools')).join(', '));
    out.push('SDK cmdline-tools: ' + listDir(path.join(sdkRoot, 'cmdline-tools')).join(', '));
  }
  const projs = walkFind(['G:\\'], 'settings.gradle.kts', 4).concat(walkFind(['G:\\'], 'settings.gradle', 4));
  out.push('PROJECTS: ' + (projs.length ? projs.slice(0, 8).join(' ; ') : 'NONE FOUND'));
  const props = walkFind(roots, 'gradle-wrapper.properties', 6);
  out.push('GRADLE wrapper: ' + (props.length ? props.slice(0, 5).map(function (f) { try { const m = fs.readFileSync(f, 'utf8').match(/distributionUrl=.*/); return f + ' -> ' + (m ? m[0] : ''); } catch (e) { return f; } }).join(' ; ') : 'NONE'));
  out.push('JAVA_HOME: ' + (process.env.JAVA_HOME || '(unset)') + ' | ANDROID_HOME: ' + (process.env.ANDROID_HOME || '(unset)') + ' | ANDROID_SDK_ROOT: ' + (process.env.ANDROID_SDK_ROOT || '(unset)'));
  return out.join('\n');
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

const SELF = __filename;
const PREV = path.join(__dirname, 'agent.prev.js');
const MARK = path.join(__dirname, '.update-pending');

async function sha256File(f) {
  return new Promise((resolve, reject) => {
    const h = require('crypto').createHash('sha256');
    const st = fs.createReadStream(f);
    st.on('data', d => h.update(d));
    st.on('end', () => resolve(h.digest('hex')));
    st.on('error', reject);
  });
}

function restartSelf() {
  try { const l = path.join(__dirname, 'agent.pid'); if (fs.existsSync(l) && String(fs.readFileSync(l, 'utf8')).trim() === String(process.pid)) fs.unlinkSync(l); } catch (e) {}
  const args = process.argv.slice(2);
  const isWin = process.platform === 'win32';
  if (isWin) {
    // detached respawn: no cmd/start (it mangled paths with spaces) and no taskkill of
    // the parent console (it killed the new process with it)
    let child = null;
    try {
      child = require('child_process').spawn(process.execPath, [SELF].concat(args), { cwd: __dirname, detached: true, stdio: 'ignore', env: process.env, windowsHide: false });
      child.unref();
      log('respawned detached pid ' + child.pid);
      try { fs.writeFileSync(path.join(__dirname, 'agent.pid'), String(child.pid)); } catch (e) {}
    } catch (e) {
      log('restart spawn failed: ' + e.message);
      console.error('restart spawn failed: ' + e.message);
      return;
    }
    setTimeout(function () {
      let alive = true;
      try { process.kill(child.pid, 0); } catch (e) { alive = false; }
      if (!alive) { log('new process died right after spawn, keeping the old one running'); console.error('respawn died, staying up'); return; }
      process.exit(0);
    }, 1500);
    return;
  }
  const child = require('child_process').spawn(process.execPath, [SELF].concat(args), { cwd: process.cwd(), detached: true, stdio: 'ignore', env: process.env });
  child.unref();
  process.exit(0);
}

let lastBeat = 0;

function cmpVer(a, b) {
  const pa = String(a || '').split('.').map(x => parseInt(x, 10) || 0);
  const pb = String(b || '').split('.').map(x => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

async function checkUpdate() {
  try {
    const r = await fetch(BASE + '/api/agent/version');
    if (!r.ok) return;
    const j = await r.json();
    if (!j || !j.version) return;
    if (cmpVer(j.version, VERSION) <= 0) { if (j.version !== VERSION) log('server version ' + j.version + ' is not newer than ' + VERSION + ', ignoring'); return; }
    console.log('update available: ' + j.version + ' (running ' + VERSION + ')');
    log('update available ' + j.version);
    const d = await fetch(BASE + '/api/agent/download', { headers: { 'x-agent-token': TOKEN } });
    if (!d.ok) { console.error('update download failed ' + d.status); return; }
    const buf = Buffer.from(await d.arrayBuffer());
    const tmp = path.join(__dirname, 'agent.new.js');
    fs.writeFileSync(tmp, buf);
    const got = await sha256File(tmp);
    if (got !== String(j.sha256 || '')) {
      console.error('update hash mismatch, keeping current version');
      log('update hash mismatch got=' + got.slice(0, 12));
      try { fs.unlinkSync(tmp); } catch (e) {}
      return;
    }
    try { fs.copyFileSync(SELF, PREV); } catch (e) {}
    fs.writeFileSync(MARK, String(Date.now()));
    try { fs.unlinkSync(SELF); } catch (e) {}
    fs.renameSync(tmp, SELF);
    log('updated to ' + j.version + ', restarting');
    console.log('updated to ' + j.version + ', restarting');
    restartSelf();
  } catch (e) {
    log('update check failed: ' + e.message);
  }
}

function rollbackWatch() {
  let present = false;
  try { present = fs.existsSync(MARK); } catch (e) {}
  if (!present) return { confirm: function () {}, failed: function () {} };
  const timer = setTimeout(function () {
    try {
      if (!fs.existsSync(MARK)) return;
      if (fs.existsSync(PREV)) {
        fs.copyFileSync(PREV, SELF);
        try { fs.unlinkSync(MARK); } catch (e) {}
        log('rollback: new version did not poll within 60s, restored previous');
        console.error('rollback: restoring previous version');
        restartSelf();
      }
    } catch (e) { log('rollback failed: ' + e.message); }
  }, 60000);
  return {
    confirm: function () { try { fs.unlinkSync(MARK); } catch (e) {} clearTimeout(timer); },
    failed: function () { clearTimeout(timer); }
  };
}

function selfInfo() {
  const out = [];
  out.push('RUNNING FILE: ' + SELF);
  try { out.push('AUTOSTART: ' + fs.readFileSync(AUTOSTART_JSON, 'utf8').replace(/\s+/g, ' ').slice(0, 300)); } catch (e) { out.push('AUTOSTART: none'); }
  out.push('VERSION IN MEMORY: ' + VERSION);
  try {
    const src = fs.readFileSync(SELF, 'utf8');
    const m = src.match(/const VERSION = '([^']+)'/);
    out.push('VERSION IN FILE: ' + (m ? m[1] : '?'));
  } catch (e) { out.push('VERSION IN FILE: read failed ' + e.message); }
  if (fs.existsSync(PREV)) {
    try {
      const m2 = fs.readFileSync(PREV, 'utf8').match(/const VERSION = '([^']+)'/);
      out.push('agent.prev.js: exists, version ' + (m2 ? m2[1] : '?'));
    } catch (e) { out.push('agent.prev.js: exists, unreadable'); }
  } else out.push('agent.prev.js: none');
  out.push('update-pending marker: ' + (fs.existsSync(MARK) ? 'present' : 'none'));
  try {
    const lines = fs.readFileSync(LOGFILE, 'utf8').trim().split('\n').filter(function (l) { return /update|rollback/.test(l); });
    out.push('LAST UPDATE LOG: ' + (lines.length ? lines[lines.length - 1] : 'none'));
  } catch (e) { out.push('LAST UPDATE LOG: log unreadable'); }
  return out.join('\n');
}


const AUTOSTART_JSON = path.join(__dirname, '.agent-autostart.json');

function winQuote(v) { return '"' + String(v).replace(/"/g, '') + '"'; }

function ensureAutostart() {
  if (process.platform !== 'win32') return;
  const status = { at: new Date().toISOString(), version: VERSION, task: '', taskWatch: '', runKey: '' };
  try {
    const vbs = path.join(__dirname, 'agent-watch.vbs');
    const node = process.execPath;
    const argv = process.argv.slice(2);
    const parts = [];
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] === '--token') { parts.push('--token'); parts.push(winQuote(argv[i + 1] || '')); i++; continue; }
      parts.push(winQuote(argv[i]));
    }
    const cmdline = winQuote(node) + ' ' + winQuote(SELF) + ' ' + parts.join(' ');
    const vbsBody = [
      'On Error Resume Next',
      'Set svc = GetObject("winmgmts:\\\\.\\root\\cimv2")',
      'Set list = svc.ExecQuery("SELECT CommandLine FROM Win32_Process WHERE Name=\'node.exe\'")',
      'found = False',
      'For Each p In list',
      '  If Not IsNull(p.CommandLine) Then',
      '    If InStr(p.CommandLine, "local-agent.js") > 0 Then found = True',
      '  End If',
      'Next',
      'If Not found Then',
      '  CreateObject("WScript.Shell").Run "' + cmdline.replace(/"/g, '""') + '", 0, False',
      'End If',
    ].join('\r\n');
    fs.writeFileSync(vbs, vbsBody, 'utf8');
    const tr = 'wscript.exe ' + winQuote(vbs);
    const run = (bin, args) => {
      try {
        const out = require('child_process').execFileSync(bin, args, { stdio: 'pipe', timeout: 20000, windowsHide: true });
        return String(out || '').trim().slice(0, 160);
      } catch (e) { return 'ERR ' + String((e && (e.stderr || e.message)) || e).trim().slice(0, 140); }
    };
    status.task = run('schtasks', ['/create', '/tn', 'Instinct Local Agent', '/tr', tr, '/sc', 'onlogon', '/rl', 'limited', '/f']);
    status.taskWatch = run('schtasks', ['/create', '/tn', 'Instinct Local Agent Watch', '/tr', tr, '/sc', 'minute', '/mo', '5', '/rl', 'limited', '/f']);
    status.runKey = run('reg', ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'InstinctLocalAgent', '/t', 'REG_SZ', '/d', tr, '/f']);
    log('autostart: task=' + status.task + ' | watch=' + status.taskWatch + ' | run=' + status.runKey);
  } catch (e) {
    status.error = String(e.message || e).slice(0, 200);
    log('autostart failed: ' + status.error);
  }
  try { fs.writeFileSync(AUTOSTART_JSON, JSON.stringify(status, null, 2)); } catch (e) {}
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
  try { ensureAutostart(); } catch (e) { log('autostart threw: ' + e.message); }
  let connected = false, lastHash = '';
  const watchdog = rollbackWatch();
  setInterval(checkUpdate, 2 * 60 * 1000);
  setTimeout(checkUpdate, 8000);
  try { lastHash = fs.readFileSync(path.join(DIR, '.agent-report-hash'), 'utf8').trim(); } catch (e) {}
  for (;;) {
    try {
      const { task } = await post('/api/agent/poll', {});
      watchdog.confirm();
      if (!connected || Date.now() - lastBeat > 60000) { try { await post('/api/agent/heartbeat', { version: VERSION }); lastBeat = Date.now(); } catch (e) {} }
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
        } else if (tc === '@self' || tc === 'self' || tc === '/self' || tc === 'self@') {
          let txt = '';
          try { txt = selfInfo(); } catch (e) { txt = 'SELF FAILED: ' + e.message; }
          await post('/api/agent/result', { id: task.id, stdout: txt, stderr: '', exit_code: 0, hostname: os.hostname() });
        } else if (tc === '@diag-android') {
          let txt = '';
          try { txt = diagAndroid(); } catch (e) { txt = 'DIAG FAILED: ' + e.message; }
          await post('/api/agent/result', { id: task.id, stdout: txt.slice(0, 7000), stderr: '', exit_code: 0, hostname: os.hostname() });
        } else if (tc.startsWith('@build ')) {
          const restB = tc.slice(7).trim().split(/\s+/);
          const out = await buildExe(restB[0], restB[1]);
          await post('/api/agent/result', { id: task.id, stdout: out.stdout || '', stderr: out.stderr || '', exit_code: out.code, hostname: os.hostname() });
        } else if (tc === '@cushot') {
          const sh = await cuShot();
          if (sh.error) await post('/api/agent/result', { id: task.id, stdout: '', stderr: sh.error, exit_code: 1, hostname: os.hostname() });
          else {
            const sent = await cuSendShot(sh.file, 'سكرين شوت من جهازك — ' + sh.sw + '×' + sh.sh);
            await post('/api/agent/result', { id: task.id, stdout: 'صورة الشاشة اتاخدت (' + sh.bytes + ' بايت، ' + sh.sw + '×' + sh.sh + ')' + (sent ? ' واتبعتت على تيليجرام.' : ' بس الإرسال فشل.') + '\nالنافذة اللي في المقدمة: ' + (sh.title || 'مش معروفة'), stderr: '', exit_code: 0, hostname: os.hostname() });
          }
        } else if (tc.startsWith('@cu ')) {
          let out;
          try { out = await cuRun(tc.slice(4).trim()); } catch (e) { out = { stdout: '', stderr: 'CU crashed: ' + String(e && e.message || e).slice(0, 300), code: 1 }; }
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
