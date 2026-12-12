'use strict';

/**
 * Smart Model Router: selects best available Gemini model per task type
 * (fast, complex_reasoning, coding, vision, fallback) and respects live cooldowns.
 */
const MODEL_PROFILES = {
  fast: ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash-lite'],
  complex_reasoning: ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash-lite'],
  coding: ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash-lite'],
  vision: ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash-lite'],
  search: ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'],
};

function classifyTaskComplexity(text = '', tools = []) {
  const raw = String(text || '');
  const names = tools.map(t => t.name);
  if (names.includes('image_analyze')) return 'vision';
  if (names.includes('instinct_workspace') || names.includes('code_review') || /(?:كود|برمجة|موقع|تطبيق|python|node|sql|api)/i.test(raw)) {
    return 'coding';
  }
  if (raw.length > 220 || /(?:خطة|مراحل|تحليل|مقارنة|بحث معمق|مشروع)/i.test(raw)) {
    return 'complex_reasoning';
  }
  return 'fast';
}

function selectModelChain(text, tools = [], unavailableModels = new Set()) {
  const profile = classifyTaskComplexity(text, tools);
  const candidates = MODEL_PROFILES[profile] || MODEL_PROFILES.fast;
  const available = candidates.filter(m => !unavailableModels.has(m));
  return {
    profile,
    chain: available.length ? available : MODEL_PROFILES.fast,
  };
}

module.exports = { MODEL_PROFILES, classifyTaskComplexity, selectModelChain };
