'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { scrubSecrets } = require('../src/security');
const { classifyActionRisk } = require('../src/approvals');

const AGENT_VERSION = '2.0.0-secure';

class InstinctLocalAgent {
  constructor({ serverUrl, token, workspaceDir }) {
    this.serverUrl = String(serverUrl || '').replace(/\/+$/, '');
    this.token = String(token || process.env.INSTINCT_AGENT_TOKEN || '');
    this.workspaceDir = path.resolve(workspaceDir || process.env.INSTINCT_WORKSPACE || path.join(os.homedir(), 'AdeebWorkspace'));
    fs.mkdirSync(this.workspaceDir, { recursive: true });
    this.realWorkspace = fs.realpathSync(this.workspaceDir);
    this.running = false;
    this.backoffMs = 2000;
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
    const resp = await fetch(`${this.serverUrl}${endpoint}`, {
      ...opts,
      headers,
      signal: AbortSignal.timeout(15000),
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
        case 'build_exe': {
          const target = this.resolveWorkspacePath(action.path);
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
  const serverUrl = process.env.ADEEB_SERVER_URL || 'https://adeeb-ai.onrender.com';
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
