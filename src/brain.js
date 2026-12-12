'use strict';
const { classifyActionRisk } = require('./approvals');

const CAPABILITY_DECISIONS = {
  CAN_EXECUTE_SERVER: 'can_execute_server',
  NEEDS_LOCAL_AGENT: 'needs_local_agent',
  NEEDS_APPROVAL: 'needs_approval',
  NEEDS_TOOL_OR_UNAVAILABLE: 'needs_tool_or_unavailable',
};

const LOCAL_PC_PATTERNS = [
  /(?:شغل|افتح|اقرأ|انشئ|أنشئ|اعمل|اكتب|احفظ|نظف|امسح|اضغط|صوّر|صور|اسحب|ارفع|هات)\s+(?:ملف|مجلد|فولدر|برنامج|سكريبت|شاشة|جهاز|الكمبيوتر|ويندوز|بايثون|نود)/i,
  /(?:اسم الجهاز|مواصفات الجهاز|إصدار ويندوز|نسخة ويندوز|نظام التشغيل|hostname|systeminfo|workspace)/i,
  /(?:\.py|\.js|\.bat|\.cmd|\.exe|C:\\|D:\\|\/run|\/get|\/put)/i,
];

const SERVER_PATTERNS = [
  /(?:ابحث|بحث|ترجم|ترجمة|لخص|تلخيص|اشرح|فكرة|خطة|صورة|توليد صورة|تحليل|dns|rdap)/i,
];

/**
 * Analyze an Arabic / Egyptian-Arabic request, decide where it executes,
 * check real device connectivity, and return a structured execution plan.
 */
function planUserRequest(text, { deviceConnected = false } = {}) {
  const raw = String(text || '').trim();
  const isLocal = LOCAL_PC_PATTERNS.some(re => re.test(raw));
  const risk = classifyActionRisk(raw, isLocal ? 'local_agent' : 'server');

  if (risk.needApproval) {
    return {
      decision: CAPABILITY_DECISIONS.NEEDS_APPROVAL,
      target: isLocal ? 'local_agent' : 'server',
      canProceed: false,
      reason: risk.reason,
      steps: ['تحليل المخاطر', 'طلب موافقة صريحة من المستخدم', 'التنفيذ بعد التأكيد'],
    };
  }

  if (isLocal) {
    if (!deviceConnected) {
      return {
        decision: CAPABILITY_DECISIONS.NEEDS_LOCAL_AGENT,
        target: 'local_agent',
        canProceed: false,
        reason: 'المهمة تتطلب تنفيذًا على جهاز Windows عبر Instinct، لكن الجهاز غير متصل حاليًا (لا يوجد Heartbeat حديث).',
        steps: ['التحقق من اتصال Instinct', 'تشغيل الوكيل على Windows', 'إرسال المهمة للوكيل'],
      };
    }
    return {
      decision: CAPABILITY_DECISIONS.NEEDS_LOCAL_AGENT,
      target: 'local_agent',
      canProceed: true,
      reason: 'الجهاز متصل عبر Instinct ويمكن إرسال المهمة للتنفيذ الفعلي.',
      steps: ['تجهيز أمر Workspace الآمن', 'إرسال المهمة إلى Instinct', 'استلام المخرجات وExit Code', 'إرسال التقرير للمستخدم'],
    };
  }

  if (SERVER_PATTERNS.some(re => re.test(raw)) || raw.length > 0) {
    return {
      decision: CAPABILITY_DECISIONS.CAN_EXECUTE_SERVER,
      target: 'server',
      canProceed: true,
      reason: 'يمكن تنفيذ الطلب على السيرفر مباشرة.',
      steps: ['فهم الطلب', 'تنفيذ المهمة على السيرفر', 'إرجاع النتيجة'],
    };
  }

  return {
    decision: CAPABILITY_DECISIONS.NEEDS_TOOL_OR_UNAVAILABLE,
    target: 'none',
    canProceed: false,
    reason: 'الطلب غير واضح أو يتطلب أداة غير متوفرة حالياً.',
    steps: [],
  };
}

module.exports = { planUserRequest, CAPABILITY_DECISIONS };
