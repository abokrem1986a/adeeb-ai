'use strict';
const { isSafeExternalUrl, scrubSecrets } = require('./security');

const EXECUTIVE_TOOLS_DOC = `
الأدوات التنفيذية المتاحة على جهاز Windows (عبر Instinct):
1. launch_app: تشغيل برنامج أو فتح رابط ويب (يدعم notepad, calc, mspaint, explorer, msedge, chrome, blender, vscode، أو ملف exe داخل exports/، أو رابط https://...). {"type":"launch_app","app":"blender|calc|notepad|chrome|msedge|exports/name.exe|https://...","args":[]}
1b. close_app: إغلاق برنامج مفتوح (مثل chrome, msedge, blender, notepad, vscode). {"type":"close_app","app":"chrome|msedge|blender|notepad"}
2. web_automate: متصفح Playwright حقيقي (يفتح Chrome على شاشة المستخدم بجلسته الدائمة) للتنقل في المواقع، البحث، الضغط على الأزرار/النصوص، ملء الحقول، استخراج النصوص والروابط، وأخذ لقطة شاشة (يتوقف تلقائياً عند أي CAPTCHA أو صفحة دفع). {"type":"web_automate","url":"https://...","keepSession":true,"steps":[{"action":"fill|click|click_text|press|scroll|wait|extract|extract_links|goto","selector":"css","value":"..."}],"screenshot":true}
3. gui_interact: قراءة النوافذ المفتوحة أو أخذ لقطة شاشة أو كتابة/ضغط في نافذة مفتوحة. {"type":"gui_interact","op":"screenshot|list_windows|focus|click|type|press","windowTitle":"","x":0,"y":0,"text":"","key":""}
3b. vision_gui: تحكم بصري ذكي في أي برنامج مفتوح على الشاشة (يرى الشاشة، يضغط بالماوس على الأزرار/الخلايا، ويكتب بداخلها خطوة بخطوة حتى ينجز الهدف). {"type":"vision_gui","goal":"...","maxSteps":8}
4. search_files: البحث عن ملفات/صور في G:\\ أو Downloads أو Desktop وإرسالها. {"type":"search_files","root":"G:\\\\","extensions":[".jpg",".png"],"query":"","sendFirst":true}
5. file_op: نقل/نسخ/حذف ملف في المسارات المصرح بها. {"type":"file_op","op":"move|copy|delete","src":"...","dst":"..."}
6. sysinfo: معرفة اسم الجهاز وإصدار Windows والمواصفات. {"type":"sysinfo"}
7. list_files: عرض الملفات في G:\\AdeebWorkspace. {"type":"list_files","path":""}
8. read_file / write_file: قراءة أو إنشاء ملف داخل G:\\AdeebWorkspace.
9. build_exe: برمجة تطبيق Python Tkinter كامل وتصديره EXE في G:\\AdeebWorkspace\\exports\\. {"type":"build_exe","path":"slug/main.py","name":"slug","code":"..."}
10. upload_file: إرسال ملف من الجهاز إلى تيليجرام. {"type":"upload_file","path":"..."}
11. run_python_inline: تنفيذ كود Python مباشرة داخل G:\\AdeebWorkspace (مثلاً إنشاء ملف Excel عبر openpyxl أو Word عبر python-docx). {"type":"run_python_inline","code":"..."}
`.trim();

/**
 * Fast deterministic matcher for direct, unambiguous local app open/close commands
 * so they succeed immediately even if Gemini returns 503/429.
 */
function fastDeterministicPlan(text) {
  const t = String(text || '').trim().replace(/\s+/g, ' ');
  if (!t || t.length > 60) return null;
  const APP_ALIASES = [
    { re: /^(?:افتح|شغل|شغّل)\s+(?:برنامج\s+)?(?:اكسل|إكسل|excel)$/i, mode: 'launch', app: 'excel', label: 'Microsoft Excel' },
    { re: /^(?:افتح|شغل|شغّل)\s+(?:برنامج\s+)?(?:وورد|word)$/i, mode: 'launch', app: 'word', label: 'Microsoft Word' },
    { re: /^(?:افتح|شغل|شغّل)\s+(?:برنامج\s+)?(?:باوربوينت|powerpoint)$/i, mode: 'launch', app: 'powerpoint', label: 'PowerPoint' },
    { re: /^(?:افتح|شغل|شغّل)\s+(?:متصفح\s+)?(?:جوجل\s+كروم|كروم|chrome)$/i, mode: 'launch', app: 'chrome', label: 'Google Chrome' },
    { re: /^(?:افتح|شغل|شغّل)\s+(?:متصفح\s+)?(?:ايدج|إيدج|edge|msedge)$/i, mode: 'launch', app: 'msedge', label: 'Microsoft Edge' },
    { re: /^(?:افتح|شغل|شغّل)\s+(?:برنامج\s+)?(?:بلندر|blender)$/i, mode: 'launch', app: 'blender', label: 'Blender' },
    { re: /^(?:افتح|شغل|شغّل)\s+(?:برنامج\s+)?(?:نوتباد|المفكرة|notepad)$/i, mode: 'launch', app: 'notepad', label: 'Notepad' },
    { re: /^(?:افتح|شغل|شغّل)\s+(?:برنامج\s+)?(?:الحاسبة|الالة الحاسبة|الآلة الحاسبة|calc)$/i, mode: 'launch', app: 'calc', label: 'Calculator' },
    { re: /^(?:افتح|شغل|شغّل)\s+(?:برنامج\s+)?(?:الرسام|paint|mspaint)$/i, mode: 'launch', app: 'mspaint', label: 'Paint' },
    { re: /^(?:اقفل|اغلق|أغلق|قفل)\s+(?:برنامج\s+|متصفح\s+)?(?:جوجل\s+كروم|كروم|chrome)$/i, mode: 'close', app: 'chrome', label: 'Google Chrome' },
    { re: /^(?:اقفل|اغلق|أغلق|قفل)\s+(?:برنامج\s+|متصفح\s+)?(?:ايدج|إيدج|edge|msedge)$/i, mode: 'close', app: 'msedge', label: 'Microsoft Edge' },
    { re: /^(?:اقفل|اغلق|أغلق|قفل)\s+(?:برنامج\s+)?(?:اكسل|إكسل|excel)$/i, mode: 'close', app: 'excel', label: 'Microsoft Excel' },
    { re: /^(?:اقفل|اغلق|أغلق|قفل)\s+(?:برنامج\s+)?(?:بلندر|blender)$/i, mode: 'close', app: 'blender', label: 'Blender' },
    { re: /^(?:اقفل|اغلق|أغلق|قفل)\s+(?:برنامج\s+)?(?:نوتباد|المفكرة|notepad)$/i, mode: 'close', app: 'notepad', label: 'Notepad' },
  ];
  for (const item of APP_ALIASES) {
    if (item.re.test(t)) {
      const actionType = item.mode === 'launch' ? 'launch_app' : 'close_app';
      const desc = `${item.mode === 'launch' ? 'فتح' : 'إغلاق'} ${item.label}`;
      return {
        mode: 'execute',
        needsApproval: false,
        summary: desc,
        steps: [{ description: desc, action: { type: actionType, app: item.app } }],
      };
    }
  }
  return null;
}

/**
 * Ask the strongest available Gemini model whether a user message requires
 * autonomous tool execution on Instinct, or a direct intelligent reply.
 */
async function planExecutiveAction({ text, historyText = '', deviceConnected = false, callModel }) {
  const fast = fastDeterministicPlan(text);
  if (fast) return fast;
  const prompt = [
    'أنت المخطط التنفيذي لنظام "أديب AI". حدد هل طلب المستخدم يحتاج إلى تنفيذ أداة حقيقية على جهاز Windows أو الإنترنت أم رد حواري فقط.',
    EXECUTIVE_TOOLS_DOC,
    `حالة جهاز المستخدم (Instinct): ${deviceConnected ? 'متصل (Connected)' : 'غير متصل (Disconnected)'}`,
    historyText ? `سياق مختصر:\n${historyText}` : '',
    `طلب المستخدم الآن:\n${text}`,
    'قواعد صارمة:',
    '- إذا كان الطلب فتح موقع فقط بدون تفاعل: استخدم `launch_app`؛ أما إذا طلب المستخدم الدخول إلى موقع وتصفحه أو البحث داخله أو الضغط على روابط/أزرار أو جلب معلومات أو لقطة شاشة منه: استخدم `web_automate` (Playwright) مع `keepSession: true` و`screenshot: true` وخطوات مثل `click_text` / `fill` / `press` / `extract` / `extract_links`.',
    '- قاعدة مهمة لـ Excel وWord: لو طلب المستخدم كتابة أسماء/بيانات/جداول في Excel أو Word، ممنوع استخدام gui_interact type (لأن Excel قد يكون على الشاشة الرئيسية بدون خلية مفتوحة). بدلاً من ذلك: الخطوة 1 استخدم run_python_inline لإنشاء ملف .xlsx حقيقي عبر openpyxl (أو .docx عبر python-docx) داخل G:\\AdeebWorkspace\\، والخطوة 2 استخدم launch_app لفتح الملف الناتج مباشرة في Excel/Word!',
    '- إذا كان الطلب دردشة عامة أو سؤال معرفي أو شرح أو ترجمة: أرجع {"mode":"chat"}.',
    '- إذا كان الطلب يتطلب فعلاً على الكمبيوتر أو فتح موقع/برنامج أو تسجيل بيانات في فورم أو فحص نوافذ أو إدارة ملفات أو بناء برنامج: أرجع {"mode":"execute","needsApproval":true|false,"approvalReason":"...","summary":"ملخص الخطة","steps":[{"description":"...","action":{...}}]}.',
    '- ضع needsApproval=true فقط عند الحذف (delete)، أو إرسال/تسجيل بيانات حساسة في نموذج ويب (click على submit/register/send)، أو أوامر النظام الخطرة.',
    '- في web_automate تأكد أن الرابط يبدأ بـ https:// أو http:// وليس رابطاً داخلياً.',
    '- في build_exe اكتب كود Python Tkinter كامل يعمل بدون أخطاء وبدون TODO.',
    'أرجع JSON صالح فقط.',
  ].filter(Boolean).join('\n\n');

  const raw = await callModel(prompt);
  const parsed = JSON.parse(raw);

  // Enforce SSRF & approval safety rules deterministically in code too
  if (parsed && parsed.mode === 'execute' && Array.isArray(parsed.steps)) {
    for (const s of parsed.steps) {
      const a = s && s.action;
      if (!a || typeof a !== 'object') continue;
      if (a.type === 'web_automate' && !isSafeExternalUrl(a.url)) {
        throw new Error('الرابط غير مسموح به أمنياً');
      }
      if (a.type === 'file_op' && a.op === 'delete') {
        parsed.needsApproval = true;
        parsed.approvalReason = parsed.approvalReason || 'عملية حذف ملفات تتطلب موافقتك';
      }
      if (a.type === 'web_automate' && Array.isArray(a.steps) && a.steps.some(st => st.action === 'click')) {
        parsed.needsApproval = true;
        parsed.approvalReason = parsed.approvalReason || 'تفاعل/تسجيل بيانات على موقع ويب يتطلب موافقتك';
      }
    }
  }
  return parsed;
}

module.exports = { planExecutiveAction, EXECUTIVE_TOOLS_DOC };
