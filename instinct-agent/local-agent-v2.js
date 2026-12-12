'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { scrubSecrets, isSafeExternalUrl } = require('../src/security');
const { classifyActionRisk } = require('../src/approvals');

const AGENT_VERSION = '2.0.0-secure';

class InstinctLocalAgent {
  constructor({ serverUrl, token, workspaceDir }) {
    this.serverUrl = String(serverUrl || '').replace(/\/+$/, '');
    this.token = String(token || process.env.INSTINCT_AGENT_TOKEN || '');
    this.workspaceDir = path.resolve(workspaceDir || process.env.INSTINCT_WORKSPACE || path.join(os.homedir(), 'AdeebWorkspace'));
    fs.mkdirSync(this.workspaceDir, { recursive: true });
    this.realWorkspace = fs.realpathSync(this.workspaceDir);
    this.authorizedRoots = [
      this.realWorkspace,
      'G:\\',
      path.join(os.homedir(), 'Desktop'),
      path.join(os.homedir(), 'Downloads'),
      path.join(os.homedir(), 'Documents'),
      path.join(os.homedir(), 'Pictures'),
    ]
      .filter(p => fs.existsSync(p))
      .map(p => fs.realpathSync(p).toLowerCase());
    this.running = false;
    this.backoffMs = 2000;
  }

  resolveAuthorizedPath(targetPath) {
    const raw = String(targetPath || '').trim();
    if (!raw || /^\\\\/.test(raw)) throw new Error('مسار غير صالح');
    const candidate = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(this.realWorkspace, raw);
    const lower = candidate.toLowerCase();
    if (lower.includes('\\windows\\') || lower.includes('\\program files') || lower.includes('\\appdata\\') || lower.includes('\\.ssh')) {
      throw new Error('ممنوع الوصول إلى مجلدات النظام الحساسة');
    }
    const allowed = this.authorizedRoots.some(root => lower === root || lower.startsWith(root.endsWith('\\') ? root : root + path.sep));
    if (!allowed) throw new Error('المسار خارج المجلدات المصرح بها');
    return candidate;
  }

  /**
   * Strict workspace jail using fs.realpathSync to block .., symlinks, and NTFS junctions.
   */
  resolveWorkspacePath(relPath) {
    const cleanRel = String(relPath || '').replace(/^[/\\]+/, '');
    if (!cleanRel || path.isAbsolute(relPath) || /^\\\\/.test(String(relPath))) {
      throw new Error('مسار غير مسموح خارج مساحة العمل (Workspace)');
    }
    const candidate = path.resolve(this.realWorkspace, cleanRel);
    const parentReal = fs.existsSync(path.dirname(candidate))
      ? fs.realpathSync(path.dirname(candidate))
      : path.dirname(candidate);

    const normalizedBase = this.realWorkspace.toLowerCase();
    const normalizedTarget = path.join(parentReal, path.basename(candidate)).toLowerCase();
    if (normalizedTarget !== normalizedBase && !normalizedTarget.startsWith(normalizedBase + path.sep)) {
      throw new Error('محاولة خروج عن مجلد مساحة العمل مرفوضة');
    }
    if (fs.existsSync(candidate)) {
      const realTarget = fs.realpathSync(candidate).toLowerCase();
      if (realTarget !== normalizedBase && !realTarget.startsWith(normalizedBase + path.sep)) {
        throw new Error('رابط رمزي/Junction خارج مساحة العمل مرفوض');
      }
    }
    return candidate;
  }

  getSystemInfo() {
    return {
      hostname: os.hostname(),
      platform: os.platform(),
      os_release: os.release(),
      os_version: typeof os.version === 'function' ? os.version() : `${os.platform()} ${os.release()}`,
      arch: os.arch(),
      cpus: os.cpus().length,
      total_mem_gb: +(os.totalmem() / (1024 ** 3)).toFixed(2),
      free_mem_gb: +(os.freemem() / (1024 ** 3)).toFixed(2),
      workspace: this.realWorkspace,
      agent_version: AGENT_VERSION,
    };
  }

  async _fetchJson(endpoint, opts = {}) {
    const headers = {
      'Content-Type': 'application/json',
      'x-agent-token': this.token,
      ...(opts.headers || {}),
    };
    const { timeoutMs, ...fetchOpts } = opts;
    const resp = await fetch(`${this.serverUrl}${endpoint}`, {
      ...fetchOpts,
      headers,
      signal: AbortSignal.timeout(timeoutMs || 15000),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(scrubSecrets(data.error || `HTTP ${resp.status}`));
    }
    return data;
  }

  async sendHeartbeat() {
    const info = this.getSystemInfo();
    return this._fetchJson('/api/v2/instinct/heartbeat', {
      method: 'POST',
      body: JSON.stringify({
        deviceName: info.hostname,
        osVersion: info.os_version,
        agentVersion: AGENT_VERSION,
        systemInfo: info,
      }),
    });
  }

  /**
   * Execute a structured task safely inside Workspace.
   * Returns { exitCode, output, error, resultFiles }.
   */
  async executeTask(task) {
    const payloadStr = String(task.command_payload || '').trim();
    let action;
    try {
      action = JSON.parse(payloadStr);
    } catch {
      action = { type: 'cmd', command: payloadStr };
    }

    try {
      switch (action.type) {
        case 'sysinfo': {
          return { exitCode: 0, output: JSON.stringify(this.getSystemInfo(), null, 2), error: '', resultFiles: [] };
        }
        case 'write_file': {
          const target = this.resolveWorkspacePath(action.path);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, String(action.content || ''), 'utf8');
          return { exitCode: 0, output: `تم إنشاء/تحديث الملف: ${action.path}`, error: '', resultFiles: [action.path] };
        }
        case 'read_file': {
          const target = this.resolveWorkspacePath(action.path);
          if (!fs.existsSync(target)) {
            return { exitCode: 1, output: '', error: `الملف غير موجود: ${action.path}`, resultFiles: [] };
          }
          const content = fs.readFileSync(target, 'utf8');
          return { exitCode: 0, output: content.slice(0, 32000), error: '', resultFiles: [action.path] };
        }
        case 'list_files': {
          const dir = action.path ? this.resolveWorkspacePath(action.path) : this.realWorkspace;
          const entries = fs.readdirSync(dir, { withFileTypes: true }).map(e => `${e.isDirectory() ? '[DIR]' : '[FILE]'} ${e.name}`);
          return { exitCode: 0, output: entries.join('\n') || 'المجلد فارغ', error: '', resultFiles: [] };
        }
        case 'run_python':
        case 'run_node': {
          const target = this.resolveWorkspacePath(action.path);
          const bin = action.type === 'run_python' ? 'python' : process.execPath;
          return await this._execSafe(bin, [target, ...(Array.isArray(action.args) ? action.args.map(String) : [])]);
        }
        case 'run_python_inline': {
          const tmpDir = this.resolveWorkspacePath('.tmp');
          fs.mkdirSync(tmpDir, { recursive: true });
          const scriptPath = path.join(tmpDir, `inline_${Date.now()}.py`);
          fs.writeFileSync(scriptPath, String(action.code || ''), 'utf8');
          try {
            return await this._execSafe('python', [scriptPath]);
          } finally {
            try { fs.unlinkSync(scriptPath); } catch {}
          }
        }
        case 'build_exe': {
          const target = this.resolveWorkspacePath(action.path);
          if (action.code) {
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, String(action.code), 'utf8');
          }
          if (!fs.existsSync(target)) {
            return { exitCode: 1, output: '', error: `ملف البايثون غير موجود: ${action.path}`, resultFiles: [] };
          }
          const exportsDir = this.resolveWorkspacePath('exports');
          const buildDir = this.resolveWorkspacePath('.pyi_build');
          fs.mkdirSync(exportsDir, { recursive: true });
          fs.mkdirSync(buildDir, { recursive: true });
          const appName = String(action.name || path.basename(target, path.extname(target))).replace(/[^a-zA-Z0-9_-]/g, '_');
          const args = [
            '-m', 'PyInstaller',
            '--noconfirm', '--onefile',
            ...(action.windowed !== false ? ['--windowed'] : []),
            '--name', appName,
            '--distpath', exportsDir,
            '--workpath', buildDir,
            '--specpath', buildDir,
            target,
          ];
          const res = await this._execSafe('python', args);
          const exePath = path.join(exportsDir, `${appName}.exe`);
          if (res.exitCode === 0 && fs.existsSync(exePath)) {
            res.resultFiles = [`exports/${appName}.exe`];
            res.output = `تم بناء البرنامج بنجاح!\nالمسار: ${exePath}\n\n` + res.output.slice(-600);
          }
          return res;
        }
        case 'search_files': {
          const rootDir = this.resolveAuthorizedPath(action.root || 'G:\\');
          const exts = Array.isArray(action.extensions) ? action.extensions.map(e => e.toLowerCase()) : [];
          const query = String(action.query || '').toLowerCase();
          const matches = [];
          const walk = (dir, depth) => {
            if (depth > 4 || matches.length >= 25) return;
            let entries = [];
            try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
            for (const e of entries) {
              if (e.name.startsWith('$') || e.name === 'System Volume Information' || e.name === 'node_modules') continue;
              const full = path.join(dir, e.name);
              if (e.isDirectory()) walk(full, depth + 1);
              else {
                const ext = path.extname(e.name).toLowerCase();
                const okExt = !exts.length || exts.includes(ext);
                const okQ = !query || e.name.toLowerCase().includes(query);
                if (okExt && okQ) matches.push(full);
              }
            }
          };
          walk(rootDir, 0);
          if (!matches.length) {
            return { exitCode: 0, output: `لم يتم العثور على ملفات مطابقة في ${rootDir}`, error: '', resultFiles: [] };
          }
          if (action.sendFirst && matches[0]) {
            const first = matches[0];
            const stat = fs.statSync(first);
            if (stat.size <= 45 * 1024 * 1024) {
              const buf = fs.readFileSync(first);
              const up = await this._fetchJson('/api/v2/instinct/upload', {
                method: 'POST',
                body: JSON.stringify({
                  taskId: task.id,
                  filename: path.basename(first),
                  mime: /\.(jpg|jpeg|png|webp)$/i.test(first) ? 'image/jpeg' : 'application/octet-stream',
                  contentBase64: buf.toString('base64'),
                }),
              });
              return { exitCode: 0, output: `تم العثور على ${matches.length} ملف، وتم رفع: ${first}`, error: '', resultFiles: [first], uploadedFileId: up.file?.id };
            }
          }
          return { exitCode: 0, output: `تم العثور على ${matches.length} ملف:\n` + matches.join('\n'), error: '', resultFiles: matches };
        }
        case 'upload_file': {
          const target = this.resolveAuthorizedPath(action.path);
          if (!fs.existsSync(target)) return { exitCode: 1, output: '', error: `الملف غير موجود: ${action.path}`, resultFiles: [] };
          const stat = fs.statSync(target);
          if (stat.size > 45 * 1024 * 1024) return { exitCode: 1, output: '', error: 'حجم الملف أكبر من 45 MB (حد تيليجرام)', resultFiles: [] };
          const buf = fs.readFileSync(target);
          const up = await this._fetchJson('/api/v2/instinct/upload', {
            method: 'POST',
            body: JSON.stringify({
              taskId: task.id,
              filename: path.basename(target),
              mime: /\.(jpg|jpeg|png|webp)$/i.test(target) ? 'image/jpeg' : 'application/octet-stream',
              contentBase64: buf.toString('base64'),
            }),
          });
          return { exitCode: 0, output: `تم رفع الملف وإرساله: ${path.basename(target)} (${stat.size} bytes)`, error: '', resultFiles: [target], uploadedFileId: up.file?.id };
        }
        case 'file_op': {
          const op = String(action.op || '');
          const src = this.resolveAuthorizedPath(action.src);
          if (op === 'delete') {
            if (fs.existsSync(src)) fs.rmSync(src, { recursive: true, force: true });
            return { exitCode: 0, output: `تم الحذف: ${src}`, error: '', resultFiles: [] };
          }
          if (op === 'move' || op === 'copy') {
            const dst = this.resolveAuthorizedPath(action.dst);
            fs.mkdirSync(path.dirname(dst), { recursive: true });
            if (op === 'move') fs.renameSync(src, dst);
            else fs.copyFileSync(src, dst);
            return { exitCode: 0, output: `تم ${op === 'move' ? 'نقل' : 'نسخ'} إلى: ${dst}`, error: '', resultFiles: [dst] };
          }
          return { exitCode: 1, output: '', error: `عملية غير معروفة: ${op}`, resultFiles: [] };
        }
        case 'launch_app': {
          const rawApp = String(action.app || '').trim();
          const SAFE_APPS = {
            notepad: 'notepad.exe',
            calc: 'calc.exe',
            mspaint: 'mspaint.exe',
            explorer: 'explorer.exe',
            msedge: 'msedge.exe',
            chrome: 'chrome.exe',
            cmd: 'cmd.exe',
          };
          const KNOWN_APP_SEARCH = {
            blender: { dirs: ['C:\\Program Files\\Blender Foundation'], exe: 'blender.exe' },
            'بلندر': { dirs: ['C:\\Program Files\\Blender Foundation'], exe: 'blender.exe' },
            excel: { dirs: ['C:\\Program Files\\Microsoft Office', 'C:\\Program Files (x86)\\Microsoft Office'], exe: 'EXCEL.EXE' },
            'اكسل': { dirs: ['C:\\Program Files\\Microsoft Office', 'C:\\Program Files (x86)\\Microsoft Office'], exe: 'EXCEL.EXE' },
            'إكسل': { dirs: ['C:\\Program Files\\Microsoft Office', 'C:\\Program Files (x86)\\Microsoft Office'], exe: 'EXCEL.EXE' },
            word: { dirs: ['C:\\Program Files\\Microsoft Office', 'C:\\Program Files (x86)\\Microsoft Office'], exe: 'WINWORD.EXE' },
            'وورد': { dirs: ['C:\\Program Files\\Microsoft Office', 'C:\\Program Files (x86)\\Microsoft Office'], exe: 'WINWORD.EXE' },
            powerpoint: { dirs: ['C:\\Program Files\\Microsoft Office', 'C:\\Program Files (x86)\\Microsoft Office'], exe: 'POWERPNT.EXE' },
            'باوربوينت': { dirs: ['C:\\Program Files\\Microsoft Office', 'C:\\Program Files (x86)\\Microsoft Office'], exe: 'POWERPNT.EXE' },
            code: { dirs: [path.join(process.env.LOCALAPPDATA || '', 'Programs\\Microsoft VS Code'), 'C:\\Program Files\\Microsoft VS Code'], exe: 'Code.exe' },
            vscode: { dirs: [path.join(process.env.LOCALAPPDATA || '', 'Programs\\Microsoft VS Code'), 'C:\\Program Files\\Microsoft VS Code'], exe: 'Code.exe' },
          };
          if (/^https?:\/\//i.test(rawApp)) {
            if (!isSafeExternalUrl(rawApp)) return { exitCode: 4, output: '', error: 'رابط غير مسموح به أمنياً', resultFiles: [] };
            const child = spawn('explorer.exe', [rawApp], { detached: true, stdio: 'ignore', shell: false });
            child.unref();
            return { exitCode: 0, output: `تم فتح الرابط في المتصفح: ${rawApp}`, error: '', resultFiles: [] };
          }
          const lower = rawApp.toLowerCase().replace(/\.exe$/i, '');
          let exePath = SAFE_APPS[lower];
          if (!exePath && KNOWN_APP_SEARCH[lower]) {
            const spec = KNOWN_APP_SEARCH[lower];
            const found = [];
            const findExe = (d, depth) => {
              if (depth > 3 || !fs.existsSync(d)) return;
              for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
                const p = path.join(d, ent.name);
                if (ent.isDirectory()) findExe(p, depth + 1);
                else if (ent.name.toLowerCase() === spec.exe.toLowerCase()) found.push(p);
              }
            };
            for (const d of spec.dirs) findExe(d, 0);
            if (found.length) exePath = found.sort().reverse()[0];
          }
          if (!exePath) {
            // Dynamically search Windows Start Menu shortcuts & Program Files for ANY installed app
            const searchRoots = [
              'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs',
              path.join(process.env.APPDATA || '', 'Microsoft\\Windows\\Start Menu\\Programs'),
              'C:\\Program Files',
              'C:\\Program Files (x86)',
              path.join(process.env.LOCALAPPDATA || '', 'Programs'),
            ].filter(Boolean);
            const matches = [];
            const scanApps = (d, depth) => {
              if (depth > 3 || matches.length >= 10 || !fs.existsSync(d)) return;
              let ents = [];
              try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
              for (const ent of ents) {
                const p = path.join(d, ent.name);
                if (ent.isDirectory()) scanApps(p, depth + 1);
                else {
                  const n = ent.name.toLowerCase();
                  if ((n.endsWith('.lnk') || n.endsWith('.exe')) && n.includes(lower) && !n.includes('uninstall') && !n.includes('setup')) {
                    matches.push(p);
                  }
                }
              }
            };
            for (const sr of searchRoots) scanApps(sr, 0);
            if (matches.length) exePath = matches[0];
          }
          if (!exePath) {
            exePath = this.resolveAuthorizedPath(rawApp);
            if (!fs.existsSync(exePath)) return { exitCode: 1, output: '', error: `البرنامج غير موجود: ${rawApp}`, resultFiles: [] };
          }
          if (exePath.toLowerCase().endsWith('blender.exe')) {
            const launcher = path.join(path.dirname(exePath), 'blender-launcher.exe');
            if (fs.existsSync(launcher)) exePath = launcher;
          }
          const args = Array.isArray(action.args) ? action.args.map(String).filter(Boolean) : [];
          // Launch via Start-Process -WindowStyle Normal so Windows shows the GUI window visibly on Desktop
          await new Promise((resolve) => {
            const psCmd = args.length
              ? '$a = ($env:ADEEB_LAUNCH_ARGS | ConvertFrom-Json); Start-Process -FilePath $env:ADEEB_LAUNCH_EXE -ArgumentList $a -WorkingDirectory $env:ADEEB_LAUNCH_CWD -WindowStyle Normal'
              : 'Start-Process -FilePath $env:ADEEB_LAUNCH_EXE -WorkingDirectory $env:ADEEB_LAUNCH_CWD -WindowStyle Normal';
            execFile(
              'powershell.exe',
              ['-NoProfile', '-Command', psCmd],
              {
                env: {
                  ...process.env,
                  ADEEB_LAUNCH_EXE: exePath,
                  ADEEB_LAUNCH_ARGS: JSON.stringify(args),
                  ADEEB_LAUNCH_CWD: path.dirname(exePath) === '.' ? this.realWorkspace : path.dirname(exePath),
                },
                windowsHide: true,
                timeout: 15000,
              },
              () => resolve()
            );
          });
          return { exitCode: 0, output: `تم فتح البرنامج على الشاشة: ${exePath}`, error: '', resultFiles: [] };
        }
        case 'close_app': {
          const rawApp = String(action.app || '').trim().toLowerCase().replace(/\.exe$/i, '');
          const PROC_MAP = {
            chrome: 'chrome.exe',
            'جوجل كروم': 'chrome.exe',
            msedge: 'msedge.exe',
            edge: 'msedge.exe',
            blender: 'blender.exe',
            'بلندر': 'blender.exe',
            excel: 'EXCEL.EXE',
            'اكسل': 'EXCEL.EXE',
            'إكسل': 'EXCEL.EXE',
            word: 'WINWORD.EXE',
            'وورد': 'WINWORD.EXE',
            powerpoint: 'POWERPNT.EXE',
            'باوربوينت': 'POWERPNT.EXE',
            notepad: 'notepad.exe',
            calc: 'CalculatorApp.exe',
            mspaint: 'mspaint.exe',
            code: 'Code.exe',
            vscode: 'Code.exe',
          };
          const targetExe = PROC_MAP[rawApp] || `${rawApp.replace(/[^a-z0-9_.-]/gi, '')}.exe`;
          const PROTECTED = new Set(['explorer.exe', 'node.exe', 'csrss.exe', 'winlogon.exe', 'svchost.exe', 'lsass.exe']);
          if (PROTECTED.has(targetExe.toLowerCase())) {
            return { exitCode: 4, output: '', error: `ممنوع إغلاق عملية النظام: ${targetExe}`, resultFiles: [] };
          }
          const res = await this._execSafe('taskkill.exe', ['/IM', targetExe, '/F']);
          return res;
        }
        case 'vision_gui': {
          const goal = String(action.goal || action.description || '');
          const maxSteps = Math.min(Number(action.maxSteps || 8), 10);
          const tmpDir = this.resolveWorkspacePath('.tmp');
          fs.mkdirSync(tmpDir, { recursive: true });
          const pyTool = path.join(__dirname, 'windows_tools.py');
          const history = [];

          for (let i = 0; i < maxSteps; i++) {
            const shotFile = path.join(tmpDir, `vshot_${Date.now()}.png`);
            const pShot = path.join(tmpDir, `vp_${Date.now()}.json`);
            fs.writeFileSync(pShot, JSON.stringify({ op: 'screenshot', screenshotPath: shotFile }), 'utf8');
            const sRes = await this._execSafe('python', [pyTool, 'gui', pShot]);
            try { fs.unlinkSync(pShot); } catch {}
            if (sRes.exitCode !== 0 || !fs.existsSync(shotFile)) {
              return { exitCode: 1, output: history.join('\n'), error: sRes.error || 'فشل التقاط الشاشة', resultFiles: [] };
            }
            const sInfo = JSON.parse(sRes.output || '{}');
            const imgB64 = fs.readFileSync(shotFile).toString('base64');

            const vResp = await this._fetchJson('/api/v2/instinct/vision-step', {
              method: 'POST',
              timeoutMs: 60000,
              body: JSON.stringify({ goal, imageBase64: imgB64, width: sInfo.width || 1366, height: sInfo.height || 768, stepHistory: history }),
            });
            const step = vResp.step || {};
            history.push(`خطوة ${i + 1}: ${step.op} (${step.reason || ''})`);

            if (step.op === 'done') {
              await this._fetchJson('/api/v2/instinct/upload', {
                method: 'POST',
                timeoutMs: 60000,
                body: JSON.stringify({ taskId: task.id, filename: path.basename(shotFile), mime: 'image/png', contentBase64: imgB64 }),
              }).catch(() => {});
              try { fs.unlinkSync(shotFile); } catch {}
              return { exitCode: 0, output: `${step.summary || 'تم التنفيذ بنجاح'}\n\n` + history.join('\n'), error: '', resultFiles: [] };
            }
            try { fs.unlinkSync(shotFile); } catch {}

            const pAct = path.join(tmpDir, `vact_${Date.now()}.json`);
            fs.writeFileSync(pAct, JSON.stringify(step), 'utf8');
            await this._execSafe('python', [pyTool, 'gui', pAct]);
            try { fs.unlinkSync(pAct); } catch {}
            await new Promise(r => setTimeout(r, 900));
          }
          return { exitCode: 0, output: 'انتهت الخطوات القصوى:\n' + history.join('\n'), error: '', resultFiles: [] };
        }
        case 'web_automate':
        case 'gui_interact':
        case 'uia': {
          const mode = action.type === 'web_automate' ? 'web' : (action.type === 'uia' ? 'uia' : 'gui');
          if (mode === 'web' && !isSafeExternalUrl(action.url)) {
            return { exitCode: 4, output: '', error: 'الرابط غير مسموح به أمنياً', resultFiles: [] };
          }
          const tmpDir = this.resolveWorkspacePath('.tmp');
          fs.mkdirSync(tmpDir, { recursive: true });
          const payloadFile = path.join(tmpDir, `tool_${Date.now()}.json`);
          const shotFile = (action.screenshot || action.op === 'screenshot') ? path.join(tmpDir, `shot_${Date.now()}.png`) : '';
          const browserDir = mode === 'web' && action.keepSession !== false ? this.resolveWorkspacePath('.browser_profile') : '';
          const toolInput = { ...action, ...(mode === 'web' ? { keepSession: action.keepSession !== false } : {}), ...(shotFile ? { screenshotPath: shotFile } : {}), ...(browserDir ? { userDataDir: browserDir } : {}) };
          fs.writeFileSync(payloadFile, JSON.stringify(toolInput), 'utf8');
          try {
            const pyTool = path.join(__dirname, 'windows_tools.py');
            const res = await this._execSafe('python', [pyTool, mode, payloadFile]);
            let parsed = {};
            try { parsed = JSON.parse(res.output || '{}'); } catch {}
            if (shotFile && fs.existsSync(shotFile)) {
              const buf = fs.readFileSync(shotFile);
              await this._fetchJson('/api/v2/instinct/upload', {
                method: 'POST',
                body: JSON.stringify({ taskId: task.id, filename: path.basename(shotFile), mime: 'image/png', contentBase64: buf.toString('base64') }),
              }).catch(() => {});
              res.resultFiles = [shotFile];
            }
            if (parsed.ok) {
              res.output = JSON.stringify(parsed, null, 2).slice(0, 4000);
            } else if (parsed.error) {
              res.error = parsed.error;
            }
            return res;
          } finally {
            try { fs.unlinkSync(payloadFile); } catch {}
          }
        }
        case 'cmd': {
          const risk = classifyActionRisk(action.command, 'local_agent');
          if (risk.needApproval && task.approval_status !== 'approved') {
            return { exitCode: 3, output: '', error: `مرفوض أمنياً: ${risk.reason}`, resultFiles: [] };
          }
          // Block absolute paths outside workspace in shell commands
          if (/[a-zA-Z]:\\/.test(action.command) && !action.command.toLowerCase().includes(this.realWorkspace.toLowerCase())) {
            return { exitCode: 4, output: '', error: 'ممنوع الوصول إلى مسارات خارج مجلد العمل (Workspace)', resultFiles: [] };
          }
          return await this._execSafe('cmd.exe', ['/d', '/c', action.command]);
        }
        default:
          return { exitCode: 2, output: '', error: `نوع أمر غير معروف: ${action.type}`, resultFiles: [] };
      }
    } catch (err) {
      return { exitCode: 1, output: '', error: scrubSecrets(err.message), resultFiles: [] };
    }
  }

  _execSafe(bin, args) {
    return new Promise(resolve => {
      execFile(
        bin,
        args,
        { cwd: this.realWorkspace, timeout: 120000, maxBuffer: 2 * 1024 * 1024, windowsHide: true },
        (err, stdout, stderr) => {
          const exitCode = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
          resolve({
            exitCode,
            output: scrubSecrets(stdout || ''),
            error: scrubSecrets(stderr || (err && !stderr ? err.message : '')),
            resultFiles: [],
          });
        }
      );
    });
  }

  async pollOnce() {
    await this.sendHeartbeat();
    const { task } = await this._fetchJson('/api/v2/instinct/poll');
    if (!task) return null;
    const res = await this.executeTask(task);
    await this._fetchJson('/api/v2/instinct/result', {
      method: 'POST',
      body: JSON.stringify({ taskId: task.id, ...res }),
    });
    return { taskId: task.id, ...res };
  }

  async startLoop() {
    this.running = true;
    while (this.running) {
      try {
        await this.pollOnce();
        this.backoffMs = 2000;
      } catch (err) {
        console.error('[Instinct]', scrubSecrets(err.message));
        this.backoffMs = Math.min(this.backoffMs * 2, 30000);
      }
      await new Promise(r => setTimeout(r, this.backoffMs));
    }
  }

  stop() {
    this.running = false;
  }
}

if (require.main === module) {
  require('../src/env-loader').loadDotEnv(path.join(__dirname, '..', '.adeeb-device.env'));
  const serverUrl = process.env.ADEEB_SERVER_URL || 'http://127.0.0.1:3000';
  const token = process.env.INSTINCT_AGENT_TOKEN || '';
  if (!token) {
    console.error('INSTINCT_AGENT_TOKEN environment variable is required.');
    process.exit(1);
  }
  const workspaceDir = process.env.INSTINCT_WORKSPACE || '';
  const agent = new InstinctLocalAgent({ serverUrl, token, workspaceDir });
  agent.startLoop();
}

module.exports = { InstinctLocalAgent, AGENT_VERSION };
