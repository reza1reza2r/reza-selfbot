'use strict';

/**
 * One-time web login wizard for reza-selfbot.
 *
 * When API_ID / API_HASH / STRING_SESSION are missing or invalid, the bot does
 * not exit: it keeps the HTTP server up and serves this small dark/RTL Persian
 * page (`/` and `/login`) so Reza can log in from his phone browser, get a
 * fresh STRING_SESSION, and paste it into Railway Variables.
 *
 * Security notes:
 *   - /login and /api/login/* return 404 as soon as setup is finished,
 *     unless ENABLE_LOGIN=true (then /login stays open in "add account" mode
 *     to generate a STRING_SESSION_2 for a new account; the running primary
 *     session is never replaced automatically).
 *   - Never logs apiHash, login code, 2FA password, loginId, or STRING_SESSION.
 *   - Pending GramJS clients live only in memory for ~10 minutes, then are
 *     disconnected and dropped.
 */

const crypto = require('node:crypto');
const { TelegramClient, Api } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { computeCheck } = require('telegram/Password');
const defaultLogger = require('./logger');

const DEFAULTS = Object.freeze({
  pendingTtlMs: 10 * 60 * 1000,
  maxBodyBytes: 16 * 1024,
  maxPending: 20,
  rateWindowMs: 10 * 60 * 1000,
  maxStartsPerWindow: 10,
  maxVerifiesPerWindow: 60,
});

const LOGIN_ID_RE = /^[a-f0-9]{16,64}$/;
const API_HASH_RE = /^[0-9a-fA-F]{16,64}$/;
const PHONE_RE = /^\+[1-9]\d{6,14}$/;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isSessionFormatValid(session) {
  if (typeof session !== 'string' || !session) return false;
  if (session[0] !== '1') return false;
  try {
    const parsed = new StringSession(session);
    return Boolean(parsed && parsed._key && parsed._key.length >= 16);
  } catch {
    return false;
  }
}

function normalizePhone(raw) {
  let s = String(raw || '').replace(/[\s\-()]/g, '');
  if (!s) return '';
  if (s.startsWith('00')) s = '+' + s.slice(2);
  // Convenience for Iranian numbers typed as 0912... or 912...
  if (/^09\d{9}$/.test(s)) s = '+98' + s.slice(1);
  else if (/^9\d{9}$/.test(s)) s = '+98' + s;
  else if (!s.startsWith('+')) s = '+' + s;
  return s;
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clientIp(req) {
  const fwd = req.headers && req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function createRateLimiter({ windowMs, max }) {
  const hits = new Map();
  return function allow(key) {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= max) {
      hits.set(key, arr);
      return false;
    }
    arr.push(now);
    hits.set(key, arr);
    if (hits.size > 500) {
      for (const [k, list] of hits) {
        if (!list.some((t) => now - t < windowMs)) hits.delete(k);
      }
    }
    return true;
  };
}

function defaultCreateClient({ apiId, apiHash }) {
  return new TelegramClient(new StringSession(''), apiId, apiHash, {
    connectionRetries: 4,
    retryDelay: 1500,
    autoReconnect: false,
    floodSleepThreshold: 0,
    deviceModel: 'reza-selfbot',
    systemVersion: 'Node.js',
    appVersion: '1.0.0',
  });
}

function errorNameOf(err) {
  if (!err) return '';
  if (err.errorMessage) return String(err.errorMessage);
  const msg = String(err.message || err);
  const head = msg.split(':')[0].trim();
  return /^[A-Z][A-Z0-9_]*$/.test(head) ? head : '';
}

/**
 * Maps a Telegram/GramJS error to a safe, Persian user-facing message.
 * Never includes secrets; `code` is only the Telegram error name.
 */
function mapTelegramError(err) {
  const raw = (err && (err.errorMessage || err.message)) || String(err || '');
  const name = errorNameOf(err);

  let seconds = err && typeof err.seconds === 'number' ? err.seconds : null;
  const floodMatch = /^FLOOD_WAIT_(\d+)/.exec(name) || /A wait of (\d+) seconds/.exec(raw);
  if (floodMatch) {
    if (!seconds) seconds = Number(floodMatch[1]);
    const safeSeconds = Number.isFinite(seconds) && seconds > 0 ? seconds : 30;
    return {
      status: 429,
      code: 'FLOOD_WAIT',
      seconds: safeSeconds,
      message: `تلگرام موقتاً درخواست‌ها را محدود کرده؛ ${safeSeconds} ثانیه صبر کن و دوباره امتحان کن.`,
    };
  }

  switch (name) {
    case 'PHONE_CODE_INVALID':
      return { status: 400, code: name, message: 'کد ورودی اشتباه است. کد ارسال‌شده را دوباره بررسی کن.' };
    case 'PHONE_CODE_EXPIRED':
      return { status: 400, code: name, message: 'کد ورودی منقضی شده است. از مرحلهٔ اول دوباره کد بگیر.' };
    case 'PHONE_CODE_EMPTY':
    case 'PHONE_CODE_HASH_EMPTY':
      return { status: 400, code: name, message: 'کد ورودی خالی یا نامعتبر است.' };
    case 'PASSWORD_HASH_INVALID':
    case 'PASSWORD_HASH_INVALID_':
      return { status: 400, code: 'PASSWORD_HASH_INVALID', message: 'رمز تأیید دو مرحله‌ای (2FA) اشتباه است.' };
    case 'PASSWORD_EMPTY':
      return { status: 400, code: name, message: 'رمز تأیید دو مرحله‌ای را وارد کن.' };
    case 'PHONE_NUMBER_INVALID':
      return { status: 400, code: name, message: 'شمارهٔ تلفن معتبر نیست؛ با کد کشور وارد کن؛ مثل +989121234567' };
    case 'PHONE_NUMBER_BANNED':
      return { status: 400, code: name, message: 'این شماره در تلگرام مسدود شده است.' };
    case 'PHONE_NUMBER_FLOOD':
      return { status: 429, code: name, message: 'تلگرام درخواست‌ها را موقتاً محدود کرده؛ کمی بعد دوباره امتحان کن.' };
    case 'API_ID_INVALID':
    case 'API_ID_HASH_INVALID':
    case 'API_ID_PUBLISHED_FLOOD':
      return { status: 400, code: name, message: 'API_ID یا API_HASH معتبر نیست؛ از my.telegram.org دوباره بررسی/بساز.' };
    case 'AUTH_KEY_UNREGISTERED':
    case 'AUTH_KEY_INVALID':
    case 'SESSION_REVOKED':
    case 'SESSION_EXPIRED':
      return {
        status: 400,
        code: name,
        message: 'نشست موقت معتبر نیست؛ از مرحلهٔ اول دوباره شروع کن.',
      };
    case 'AUTH_RESTART':
      return { status: 400, code: name, message: 'فرآیند ورود باید از نو شروع شود؛ از مرحلهٔ اول دوباره کد بگیر.' };
    case 'USER_DEACTIVATED':
    case 'USER_DEACTIVATED_BAN':
      return { status: 400, code: name, message: 'این حساب تلگرام غیرفعال شده است.' };
    case 'SESSION_PASSWORD_NEEDED':
      return { status: 200, code: name, message: 'رمز تأیید دو مرحله‌ای را وارد کن.' };
    case '':
      break;
    default:
      break;
  }

  const errCode = err && (err.code || err.errno);
  if (['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH'].includes(String(errCode))) {
    return {
      status: 502,
      code: String(errCode),
      message: 'اتصال به سرور تلگرام برقرار نشد؛ اینترنت سرور را بررسی کن و دوباره امتحان کن.',
    };
  }

  return {
    status: 500,
    code: name || undefined,
    message:
      'ورود ناموفق بود' + (name ? ` (${name})` : '') + '؛ دوباره امتحان کن.',
  };
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function makeBodyError(status, publicMessage) {
  const err = new Error('bad request');
  err.status = status;
  err.publicMessage = publicMessage;
  return err;
}

function readJsonBody(req, limit) {
  return new Promise((resolve, reject) => {
    const contentType = String((req.headers && req.headers['content-type']) || '').toLowerCase();
    if (contentType && !contentType.includes('application/json')) {
      reject(makeBodyError(415, 'نوع درخواست نامعتبر است.'));
      return;
    }

    let size = 0;
    let tooLarge = false;
    const chunks = [];

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (tooLarge) {
        reject(makeBodyError(413, 'حجم درخواست زیاد است.'));
        return;
      }
      if (size === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(makeBodyError(400, 'دادهٔ ارسالی نامعتبر است.'));
          return;
        }
        resolve(parsed);
      } catch {
        reject(makeBodyError(400, 'دادهٔ ارسالی نامعتبر است.'));
      }
    });

    req.on('error', () => reject(makeBodyError(400, 'درخواست نامعتبر است.')));
  });
}

function sendJson(res, status, payload) {
  if (res.headersSent) {
    try {
      res.end();
    } catch {
      // ignore
    }
    return;
  }
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendHtml(res, html, headOnly = false) {
  const body = Buffer.from(html, 'utf8');
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy':
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    'Content-Length': body.length,
  });
  res.end(headOnly ? undefined : body);
}

// ---------------------------------------------------------------------------
// HTML page (dark minimal, RTL, mobile friendly)
// ---------------------------------------------------------------------------

function renderLoginPage({ apiId = '', hasApiHash = false, hasSession = false, sessionOk = false, mode = 'setup' } = {}) {
  const addMode = mode === 'add';
  const boot = {
    apiId: String(apiId || ''),
    hasApiHash: Boolean(hasApiHash),
    mode: addMode ? 'add' : 'setup',
  };
  const bootJson = JSON.stringify(boot).replace(/</g, '\\u003c');
  const apiIdValue = /^\d+$/.test(String(apiId)) ? String(apiId) : '';
  const apiHashPlaceholder = hasApiHash
    ? 'در متغیرهای محیطی ذخیره شده — برای استفاده از همان خالی بگذار'
    : 'رشتهٔ هگز از my.telegram.org';
  const apiHashBadge = hasApiHash ? '<span class="badge">✓ تنظیم‌شده در Variables</span>' : '';
  const sessionWarning =
    !addMode && hasSession && !sessionOk
      ? '<div class="notice warn">STRING_SESSION فعلی نامعتبر به نظر می‌رسد؛ یک نشست تازه بساز.</div>'
      : '';
  const pageTitle = addMode ? 'افزودن اکانت جدید — reza-selfbot' : 'ورود امن — reza-selfbot';
  const brandTitle = addMode ? 'افزودن اکانت به reza-selfbot' : 'ورود امن reza-selfbot';
  const brandSub = addMode
    ? 'ساخت STRING_SESSION برای اکانت بعدی — نشست فعلی ربات دست‌نخورده می‌ماند'
    : 'راه‌اندازی اولیه روی Railway — بدون نیاز به ترمینال';
  const introNote = addMode
    ? 'این صفحه برای ساخت نشست یک <b>اکانت دیگر</b> است و نشست فعلی ربات را عوض نمی‌کند. بعد از ورود، مقدار ساخته‌شده را در <code>STRING_SESSION_2</code> (یا شمارهٔ بعدی) بگذار.'
    : 'این صفحه فقط تا وقتی <code>API_ID</code>، <code>API_HASH</code> و <code>STRING_SESSION</code> کامل نشده فعال است و بعد از راه‌اندازی خودکار غیرفعال (۴۰۴) می‌شود.';
  const instructionsHtml = addMode
    ? `<ol class="instructions">
        <li>در Railway وارد پروژه شو → تب <b>Variables</b>.</li>
        <li>یک متغیر جدید با نام <code>STRING_SESSION_2</code> (یا شمارهٔ بعدی: <code>STRING_SESSION_3</code> تا <code>STRING_SESSION_20</code>) بساز و مقدار بالا را در آن بگذار؛ بعد <b>Redeploy</b> بزن.</li>
        <li>مقدار <code>STRING_SESSION</code> اصلی را <b>عوض نکن</b>. بعد از اتمام می‌توانی <code>ENABLE_LOGIN</code> را <code>false</code> کنی تا این صفحه دوباره ۴۰۴ شود.</li>
      </ol>`
    : `<ol class="instructions">
        <li>در Railway وارد پروژه شو → تب <b>Variables</b>.</li>
        <li>مقدار <code>API_ID</code>، <code>API_HASH</code> و <code>STRING_SESSION</code> (مقدار بالا) را بگذار یا به‌روز کن؛ بعد <b>Redeploy</b> بزن.</li>
        <li>بعد از راه‌اندازی، این صفحهٔ ورود خودکار غیرفعال (۴۰۴) می‌شود.</li>
      </ol>`;

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark">
<meta name="robots" content="noindex, nofollow">
<title>${pageTitle}</title>
<style>
  :root {
    color-scheme: dark;
    --bg: #050a12;
    --panel: #0a1220;
    --panel2: #0e1a2b;
    --line: #1b2b40;
    --text: #e6f1ff;
    --muted: #7d93ad;
    --cyan: #22d3ee;
    --cyan-soft: rgba(34, 211, 238, 0.14);
    --danger: #fb7185;
    --ok: #34d399;
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html, body { margin: 0; min-height: 100%; }
  body {
    direction: rtl;
    background: var(--bg);
    color: var(--text);
    font-family: Vazirmatn, "Segoe UI", Tahoma, Arial, sans-serif;
    font-size: 15px;
    line-height: 1.75;
    -webkit-font-smoothing: antialiased;
  }
  body::before {
    content: "";
    position: fixed;
    inset: -25% -20% auto;
    height: 62vh;
    background: radial-gradient(closest-side, rgba(34, 211, 238, 0.16), transparent 72%);
    pointer-events: none;
    z-index: 0;
  }
  .wrap { position: relative; z-index: 1; max-width: 460px; margin: 0 auto; padding: 28px 16px 44px; }
  .brand { display: flex; align-items: center; gap: 12px; margin-bottom: 18px; }
  .logo {
    width: 44px; height: 44px; flex: 0 0 auto;
    border-radius: 13px;
    display: grid; place-items: center;
    color: var(--cyan);
    background: linear-gradient(145deg, rgba(34, 211, 238, 0.22), rgba(34, 211, 238, 0.04));
    border: 1px solid rgba(34, 211, 238, 0.38);
    box-shadow: 0 0 24px rgba(34, 211, 238, 0.14);
  }
  .brand h1 { margin: 0; font-size: 18px; font-weight: 700; letter-spacing: -0.2px; }
  .brand .sub { margin: 2px 0 0; color: var(--muted); font-size: 12.5px; }
  .card {
    background: linear-gradient(180deg, var(--panel2), var(--panel));
    border: 1px solid var(--line);
    border-radius: 18px;
    padding: 20px 18px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
  }
  .step-label {
    display: flex; align-items: center; gap: 8px;
    color: var(--cyan);
    font-size: 12.5px;
    font-weight: 600;
    margin-bottom: 16px;
  }
  .step-label::before {
    content: ""; width: 7px; height: 7px; border-radius: 50%;
    background: var(--cyan); box-shadow: 0 0 10px var(--cyan);
  }
  .field { margin-bottom: 14px; }
  .field label { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; color: #b9cde2; margin-bottom: 6px; }
  input {
    width: 100%;
    padding: 12px 13px;
    border-radius: 12px;
    border: 1px solid var(--line);
    background: #060d17;
    color: var(--text);
    font: inherit;
    font-size: 15px;
    outline: none;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  input[dir="ltr"] { text-align: left; }
  input::placeholder { color: #4c6179; font-size: 13px; }
  input:focus { border-color: var(--cyan); box-shadow: 0 0 0 3px var(--cyan-soft); }
  .badge { color: var(--ok); font-size: 11.5px; font-weight: 500; white-space: nowrap; }
  .hint { color: var(--muted); font-size: 12px; margin-top: 6px; }
  button.primary {
    width: 100%;
    margin-top: 4px;
    padding: 12px 14px;
    border: 0;
    border-radius: 12px;
    background: linear-gradient(180deg, #2dd8f0, #16b6d1);
    color: #02121a;
    font: inherit;
    font-weight: 700;
    font-size: 15px;
    cursor: pointer;
    box-shadow: 0 10px 28px rgba(34, 211, 238, 0.22);
    transition: transform 0.1s ease, opacity 0.15s ease;
  }
  button.primary:active { transform: translateY(1px); }
  button.primary:disabled { opacity: 0.55; cursor: wait; }
  button.ghost {
    width: 100%;
    margin-top: 10px;
    padding: 10px 14px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: transparent;
    color: var(--muted);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  button.ghost:hover { color: var(--text); border-color: #2a405a; }
  .error {
    margin-bottom: 14px;
    padding: 10px 12px;
    border-radius: 12px;
    background: rgba(251, 113, 133, 0.1);
    border: 1px solid rgba(251, 113, 133, 0.35);
    color: #fda4af;
    font-size: 13px;
  }
  .notice {
    margin-bottom: 14px;
    padding: 10px 12px;
    border-radius: 12px;
    font-size: 12.5px;
    background: rgba(34, 211, 238, 0.08);
    border: 1px solid rgba(34, 211, 238, 0.25);
    color: #a5e8f5;
  }
  .notice.warn {
    background: rgba(251, 191, 36, 0.08);
    border-color: rgba(251, 191, 36, 0.3);
    color: #fcd34d;
  }
  .success-title {
    display: flex; align-items: center; gap: 9px;
    font-weight: 700; color: var(--ok); font-size: 16px; margin-bottom: 4px;
  }
  .success-title svg { flex: 0 0 auto; }
  .user { color: var(--muted); font-size: 13px; margin-bottom: 16px; }
  .session-box {
    direction: ltr;
    text-align: left;
    background: #04090f;
    border: 1px solid rgba(34, 211, 238, 0.35);
    border-radius: 14px;
    padding: 13px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11.5px;
    line-height: 1.6;
    color: #7fe9f8;
    word-break: break-all;
    white-space: pre-wrap;
    max-height: 190px;
    overflow: auto;
    margin: 0 0 12px;
  }
  ol.instructions { margin: 16px 0 0; padding: 0 18px 0 0; color: #b9cde2; font-size: 13px; }
  ol.instructions li { margin-bottom: 8px; }
  ol.instructions code {
    direction: ltr; unicode-bidi: embed;
    background: #0b1626; border: 1px solid var(--line);
    border-radius: 6px; padding: 1px 6px; font-size: 12px; color: #a5e8f5;
  }
  .foot { margin-top: 16px; text-align: center; color: #5d738c; font-size: 11.5px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="brand">
    <div class="logo" aria-hidden="true">
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.4" fill="currentColor" stroke="none"/></svg>
    </div>
    <div>
      <h1>${brandTitle}</h1>
      <p class="sub">${brandSub}</p>
    </div>
  </div>

  <div class="card">
    <div class="step-label" id="stepLabel">مرحله ۱ از ۳ — دریافت کد</div>
    <div class="error" id="errorBox" hidden role="alert"></div>
    <div class="notice" id="introNote">${introNote}</div>
    ${sessionWarning}

    <form id="step1" autocomplete="off" novalidate>
      <div class="field">
        <label for="apiId">API_ID</label>
        <input id="apiId" name="apiId" type="text" inputmode="numeric" dir="ltr" placeholder="مثلاً 1234567" value="${escapeHtml(apiIdValue)}">
      </div>
      <div class="field">
        <label for="apiHash">API_HASH ${apiHashBadge}</label>
        <input id="apiHash" name="apiHash" type="password" dir="ltr" autocomplete="new-password" spellcheck="false" placeholder="${escapeHtml(apiHashPlaceholder)}">
      </div>
      <div class="field">
        <label for="phone">شمارهٔ تلفن تلگرام</label>
        <input id="phone" name="phone" type="tel" dir="ltr" inputmode="tel" placeholder="+989121234567">
        <div class="hint">با کد کشور؛ مثلاً +989121234567 (یا ۰۹۱۲… را بنویس، خودش تبدیل می‌شود).</div>
      </div>
      <button class="primary" id="btnStart" type="submit">ارسال کد به تلگرام</button>
    </form>

    <form id="step2" autocomplete="off" novalidate hidden>
      <div class="notice" id="codeNote">کد ورود برای تو ارسال شد.</div>
      <div class="field">
        <label for="code">کد ورودی تلگرام</label>
        <input id="code" name="code" type="text" inputmode="numeric" dir="ltr" autocomplete="one-time-code" placeholder="12345" maxlength="12">
      </div>
      <button class="primary" id="btnVerify" type="submit">تأیید کد</button>
      <button class="ghost" id="btnRestart2" type="button">شروع دوباره / تغییر شماره</button>
    </form>

    <form id="step2b" autocomplete="off" novalidate hidden>
      <div class="notice" id="pwHint">حساب تو رمز تأیید دو مرحله‌ای (2FA) دارد.</div>
      <div class="field">
        <label for="password">رمز تأیید دو مرحله‌ای</label>
        <input id="password" name="password" type="password" dir="ltr" autocomplete="current-password" placeholder="رمز 2FA تلگرام">
      </div>
      <button class="primary" id="btnPassword" type="submit">تأیید رمز</button>
      <button class="ghost" id="btnRestart2b" type="button">شروع دوباره</button>
    </form>

    <div id="step3" hidden>
      <div class="success-title">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
        ورود موفق!
      </div>
      <div class="user" id="successUser"></div>
      <pre class="session-box" id="sessionBox" dir="ltr"></pre>
      <button class="primary" id="copyBtn" type="button">کپی STRING_SESSION</button>
      ${instructionsHtml}
      <div class="notice warn" style="margin-top:14px">این رشته مثل رمز عبور حساب تلگرام است؛ آن را در چت، اسکرین‌شات یا جای عمومی نگذار.</div>
    </div>
  </div>
  <div class="foot">فقط برای تو — اطلاعات ورود در لاگ‌ها ثبت نمی‌شود.</div>
</div>
<script id="boot" type="application/json">${bootJson}</script>
<script>
(function () {
  var boot = JSON.parse(document.getElementById('boot').textContent || '{}');
  var el = function (id) { return document.getElementById(id); };
  var state = { loginId: null, code: '', busy: false };

  var step1 = el('step1'), step2 = el('step2'), step2b = el('step2b'), step3 = el('step3');
  var errorBox = el('errorBox'), stepLabel = el('stepLabel'), introNote = el('introNote');

  function showError(msg) {
    errorBox.textContent = msg || 'خطای نامشخص؛ دوباره امتحان کن.';
    errorBox.hidden = false;
  }
  function clearError() { errorBox.hidden = true; errorBox.textContent = ''; }

  function showStep(name) {
    step1.hidden = name !== '1';
    step2.hidden = name !== '2';
    step2b.hidden = name !== '2b';
    step3.hidden = name !== '3';
    introNote.hidden = name !== '1';
    if (name === '1') stepLabel.textContent = 'مرحله ۱ از ۳ — دریافت کد';
    else if (name === '2') stepLabel.textContent = 'مرحله ۲ از ۳ — تأیید کد';
    else if (name === '2b') stepLabel.textContent = 'مرحله ۲ از ۳ — رمز دومرحله‌ای';
    else stepLabel.textContent = 'مرحله ۳ از ۳ — دریافت STRING_SESSION';
  }

  function setBusy(btn, busy) {
    state.busy = busy;
    btn.disabled = busy;
    if (busy) {
      btn.setAttribute('data-orig', btn.textContent);
      btn.textContent = 'لحظه‌ای صبر کن…';
    } else if (btn.getAttribute('data-orig')) {
      btn.textContent = btn.getAttribute('data-orig');
      btn.removeAttribute('data-orig');
    }
  }

  function post(path, body) {
    return fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin'
    }).then(function (r) {
      return r.text().then(function (t) {
        var d;
        try { d = JSON.parse(t); } catch (e) { d = { ok: false, error: 'پاسخ سرور نامعتبر بود؛ دوباره تلاش کن.' }; }
        d._status = r.status;
        return d;
      });
    }).catch(function () {
      return { ok: false, error: 'ارتباط با سرور برقرار نشد؛ اتصال را بررسی کن و دوباره تلاش کن.' };
    });
  }

  function restart() {
    state.loginId = null;
    state.code = '';
    el('code').value = '';
    el('password').value = '';
    clearError();
    showStep('1');
  }

  function copyText(text) {
    var btn = el('copyBtn');
    function done(ok) {
      btn.textContent = ok ? 'کپی شد ✓' : 'کپی نشد — دستی انتخاب کن';
      setTimeout(function () { btn.textContent = 'کپی STRING_SESSION'; }, 2000);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { fallback(); });
    } else { fallback(); }
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        done(ok);
      } catch (e) { done(false); }
    }
  }

  function showSuccess(res) {
    var session = String(res.session || '');
    el('sessionBox').textContent = session;
    var u = res.user || {};
    var name = u.firstName || 'کاربر';
    var handle = u.username ? ' (@' + u.username + ')' : '';
    el('successUser').textContent = name + handle;
    el('copyBtn').onclick = function () { copyText(session); };
    clearError();
    showStep('3');
  }

  el('step1').addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (state.busy) return;
    clearError();
    var apiId = el('apiId').value.trim();
    var apiHash = el('apiHash').value.trim();
    var phone = el('phone').value.trim();
    if (!apiId && !boot.apiId) { showError('API_ID را وارد کن (از my.telegram.org).'); return; }
    if (!apiHash && !boot.hasApiHash) { showError('API_HASH را وارد کن (از my.telegram.org).'); return; }
    if (!phone) { showError('شمارهٔ تلفن را وارد کن.'); return; }
    var btn = el('btnStart');
    setBusy(btn, true);
    post('/api/login/start', { apiId: apiId, apiHash: apiHash, phone: phone }).then(function (res) {
      setBusy(btn, false);
      if (!res.ok) { showError(res.error); return; }
      state.loginId = res.loginId;
      el('codeNote').textContent = res.isCodeViaApp
        ? 'کد ورود در اپ تلگرام تو ارسال شد (Saved Messages / اعلان‌ها).'
        : 'کد ورود به تلگرام/پیامک شمارهٔ تو ارسال شد.';
      el('code').value = '';
      showStep('2');
      el('code').focus();
    });
  });

  el('step2').addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (state.busy) return;
    clearError();
    var code = el('code').value.replace(/[\\s-]/g, '');
    if (!code) { showError('کد ورودی را وارد کن.'); return; }
    state.code = code;
    var btn = el('btnVerify');
    setBusy(btn, true);
    post('/api/login/verify', { loginId: state.loginId, code: code }).then(function (res) {
      setBusy(btn, false);
      if (res.ok) { showSuccess(res); return; }
      if (res.needPassword) {
        el('pwHint').textContent = res.hint ? ('حساب تو رمز تأیید دو مرحله‌ای دارد. راهنما: ' + res.hint) : 'حساب تو رمز تأیید دو مرحله‌ای (2FA) دارد.';
        el('password').value = '';
        showStep('2b');
        el('password').focus();
        return;
      }
      if (res.expired) { restart(); }
      showError(res.error);
    });
  });

  el('step2b').addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (state.busy) return;
    clearError();
    var password = el('password').value;
    if (!password) { showError('رمز تأیید دو مرحله‌ای را وارد کن.'); return; }
    var btn = el('btnPassword');
    setBusy(btn, true);
    post('/api/login/verify', { loginId: state.loginId, code: state.code, password: password }).then(function (res) {
      setBusy(btn, false);
      if (res.ok) { showSuccess(res); return; }
      if (res.expired) { restart(); }
      showError(res.error);
    });
  });

  el('btnRestart2').addEventListener('click', restart);
  el('btnRestart2b').addEventListener('click', restart);

  if (boot.hasApiHash) {
    // Placeholder already indicates the env value; nothing else to send to the page.
  }
})();
</script>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Web login handler
// ---------------------------------------------------------------------------

function createWebLogin(options = {}) {
  const env = options.env || process.env;
  const log = options.logger || defaultLogger;
  const isSetupActive = options.isSetupActive || (() => true);
  const isLoginEnabled = options.isLoginEnabled || (() => false);
  const ttlMs = options.pendingTtlMs || DEFAULTS.pendingTtlMs;
  const maxBodyBytes = options.maxBodyBytes || DEFAULTS.maxBodyBytes;
  const maxPending = options.maxPending || DEFAULTS.maxPending;
  const makeClient = options.createClient || defaultCreateClient;
  const passwordCheck = options.computePasswordCheck || computeCheck;
  const rateLimitsEnabled = options.rateLimits !== false;
  const startLimiter = createRateLimiter({
    windowMs: options.rateWindowMs || DEFAULTS.rateWindowMs,
    max: options.maxStartsPerWindow || DEFAULTS.maxStartsPerWindow,
  });
  const verifyLimiter = createRateLimiter({
    windowMs: options.rateWindowMs || DEFAULTS.rateWindowMs,
    max: options.maxVerifiesPerWindow || DEFAULTS.maxVerifiesPerWindow,
  });

  const pending = new Map();

  function envApiId() {
    const n = Number.parseInt(String(env.API_ID || '').trim(), 10);
    return Number.isInteger(n) && n > 0 ? n : 0;
  }
  function envApiHash() {
    return String(env.API_HASH || '').trim();
  }

  async function disposePending(loginId, reason) {
    const entry = pending.get(loginId);
    if (!entry) return;
    pending.delete(loginId);
    if (entry.timer) clearTimeout(entry.timer);
    try {
      if (entry.client && typeof entry.client.disconnect === 'function') await entry.client.disconnect();
    } catch {
      // ignore cleanup failures
    }
    if (reason === 'timeout') log.info('نشست ورود وب پس از پایان مهلت بسته شد.');
  }

  async function closeAll() {
    const ids = Array.from(pending.keys());
    for (const id of ids) {
      // eslint-disable-next-line no-await-in-loop
      await disposePending(id, 'shutdown');
    }
  }

  function badRequest(res, message) {
    sendJson(res, 400, { ok: false, error: message });
  }

  async function handleStart(req, res) {
    if (rateLimitsEnabled && !startLimiter(clientIp(req))) {
      sendJson(res, 429, {
        ok: false,
        error: 'تعداد تلاش‌ها زیاد است؛ چند دقیقهٔ دیگر دوباره امتحان کن.',
      });
      return;
    }

    let body;
    try {
      body = await readJsonBody(req, maxBodyBytes);
    } catch (err) {
      sendJson(res, err.status || 400, { ok: false, error: err.publicMessage || 'درخواست نامعتبر است.' });
      return;
    }

    const rawApiId =
      body.apiId !== undefined && body.apiId !== null && String(body.apiId).trim() !== ''
        ? String(body.apiId).trim()
        : '';
    let apiId;
    if (rawApiId) {
      if (!/^\d{1,12}$/.test(rawApiId)) {
        badRequest(res, 'API_ID باید یک عدد صحیح مثبت باشد.');
        return;
      }
      apiId = Number.parseInt(rawApiId, 10);
      if (!Number.isInteger(apiId) || apiId <= 0) {
        badRequest(res, 'API_ID باید یک عدد صحیح مثبت باشد.');
        return;
      }
    } else {
      apiId = envApiId();
      if (!apiId) {
        badRequest(res, 'API_ID را وارد کن (از my.telegram.org).');
        return;
      }
    }

    const inputApiHash = String(body.apiHash || '').trim();
    let apiHash;
    if (inputApiHash) {
      if (!API_HASH_RE.test(inputApiHash)) {
        badRequest(res, 'API_HASH معتبر به نظر نمی‌رسد (رشتهٔ هگز از my.telegram.org).');
        return;
      }
      apiHash = inputApiHash;
    } else {
      apiHash = envApiHash();
      if (!apiHash) {
        badRequest(res, 'API_HASH را وارد کن (از my.telegram.org).');
        return;
      }
      if (!API_HASH_RE.test(apiHash)) {
        badRequest(res, 'API_HASH ذخیره‌شده در متغیرهای محیطی معتبر نیست.');
        return;
      }
    }

    const phone = normalizePhone(body.phone !== undefined ? body.phone : body.phoneNumber);
    if (!PHONE_RE.test(phone)) {
      badRequest(res, 'شمارهٔ تلفن معتبر نیست؛ با کد کشور وارد کن؛ مثل +989121234567');
      return;
    }

    if (pending.size >= maxPending) {
      const oldest = Array.from(pending.entries()).sort((a, b) => a[1].createdAt - b[1].createdAt)[0];
      if (oldest) await disposePending(oldest[0], 'evicted');
    }

    let client = null;
    try {
      client = makeClient({ apiId, apiHash });
      await client.connect();
      const sent = await client.sendCode({ apiId, apiHash }, phone);
      const phoneCodeHash = sent && sent.phoneCodeHash;
      if (!phoneCodeHash) {
        const err = new Error('PHONE_CODE_HASH_EMPTY');
        err.errorMessage = 'PHONE_CODE_HASH_EMPTY';
        throw err;
      }

      const loginId = crypto.randomBytes(24).toString('hex');
      const entry = {
        client,
        apiId,
        apiHash,
        phone,
        phoneCodeHash,
        needPassword: false,
        hint: '',
        createdAt: Date.now(),
        timer: null,
        busy: false,
      };
      entry.timer = setTimeout(() => {
        disposePending(loginId, 'timeout').catch(() => {});
      }, ttlMs);
      if (entry.timer.unref) entry.timer.unref();
      pending.set(loginId, entry);

      log.info('درخواست کد ورود وب ارسال شد.');
      sendJson(res, 200, {
        ok: true,
        loginId,
        isCodeViaApp: Boolean(sent.isCodeViaApp),
        expiresInSeconds: Math.max(1, Math.round(ttlMs / 1000)),
      });
    } catch (err) {
      try {
        if (client && typeof client.disconnect === 'function') await client.disconnect();
      } catch {
        // ignore
      }
      const mapped = mapTelegramError(err);
      log.warn('ورود وب (مرحلهٔ ارسال کد) ناموفق بود: ' + (mapped.code || 'ERROR'));
      sendJson(res, mapped.status, {
        ok: false,
        error: mapped.message,
        ...(mapped.code ? { code: mapped.code } : {}),
        ...(mapped.seconds ? { seconds: mapped.seconds } : {}),
      });
    }
  }

  async function handleVerify(req, res) {
    if (rateLimitsEnabled && !verifyLimiter(clientIp(req))) {
      sendJson(res, 429, {
        ok: false,
        error: 'تعداد تلاش‌ها زیاد است؛ چند دقیقهٔ دیگر دوباره امتحان کن.',
      });
      return;
    }

    let body;
    try {
      body = await readJsonBody(req, maxBodyBytes);
    } catch (err) {
      sendJson(res, err.status || 400, { ok: false, error: err.publicMessage || 'درخواست نامعتبر است.' });
      return;
    }

    const loginId = String(body.loginId || '').trim();
    if (!LOGIN_ID_RE.test(loginId)) {
      sendJson(res, 400, {
        ok: false,
        error: 'شناسهٔ ورود نامعتبر است؛ از مرحلهٔ اول دوباره شروع کن.',
        expired: true,
      });
      return;
    }

    const entry = pending.get(loginId);
    if (!entry) {
      sendJson(res, 410, {
        ok: false,
        error: 'این نشست ورود منقضی یا نامعتبر شده است؛ از مرحلهٔ اول دوباره شروع کن.',
        expired: true,
      });
      return;
    }

    if (entry.busy) {
      sendJson(res, 409, { ok: false, error: 'درخواست قبلی در حال پردازش است؛ چند لحظه صبر کن.' });
      return;
    }

    const code = String(body.code || '').replace(/[\s-]/g, '');
    const password = typeof body.password === 'string' ? body.password : '';

    if (!entry.needPassword) {
      if (!code) {
        badRequest(res, 'کد ورودی را وارد کن.');
        return;
      }
      if (!/^\d{3,10}$/.test(code)) {
        badRequest(res, 'کد ورودی باید فقط شامل ارقام باشد.');
        return;
      }
    } else if (!password) {
      sendJson(res, 200, {
        ok: false,
        needPassword: true,
        hint: entry.hint || '',
        error: 'رمز تأیید دو مرحله‌ای را وارد کن.',
      });
      return;
    }

    entry.busy = true;
    try {
      let user = null;

      if (!entry.needPassword) {
        try {
          const result = await entry.client.invoke(
            new Api.auth.SignIn({
              phoneNumber: entry.phone,
              phoneCodeHash: entry.phoneCodeHash,
              phoneCode: code,
            }),
          );
          if (isSignUpRequired(result)) {
            sendJson(res, 400, {
              ok: false,
              error: 'این شماره در تلگرام ثبت‌نام نشده است. اول در اپ تلگرام ثبت‌نام کن.',
            });
            return;
          }
          user = extractUser(result);
        } catch (err) {
          if (errorNameOf(err) !== 'SESSION_PASSWORD_NEEDED') throw err;
          entry.needPassword = true;
          try {
            const pwState = await entry.client.invoke(new Api.account.GetPassword());
            entry.hint = pwState && pwState.hint ? String(pwState.hint) : '';
          } catch {
            entry.hint = '';
          }
          if (!password) {
            sendJson(res, 200, { ok: false, needPassword: true, hint: entry.hint || '' });
            return;
          }
        }
      }

      if (!user) {
        if (!password) {
          sendJson(res, 200, { ok: false, needPassword: true, hint: entry.hint || '' });
          return;
        }
        const pwState = await entry.client.invoke(new Api.account.GetPassword());
        if (pwState && pwState.hint) entry.hint = String(pwState.hint);
        const check = await passwordCheck(pwState, password);
        const result = await entry.client.invoke(new Api.auth.CheckPassword({ password: check }));
        if (isSignUpRequired(result)) {
          sendJson(res, 400, {
            ok: false,
            error: 'این شماره در تلگرام ثبت‌نام نشده است. اول در اپ تلگرام ثبت‌نام کن.',
          });
          return;
        }
        user = extractUser(result);
      }

      if (!user) {
        const err = new Error('AUTH_FAILED');
        err.errorMessage = 'AUTH_FAILED';
        throw err;
      }

      const session = typeof entry.client.session.save === 'function' ? entry.client.session.save() : '';
      if (!session) {
        const err = new Error('SESSION_EMPTY');
        err.errorMessage = 'SESSION_EMPTY';
        throw err;
      }

      const payload = {
        ok: true,
        session,
        user: {
          id: user.id !== undefined && user.id !== null ? String(user.id) : '',
          firstName: user.firstName || '',
          username: user.username || '',
        },
      };

      await disposePending(loginId, 'success');
      log.info('ورود وب موفق بود؛ STRING_SESSION جدید ساخته شد.');
      sendJson(res, 200, payload);
    } catch (err) {
      const mapped = mapTelegramError(err);
      log.warn('ورود وب (مرحلهٔ تأیید) ناموفق بود: ' + (mapped.code || 'ERROR'));
      const terminal =
        mapped.code === 'PHONE_CODE_EXPIRED' ||
        mapped.code === 'AUTH_KEY_UNREGISTERED' ||
        mapped.code === 'AUTH_KEY_INVALID' ||
        mapped.code === 'SESSION_REVOKED';
      if (terminal) await disposePending(loginId, 'expired');
      sendJson(res, mapped.status, {
        ok: false,
        error: mapped.message,
        ...(mapped.code ? { code: mapped.code } : {}),
        ...(mapped.seconds ? { seconds: mapped.seconds } : {}),
        ...(terminal ? { expired: true } : {}),
      });
    } finally {
      entry.busy = false;
    }
  }

  /**
   * Route handler compatible with health.createHealthServer({ route }).
   * Returns true when the request was handled here; false lets the health
   * server answer (e.g. GET /health or unknown paths).
   */
  async function handle(req, res, urlPath) {
    const method = String(req.method || 'GET').toUpperCase();
    const setupActive = Boolean(isSetupActive());
    const loginOpen = setupActive || Boolean(isLoginEnabled());

    if (loginOpen) {
      const isPagePath =
        urlPath === '/login' || urlPath === '/login/' || (setupActive && urlPath === '/');
      if ((method === 'GET' || method === 'HEAD') && isPagePath) {
        const rawSession = String(env.STRING_SESSION || '').trim();
        const html = renderLoginPage({
          apiId: envApiId() ? String(envApiId()) : '',
          hasApiHash: Boolean(envApiHash()),
          hasSession: Boolean(rawSession),
          sessionOk: isSessionFormatValid(rawSession),
          mode: setupActive ? 'setup' : 'add',
        });
        sendHtml(res, html, method === 'HEAD');
        return true;
      }

      if (urlPath === '/api/login/start') {
        if (method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'روش نامعتبر است.' });
          return true;
        }
        await handleStart(req, res);
        return true;
      }

      if (urlPath === '/api/login/verify') {
        if (method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'روش نامعتبر است.' });
          return true;
        }
        await handleVerify(req, res);
        return true;
      }

      return false;
    }

    // Login closed (connected, ENABLE_LOGIN not set): page and API are 404.
    if (urlPath === '/login' || urlPath === '/login/' || urlPath.startsWith('/api/login/')) {
      sendJson(res, 404, { status: 'error', message: 'not found' });
      return true;
    }

    return false;
  }

  return { handle, closeAll, pendingCount: () => pending.size };
}

function isSignUpRequired(result) {
  return Boolean(
    result &&
      (result instanceof Api.auth.AuthorizationSignUpRequired ||
        result.className === 'auth.AuthorizationSignUpRequired'),
  );
}

function extractUser(result) {
  if (!result) return null;
  if (result.user) return result.user;
  if (result.className === 'auth.Authorization') return null;
  return result;
}

module.exports = {
  DEFAULTS,
  createWebLogin,
  isSessionFormatValid,
  normalizePhone,
  mapTelegramError,
  renderLoginPage,
};
