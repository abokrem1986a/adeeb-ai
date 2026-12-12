'use strict';

/**
 * Organized 20-section Arabic Telegram inline keyboard menu.
 */
const TELEGRAM_MENU_SECTIONS = [
  [
    { text: '1️⃣ دردشة', callback_data: 'menu:chat' },
    { text: '2️⃣ بحث', callback_data: 'menu:search' },
    { text: '3️⃣ بحث معمق', callback_data: 'menu:deep_research' },
  ],
  [
    { text: '4️⃣ ترجمة', callback_data: 'menu:translate' },
    { text: '5️⃣ إنشاء صورة', callback_data: 'menu:gen_image' },
    { text: '6️⃣ تعديل صورة', callback_data: 'menu:edit_image' },
  ],
  [
    { text: '7️⃣ تحليل صورة', callback_data: 'menu:analyze_image' },
    { text: '8️⃣ تحليل ملف', callback_data: 'menu:analyze_file' },
    { text: '9️⃣ فيديو Flow', callback_data: 'menu:flow_video' },
  ],
  [
    { text: '🔟 Gemini Pro', callback_data: 'menu:gemini_pro' },
    { text: '1️⃣1️⃣ الموديلات', callback_data: 'menu:models' },
    { text: '1️⃣2️⃣ المساعدين', callback_data: 'menu:assistants' },
  ],
  [
    { text: '1️⃣3️⃣ المشاريع', callback_data: 'menu:projects' },
    { text: '1️⃣4️⃣ إدارة الملفات', callback_data: 'menu:files' },
    { text: '1️⃣5️⃣ حالة Instinct', callback_data: 'menu:instinct_status' },
  ],
  [
    { text: '1️⃣6️⃣ المهام الجارية', callback_data: 'menu:tasks_active' },
    { text: '1️⃣7️⃣ سجل التنفيذ', callback_data: 'menu:tasks_history' },
    { text: '1️⃣8️⃣ الملفات الناتجة', callback_data: 'menu:outputs' },
  ],
  [
    { text: '1️⃣9️⃣ الإعدادات', callback_data: 'menu:settings' },
    { text: '2️⃣0️⃣ المساعدة', callback_data: 'menu:help' },
  ],
];

function getMainMenuMarkup() {
  return { inline_keyboard: TELEGRAM_MENU_SECTIONS };
}

module.exports = { TELEGRAM_MENU_SECTIONS, getMainMenuMarkup };
