'use strict';

/**
 * 12-Agent Specialized Multi-Agent System with conflict-free resource locking.
 */
const SPECIALIZED_AGENTS = [
  { id: 'coder', name: 'وكيل البرمجة', role: 'كتابة الكود وتطوير التطبيقات والمواقع والبرامج' },
  { id: 'researcher', name: 'وكيل البحث', role: 'البحث على الإنترنت ومقارنة المصادر الموثوقة' },
  { id: 'analyst', name: 'وكيل التحليل', role: 'تحليل الملفات والبيانات والصور والمستندات' },
  { id: 'security', name: 'وكيل الأمن السيبراني', role: 'مراجعة أمان المشاريع واكتشاف الثغرات المصرح بفحصها' },
  { id: 'project_manager', name: 'وكيل إدارة المشاريع', role: 'تخطيط المشاريع وتقسيمها ومتابعة التقدم' },
  { id: 'debugger', name: 'وكيل إصلاح الأخطاء', role: 'قراءة الأخطاء وتحديد أسبابها وإصلاحها واختبارها' },
  { id: 'file_manager', name: 'وكيل الملفات', role: 'إنشاء الملفات وتحويلها وتعديلها وتنظيمها' },
  { id: 'windows_agent', name: 'وكيل Windows', role: 'تنفيذ المهام المصرح بها على الكمبيوتر عبر Instinct' },
  { id: 'image_agent', name: 'وكيل الصور', role: 'تحليل الصور وإنشاءها وتعديلها' },
  { id: 'video_agent', name: 'وكيل الفيديو', role: 'إدارة مهام الفيديو وأداة Flow' },
  { id: 'data_agent', name: 'وكيل البيانات', role: 'تحليل الجداول وقواعد البيانات وإنشاء التقارير' },
  { id: 'reviewer', name: 'وكيل المراجعة', role: 'مراجعة نتائج الوكلاء الآخرين واكتشاف الأخطاء قبل التسليم' },
];

class AgentCoordinator {
  constructor() {
    this.locks = new Map(); // resourceKey -> { agentId, acquiredAt }
  }

  acquireLock(resourceKey, agentId) {
    const key = String(resourceKey || 'default');
    if (this.locks.has(key)) {
      const holder = this.locks.get(key);
      if (holder.agentId !== agentId) {
        return { ok: false, reason: `المورد (${key}) قيد الاستخدام حالياً بواسطة (${holder.agentId})` };
      }
    }
    this.locks.set(key, { agentId, acquiredAt: Date.now() });
    return { ok: true };
  }

  releaseLock(resourceKey, agentId) {
    const key = String(resourceKey || 'default');
    const holder = this.locks.get(key);
    if (holder && holder.agentId === agentId) {
      this.locks.delete(key);
      return true;
    }
    return false;
  }

  selectAgents(text = '', tools = []) {
    const raw = String(text || '').toLowerCase();
    const selected = new Set(['project_manager']);
    const toolNames = tools.map(t => t.name);

    if (toolNames.includes('instinct_sysinfo') || toolNames.includes('instinct_workspace')) selected.add('windows_agent');
    if (toolNames.includes('web_search')) selected.add('researcher');
    if (toolNames.includes('image_generate') || toolNames.includes('image_analyze')) selected.add('image_agent');
    if (toolNames.includes('file_process')) selected.add('file_manager');
    if (toolNames.includes('code_review') || /(?:أمان|ثغر|فحص أمني)/i.test(raw)) selected.add('security');
    if (/(?:موقع|تطبيق|متجر|نظام|منصة)/i.test(raw)) { selected.add('coder'); selected.add('security'); selected.add('data_agent'); }
    if (/(?:برنامج|برمجة|كود|python|node|api)/i.test(raw)) selected.add('coder');
    if (/(?:خطأ|مشكلة|عطل|bug|error|اصلح)/i.test(raw)) selected.add('debugger');
    if (/(?:بيانات|جدول|قاعدة بيانات|excel|csv|تقرير)/i.test(raw)) selected.add('data_agent');
    if (/(?:فيديو|flow)/i.test(raw)) selected.add('video_agent');
    if (/(?:حلل|تحليل)/i.test(raw)) selected.add('analyst');

    selected.add('reviewer');
    return SPECIALIZED_AGENTS.filter(a => selected.has(a.id));
  }
}

module.exports = { SPECIALIZED_AGENTS, AgentCoordinator };
