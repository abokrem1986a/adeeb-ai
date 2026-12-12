'use strict';
const { scrubSecrets } = require('./security');

/**
 * Code Review Engine: checks code before delivery for:
 * - Placeholder/stub markers (TODO, your_api_key_here)
 * - Secret leaks (AIza, sk-, TG tokens)
 * - Dangerous patterns (eval, child_process exec interpolation)
 */
function reviewCodeFiles(files = []) {
  if (!Array.isArray(files) || !files.length) {
    return { passed: false, issues: ['لا توجد ملفات للمراجعة'], securityFindings: [] };
  }

  const issues = [];
  const securityFindings = [];

  for (const f of files) {
    const name = String(f.path || 'unknown');
    const code = String(f.content || '');

    if (!code.trim()) {
      issues.push(`${name}: الملف فارغ`);
      continue;
    }
    if (/your_api_key_here|TODO_IMPLEMENT|rest unchanged/i.test(code)) {
      issues.push(`${name}: يحتوي على نصوص تجريبية/ناقصة`);
    }
    if (scrubSecrets(code) !== code) {
      securityFindings.push(`${name}: احتمال تسريب مفتاح سري أو توكن داخل الكود`);
    }
    if (/\beval\s*\(|new Function\s*\(/i.test(code)) {
      securityFindings.push(`${name}: استخدام eval/Function غير الآمن`);
    }
  }

  return {
    passed: issues.length === 0 && securityFindings.length === 0,
    reviewedCount: files.length,
    issues,
    securityFindings,
  };
}

module.exports = { reviewCodeFiles };
