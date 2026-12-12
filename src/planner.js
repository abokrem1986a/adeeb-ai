'use strict';

/**
 * Advanced Multi-Stage Project & Task Planner.
 */
function buildExecutionPlan(text, { tools = [], agents = [], deviceConnected = false } = {}) {
  const raw = String(text || '').trim();
  const isStoreOrWebApp = /(?:متجر|موقع|تطبيق|نظام|منصة|لوحة تحكم)/i.test(raw);
  const isScriptOrTool = /(?:سكريبت|أداة|برنامج|python|node)/i.test(raw);

  if (isStoreOrWebApp) {
    return {
      goal: raw.slice(0, 140),
      complexity: 'multi_stage_project',
      requiresLocalPC: tools.some(t => t.target === 'local_agent'),
      deviceConnected,
      stages: [
        { step: 1, title: 'تحليل المتطلبات واكتشاف النواقص', agent: 'project_manager', status: 'ready' },
        { step: 2, title: 'تصميم قاعدة البيانات والكيانات', agent: 'data_agent', status: 'pending' },
        { step: 3, title: 'بناء الواجهة الأمامية (UI)', agent: 'coder', status: 'pending' },
        { step: 4, title: 'تطوير الخادم والـ Backend APIs', agent: 'coder', status: 'pending' },
        { step: 5, title: 'نظام المستخدمين والصلاحيات والأمان', agent: 'security', status: 'pending' },
        { step: 6, title: 'إدارة الموارد والطلبات الأساسية', agent: 'coder', status: 'pending' },
        { step: 7, title: 'كتابة وتشغيل الاختبارات الفعلية', agent: deviceConnected ? 'windows_agent' : 'debugger', status: 'pending' },
        { step: 8, title: 'مراجعة الكود والتحقق الذاتي والتسليم', agent: 'reviewer', status: 'pending' },
      ],
    };
  }

  if (isScriptOrTool) {
    return {
      goal: raw.slice(0, 140),
      complexity: 'tool_build',
      requiresLocalPC: true,
      deviceConnected,
      stages: [
        { step: 1, title: 'تحديد المدخلات والمخرجات ومعالجة الأخطاء', agent: 'project_manager', status: 'ready' },
        { step: 2, title: 'كتابة الكود الكامل داخل Workspace', agent: 'coder', status: 'pending' },
        { step: 3, title: 'تشغيل الاختبارات على جهاز Windows', agent: 'windows_agent', status: 'pending' },
        { step: 4, title: 'مراجعة الأمان والتسليم', agent: 'reviewer', status: 'pending' },
      ],
    };
  }

  return {
    goal: raw.slice(0, 140),
    complexity: 'direct_task',
    requiresLocalPC: tools.some(t => t.target === 'local_agent'),
    deviceConnected,
    stages: [
      { step: 1, title: 'فهم المطلوب واختيار الأدوات', agent: agents[0]?.id || 'project_manager', status: 'ready' },
      { step: 2, title: 'التنفيذ والتحقق من النتيجة', agent: 'reviewer', status: 'pending' },
    ],
  };
}

module.exports = { buildExecutionPlan };
