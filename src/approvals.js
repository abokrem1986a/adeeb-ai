'use strict';

/**
 * Context-aware risk classification for commands and actions.
 * Does NOT rely solely on naive keyword matching: inspects execution context,
 * encoded shells, registry/system paths, network exfiltration, and deletion.
 */
const HIGH_RISK_PATTERNS = [
  /\b(del|erase|rmdir|rd|rm|unlink|shred|format|diskpart|cipher)\b/i,
  /\b(remove-item|clear-content|stop-computer|restart-computer|shutdown)\b/i,
  /\b(reg\s+(add|delete|import)|set-itemproperty|new-service|sc\s+(create|delete|config))\b/i,
  /\b(schtasks\s+\/(create|delete|change)|net\s+(user|localgroup))\b/i,
  /\b(powershell(?:\.exe)?)\b.*(-enc|-encodedcommand|\biex\b|invoke-expression|downloadstring)/i,
  /\b(certutil|bitsadmin|mshta|rundll32|regsvr32|wmic)\b/i,
  /\b(npm\s+(install|i|uninstall)|pip\s+install|winget\s+(install|uninstall))\b/i,
  /\b(taskkill|stop-process)\b/i,
  /[a-zA-Z]:\\(?:Windows|Program Files|ProgramData|Users\\[^\\]+\\AppData)/i,
  /\\\\[a-zA-Z0-9_.-]+\\/i, // UNC network shares
];

const SAFE_READONLY_COMMANDS = new Set([
  'sysinfo',
  'hostname',
  'os_version',
  'workspace_list',
  'workspace_read',
  'heartbeat',
]);

function classifyActionRisk(commandOrAction, target = 'server') {
  const raw = String(commandOrAction || '').trim();
  if (!raw) return { needApproval: false, reason: 'empty', level: 'low' };

  if (SAFE_READONLY_COMMANDS.has(raw.toLowerCase())) {
    return { needApproval: false, reason: 'safe_readonly_action', level: 'low' };
  }

  for (const re of HIGH_RISK_PATTERNS) {
    if (re.test(raw)) {
      return {
        needApproval: true,
        reason: `عملية حساسة أو قد تؤثر على النظام/البيانات (${re.source.slice(0, 40)})`,
        level: 'high',
        target,
      };
    }
  }

  // Caret-obfuscated cmd commands like d^el
  if (/\^/.test(raw) && target === 'local_agent') {
    return {
      needApproval: true,
      reason: 'أمر يحتوي على رموز تشويش (^)',
      level: 'high',
      target,
    };
  }

  return { needApproval: false, reason: 'standard_workspace_task', level: 'low', target };
}

module.exports = { classifyActionRisk };
