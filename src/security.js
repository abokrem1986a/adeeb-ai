'use strict';
const crypto = require('crypto');
const net = require('net');
const { URL } = require('url');

/**
 * Constant-time string comparison to prevent timing attacks.
 */
function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Compare against self to keep timing uniform
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Redact API keys, bot tokens, Bearer tokens, and DB credentials from any text.
 */
function scrubSecrets(input) {
  if (input === null || input === undefined) return '';
  let text = String(input);
  // Google / Gemini API keys
  text = text.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_GEMINI_KEY]');
  // OpenRouter / OpenAI keys
  text = text.replace(/sk-or-v1-[0-9A-Za-z]{20,}/g, '[REDACTED_OPENROUTER_KEY]');
  text = text.replace(/sk-[0-9A-Za-z_-]{20,}/g, '[REDACTED_API_KEY]');
  // Telegram Bot Tokens (e.g. 123456789:AAH...)
  text = text.replace(/\b\d{7,12}:[A-Za-z0-9_-]{30,}\b/g, '[REDACTED_TG_TOKEN]');
  // Bearer / Basic auth headers
  text = text.replace(/(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [REDACTED_TOKEN]');
  // Postgres / Redis URLs with passwords
  text = text.replace(/(postgres(?:ql)?|redis):\/\/[^:\s]+:[^@\s]+@/gi, '$1://[REDACTED]@');
  // --token=... CLI flags
  text = text.replace(/(--token(?:=|\s+))([^\s"']+)/gi, '$1[REDACTED]');
  return text;
}

/**
 * Verify WhatsApp Cloud API X-Hub-Signature-256 HMAC.
 */
function verifyWhatsAppSignature(rawBody, signatureHeader, appSecret) {
  if (!appSecret) return false;
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  return timingSafeEqualStr(signatureHeader, expected);
}

/**
 * Check whether an IPv4/IPv6 address is private, loopback, link-local, or reserved.
 */
function isPrivateIp(ip) {
  if (!ip) return true;
  if (ip === '::1' || ip === '::') return true;
  if (ip.toLowerCase().startsWith('fe80:') || ip.toLowerCase().startsWith('fc') || ip.toLowerCase().startsWith('fd')) {
    return true;
  }
  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (net.isIPv4(v4)) {
    const parts = v4.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  }
  return false;
}

/**
 * Validate an external HTTP/HTTPS URL against SSRF targets.
 */
function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
      return false;
    }
    if (net.isIP(host) && isPrivateIp(host)) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Block SVG XSS and non-image MIME types.
 */
function isSafeImageMime(mime) {
  if (typeof mime !== 'string') return false;
  const clean = mime.split(';')[0].trim().toLowerCase();
  return ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(clean);
}

/**
 * Sanitize image URLs rendered in the web UI to prevent javascript: XSS.
 */
function safeImageHref(url) {
  const s = String(url || '').trim();
  if (s.startsWith('/api/images/')) return s;
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
  } catch {
    return '#';
  }
  return '#';
}

module.exports = {
  timingSafeEqualStr,
  scrubSecrets,
  verifyWhatsAppSignature,
  isPrivateIp,
  isSafeExternalUrl,
  isSafeImageMime,
  safeImageHref,
};
