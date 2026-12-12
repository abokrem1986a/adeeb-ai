'use strict';
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const { loadDotEnv } = require('./src/env-loader');

const ROOT = __dirname;
const ENV_PATH = path.join(ROOT, '.env');
const SETUP_PORT = 3099;

function hasRequiredEnv() {
  loadDotEnv(ENV_PATH);
  return Boolean(process.env.DATABASE_URL && process.env.TELEGRAM_BOT_TOKEN && (process.env.GEMINI_API_KEY || process.env.GEMINI_KEYS));
}

function startAdeebStack() {
  loadDotEnv(ENV_PATH);
  const port = process.env.PORT || '3000';
  console.log(`[Launcher] Starting Adeeb AI Server on http://127.0.0.1:${port} with Telegram Polling...`);

  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    env: { ...process.env, PORT: port, TG_POLLING: '1' },
    stdio: 'inherit',
  });

  srv.on('exit', code => {
    console.log(`[Launcher] server.js exited with code ${code}`);
    process.exit(code || 0);
  });
}

function serveSetupWizard() {
  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8"><title>تشغيل أديب AI محلياً (بدون فيزا)</title>
<style>
  body { font-family: Tahoma, Arial, sans-serif; background:#0b1120; color:#f8fafc; display:flex; justify-content:center; padding:40px 16px; }
  .card { background:#111827; border:1px solid #334155; border-radius:14px; max-width:560px; width:100%; padding:28px; }
  h1 { color:#10b981; margin-top:0; font-size:22px; }
  label { display:block; margin:14px 0 6px; color:#cbd5e1; font-size:13px; }
  input { width:100%; padding:10px; border-radius:8px; border:1px solid #334155; background:#0b1120; color:#fff; box-sizing:border-box; }
  button { margin-top:20px; width:100%; padding:12px; border:none; border-radius:8px; background:#10b981; color:#052e16; font-weight:700; font-size:15px; cursor:pointer; }
  .note { font-size:12px; color:#94a3b8; margin-top:10px; line-height:1.6; }
</style>
</head>
<body>
<div class="card">
  <h1>إعداد وتشغيل أديب AI على جهازك مباشرة</h1>
  <p class="note">المفاتيح بتتحفظ في ملف <code>.env</code> على جهازك فقط (محمي وممنوع رفعه على GitHub).</p>
  <form method="POST" action="/save">
    <label>رابط قاعدة بيانات Neon (DATABASE_URL)</label>
    <input name="DATABASE_URL" type="password" required placeholder="postgresql://..." />
    <label>مفتاح Gemini API (أو عدة مفاتيح مفصولة بفاصلة)</label>
    <input name="GEMINI_KEYS" type="password" required placeholder="AIza... أو AQ...." />
    <label>توكن بوت تيليجرام (TELEGRAM_BOT_TOKEN)</label>
    <input name="TELEGRAM_BOT_TOKEN" type="password" required placeholder="123456789:AAH..." />
    <button type="submit">حفظ وتشغيل أديب AI الآن</button>
  </form>
</div>
</body>
</html>`;

  const srv = http.createServer((req, res) => {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }
    if (req.method === 'POST' && req.url === '/save') {
      let body = '';
      req.on('data', c => { body += c; });
      req.on('end', () => {
        const params = new URLSearchParams(body);
        const dbUrl = (params.get('DATABASE_URL') || '').trim();
        const gemKeys = (params.get('GEMINI_KEYS') || '').trim();
        const tgTok = (params.get('TELEGRAM_BOT_TOKEN') || '').trim();
        const firstGem = gemKeys.split(/[,\s]+/)[0] || '';

        const envContent = [
          `PORT=3000`,
          `TG_POLLING=1`,
          `BRAND_NAME=أديب AI`,
          `PUBLIC_LOOKUP_ENABLED=1`,
          `DATABASE_URL=${dbUrl}`,
          `GEMINI_API_KEY=${firstGem}`,
          `GEMINI_KEYS=${gemKeys}`,
          `TELEGRAM_BOT_TOKEN=${tgTok}`,
          `ADMIN_TOKEN=${crypto.randomBytes(24).toString('hex')}`,
          `TG_SECRET=${crypto.randomBytes(24).toString('hex')}`,
          `TG_WEBHOOK_SECRET=${crypto.randomBytes(24).toString('hex')}`,
          `SESSION_SECRET=${crypto.randomBytes(24).toString('hex')}`,
        ].join('\n') + '\n';

        fs.writeFileSync(ENV_PATH, envContent, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<html lang="ar" dir="rtl"><body style="background:#0b1120;color:#10b981;font-family:Tahoma;padding:40px;text-align:center"><h2>تم الحفظ بنجاح! جاري تشغيل أديب AI وتيليجرام الآن...</h2><p style="color:#cbd5e1">تقدر تقفل الصفحة دي وتجرب البوت على تيليجرام خلال ثواني.</p></body></html>');
        setTimeout(() => {
          srv.close();
          startAdeebStack();
        }, 600);
      });
    }
  });

  srv.listen(SETUP_PORT, '127.0.0.1', () => {
    console.log(`[Setup] Open http://127.0.0.1:${SETUP_PORT} to enter your keys and start Adeeb AI.`);
  });
}

if (hasRequiredEnv()) {
  startAdeebStack();
} else {
  serveSetupWizard();
}
