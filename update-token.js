'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');

const ENV_PATH = path.join(__dirname, '.env');
const PORT = 3099;

const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>تحديث توكن تيليجرام</title>
<style>
  body{font-family:Tahoma,Arial;background:#0b1120;color:#f8fafc;display:flex;justify-content:center;padding:50px 16px;}
  .card{background:#111827;border:1px solid #334155;border-radius:14px;max-width:480px;width:100%;padding:26px;}
  h2{color:#10b981;margin-top:0;}
  input{width:100%;padding:12px;border-radius:8px;border:1px solid #334155;background:#0b1120;color:#fff;box-sizing:border-box;}
  button{margin-top:16px;width:100%;padding:12px;border:none;border-radius:8px;background:#10b981;color:#052e16;font-weight:700;font-size:15px;cursor:pointer;}
</style></head>
<body><div class="card">
  <h2>تحديث توكن بوت تيليجرام</h2>
  <form method="POST" action="/save-token">
    <input name="token" type="password" required placeholder="123456789:AAH..." />
    <button type="submit">حفظ التوكن والتحقق منه</button>
  </form>
</div></body></html>`;

const srv = http.createServer((req, res) => {
  if (req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html);
  }
  if (req.method === 'POST' && req.url === '/save-token') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', async () => {
      const tok = (new URLSearchParams(body).get('token') || '').trim();
      const me = await fetch(`https://api.telegram.org/bot${tok}/getMe`).then(r => r.json()).catch(() => ({ ok: false }));
      if (!me.ok) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end('<html lang="ar" dir="rtl"><body style="background:#0b1120;color:#f87171;font-family:Tahoma;padding:40px;text-align:center"><h2>التوكن غير صحيح (تيليجرام رفضه). ارجع وتأكد منه.</h2><a href="/" style="color:#60a5fa">رجوع</a></body></html>');
      }
      let lines = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/) : [];
      let replaced = false;
      lines = lines.map(l => {
        if (l.startsWith('TELEGRAM_BOT_TOKEN=')) { replaced = true; return `TELEGRAM_BOT_TOKEN=${tok}`; }
        return l;
      });
      if (!replaced) lines.push(`TELEGRAM_BOT_TOKEN=${tok}`);
      fs.writeFileSync(ENV_PATH, lines.filter(Boolean).join('\n') + '\n', 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<html lang="ar" dir="rtl"><body style="background:#0b1120;color:#10b981;font-family:Tahoma;padding:40px;text-align:center"><h2>تم حفظ التوكن بنجاح! (@${me.result.username})</h2><p style="color:#cbd5e1">ارجع للمحادثة وقولي "تم" عشان أعيد تشغيل السيرفر فوراً.</p></body></html>`);
      setTimeout(() => process.exit(0), 1000);
    });
  }
});

srv.listen(PORT, '127.0.0.1', () => console.log(`[TokenUpdater] Ready on http://127.0.0.1:${PORT}`));
