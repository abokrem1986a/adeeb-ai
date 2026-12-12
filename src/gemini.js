'use strict';
const { scrubSecrets } = require('./security');

const DEFAULT_MODEL_CHAIN = [
  process.env.GEMINI_MODEL || 'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemma-4-31b-it',
];

class GeminiClient {
  constructor(env = process.env) {
    const rawKeys = [
      env.GEMINI_API_KEY || '',
      ...(String(env.GEMINI_KEYS || '').split(/[\s,;]+/)),
    ]
      .map(s => s.trim())
      .filter(Boolean);

    // Deduplicate keys while keeping order
    this.keys = Array.from(new Set(rawKeys)).map((key, idx) => ({
      id: `key_${idx + 1}`,
      key,
      hits: 0,
      deadUntil: 0,
      lastStatus: null,
    }));
    this.rrIndex = 0;
  }

  hasKeys() {
    return this.keys.length > 0;
  }

  /**
   * Safe telemetry for admin/status — NEVER reveals any characters of any API key.
   */
  getStatus() {
    const now = Date.now();
    return {
      totalKeys: this.keys.length,
      availableKeys: this.keys.filter(k => k.deadUntil <= now).length,
      modelsChain: DEFAULT_MODEL_CHAIN,
      keys: this.keys.map(k => ({
        id: k.id,
        hits: k.hits,
        inCooldown: k.deadUntil > now,
        cooldownRemainingSec: k.deadUntil > now ? Math.ceil((k.deadUntil - now) / 1000) : 0,
        lastStatus: k.lastStatus,
      })),
    };
  }

  /**
   * Clear separation between Gemini API (pay-as-you-go / free tier) and Gemini Pro consumer subscription.
   */
  getGeminiProInfo() {
    return {
      title: 'حالة التكامل مع Gemini وGemini Pro',
      apiConfigured: this.hasKeys(),
      explanation: [
        '• **Gemini API:** يعمل عبر مفتاح API رسمي (`GEMINI_API_KEY` / `GEMINI_KEYS`) مع تدوير تلقائي وحماية ضد 429/503.',
        '• **اشتراك Gemini Pro (المستهلك):** اشتراك الويب/التطبيق لا يمنح رصيداً مجانياً تلقائياً للـ API، ولا نطلب أبداً كلمات مرور أو Cookies.',
        '• **الطريقة الرسمية:** لاستخدام قدرات Pro عبر البوت، يتم تفعيل الفوترة أو ربط مشروع Google AI Studio بمفتاح API مخصص.',
      ].join('\n'),
    };
  }

  _pickNextKey() {
    if (!this.keys.length) return null;
    const now = Date.now();
    for (let i = 0; i < this.keys.length; i++) {
      const idx = (this.rrIndex + i) % this.keys.length;
      if (this.keys[idx].deadUntil <= now) {
        this.rrIndex = (idx + 1) % this.keys.length;
        return this.keys[idx];
      }
    }
    // All in cooldown: pick the one whose cooldown expires earliest
    return [...this.keys].sort((a, b) => a.deadUntil - b.deadUntil)[0];
  }

  /**
   * Resilient Gemini call with:
   * - x-goog-api-key header (never in URL query string)
   * - 429 key cooldown & rotation
   * - 503/5xx/network exponential backoff + model fallback
   * - Timeout protection via AbortSignal.timeout
   */
  async generate({ contents, systemInstruction = '', modelChain = DEFAULT_MODEL_CHAIN, timeoutMs = 45000, fetchImpl = fetch }) {
    if (!this.keys.length) {
      return { ok: false, status: 500, error: 'لم يتم إعداد مفاتيح Gemini API على السيرفر.' };
    }

    let lastError = 'فشل الاتصال بنموذج Gemini';
    let lastStatus = 500;

    for (const model of modelChain) {
      const attempts = Math.max(this.keys.length, 2);
      for (let attempt = 0; attempt < attempts; attempt++) {
        const slot = this._pickNextKey();
        if (!slot) break;
        slot.hits += 1;

        const body = { contents };
        if (systemInstruction) {
          body.systemInstruction = { parts: [{ text: systemInstruction }] };
        }

        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
          const resp = await fetchImpl(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': slot.key,
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(timeoutMs),
          });

          slot.lastStatus = resp.status;
          lastStatus = resp.status;

          if (resp.status === 429) {
            slot.deadUntil = Date.now() + 60 * 1000;
            lastError = 'تم تجاوز حصة الطلبات مؤقتاً (429)، جاري التبديل لمفتاح/نموذج آخر.';
            continue;
          }

          if (resp.status === 503 || resp.status >= 500) {
            slot.deadUntil = Date.now() + 15 * 1000;
            lastError = `الخدمة مزدحمة مؤقتاً (${resp.status}) على ${model}`;
            await new Promise(r => setTimeout(r, Math.min(400 * (attempt + 1), 1500)));
            continue;
          }

          const data = await resp.json();
          if (!resp.ok) {
            lastError = scrubSecrets(data?.error?.message || `HTTP ${resp.status}`);
            continue;
          }

          const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
          return { ok: true, model, text, keyId: slot.id };
        } catch (err) {
          lastError = scrubSecrets(err?.message || 'Network timeout');
        }
      }
    }

    return { ok: false, status: lastStatus, error: scrubSecrets(lastError) };
  }
}

module.exports = { GeminiClient, DEFAULT_MODEL_CHAIN };
