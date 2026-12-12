'use strict';

/**
 * Central Tool Orchestration Registry.
 * Every tool declares: name, description, inputs, outputs, permissions, limits, errors, testHint.
 */
const TOOLS = [
  {
    name: 'chat_reply',
    description: 'الرد المباشر باللغة العربية أو العامية المصرية على الأسئلة والمحادثات العامة',
    inputs: ['text', 'history'],
    outputs: ['reply'],
    permissions: ['public'],
    target: 'server',
    limits: 'max 8192 tokens',
    errors: ['429', '503', 'NO_KEY'],
    keywords: [],
  },
  {
    name: 'web_search',
    description: 'البحث على الإنترنت والمصادر الرسمية ومقارنة النتائج',
    inputs: ['query', 'depth'],
    outputs: ['summary', 'sources'],
    permissions: ['public'],
    target: 'server',
    limits: 'Tavily / safe external URLs only',
    errors: ['SEARCH_TIMEOUT', 'NO_RESULTS'],
    keywords: ['ابحث', 'بحث', 'دور على', 'أخبار', 'سعر', 'معلومات حديثة', 'بحث معمق'],
  },
  {
    name: 'image_analyze',
    description: 'تحليل الصور واستخراج النصوص (OCR) وفهم الرسوم البيانية',
    inputs: ['imageBuffer', 'mime', 'prompt'],
    outputs: ['analysis', 'extractedText'],
    permissions: ['public'],
    target: 'server',
    limits: 'max 12MB, PNG/JPEG/WEBP/GIF only',
    errors: ['INVALID_MIME', 'MODEL_ERROR'],
    keywords: ['حلل الصورة', 'اقرأ الصورة', 'ocr', 'ايه في الصورة'],
  },
  {
    name: 'image_generate',
    description: 'إنشاء وتعديل الصور من وصف نصي',
    inputs: ['prompt'],
    outputs: ['imageBuffer', 'url'],
    permissions: ['public'],
    target: 'server',
    limits: 'auto-translates Arabic prompt to English',
    errors: ['429', 'BACKEND_UNAVAILABLE'],
    keywords: ['ارسم', 'صورة', 'صمم صورة', 'انشئ صورة', 'تعديل صورة'],
  },
  {
    name: 'file_process',
    description: 'قراءة وتحليل وإنشاء وضغط الملفات (PDF, CSV, TXT, ZIP, Code)',
    inputs: ['filePathOrBuffer', 'action'],
    outputs: ['content', 'summary', 'artifact'],
    permissions: ['user_scoped'],
    target: 'server_or_local',
    limits: 'max 45MB',
    errors: ['UNSUPPORTED_TYPE', 'SIZE_EXCEEDED'],
    keywords: ['ملف', 'pdf', 'excel', 'word', 'csv', 'اضغط', 'zip', 'لخص الملف'],
  },
  {
    name: 'instinct_sysinfo',
    description: 'قراءة اسم جهاز Windows وإصدار النظام والذاكرة عبر Instinct',
    inputs: ['chatId'],
    outputs: ['hostname', 'os_version', 'system_info'],
    permissions: ['device_owner'],
    target: 'local_agent',
    limits: 'requires live Heartbeat < 45s',
    errors: ['DEVICE_DISCONNECTED'],
    keywords: ['اسم الجهاز', 'مواصفات الجهاز', 'إصدار ويندوز', 'نسخة ويندوز', 'حالة الجهاز'],
  },
  {
    name: 'instinct_workspace',
    description: 'إنشاء وقراءة وتعديل الملفات وتشغيل Python/Node.js والاختبارات داخل AdeebWorkspace',
    inputs: ['chatId', 'action', 'path', 'content'],
    outputs: ['stdout', 'stderr', 'exitCode', 'resultFiles'],
    permissions: ['device_owner', 'workspace_jail'],
    target: 'local_agent',
    limits: 'strict fs.realpathSync workspace jail; dangerous ops require approval',
    errors: ['DEVICE_DISCONNECTED', 'PATH_JAIL_VIOLATION', 'AWAITING_APPROVAL'],
    keywords: ['على جهازي', 'على الكمبيوتر', 'بايثون', 'python', 'node', 'سكريبت', 'برنامج', 'موقع', 'مشروع', 'اختبار', 'ملف نصي'],
  },
  {
    name: 'code_review',
    description: 'مراجعة الكود وفحص الأخطاء والأمان وتسريب الأسرار قبل التسليم',
    inputs: ['files'],
    outputs: ['passed', 'issues', 'securityFindings'],
    permissions: ['user_scoped'],
    target: 'server',
    limits: 'static + secret scan',
    errors: ['NO_FILES'],
    keywords: ['راجع الكود', 'فحص أمان', 'ثغرات', 'code review'],
  },
];

function listTools() {
  return TOOLS;
}

function selectToolsForRequest(text) {
  const raw = String(text || '').toLowerCase();
  const matched = [];
  for (const tool of TOOLS) {
    if (tool.keywords.some(kw => raw.includes(kw.toLowerCase()))) {
      matched.push(tool);
    }
  }
  if (!matched.length) {
    matched.push(TOOLS.find(t => t.name === 'chat_reply'));
  }
  return matched;
}

module.exports = { TOOLS, listTools, selectToolsForRequest };
