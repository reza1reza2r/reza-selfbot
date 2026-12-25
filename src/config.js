'use strict';

require('dotenv').config();

const DEFAULTS = Object.freeze({
  CMD_PREFIX: '.',
  ACTION_DELAY_MS: 1200,
  PORT: 3000,
  ENABLE_HEALTH_SERVER: true,
  MAX_FLOOD_WAIT_SECONDS: 300,
  MAX_FLOOD_RETRIES: 3,
});

/**
 * Parse an integer env value within [min, max]; fall back to default when
 * missing or out of range.
 */
function parseIntInRange(raw, fallback, min, max) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const n = Number.parseInt(String(raw).trim(), 10);
  if (!Number.isFinite(n) || n < min || n > max) return fallback;
  return n;
}

function parseBool(raw, fallback) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const v = String(raw).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  if (['0', 'false', 'no', 'off'].includes(v)) return false;
  return fallback;
}

function loadConfig(env = process.env) {
  const rawPrefix = env.CMD_PREFIX !== undefined ? String(env.CMD_PREFIX) : '';
  return {
    apiId: Number.parseInt(String(env.API_ID || '').trim(), 10) || 0,
    apiHash: String(env.API_HASH || '').trim(),
    stringSession: String(env.STRING_SESSION || '').trim(),
    cmdPrefix: rawPrefix.length > 0 ? rawPrefix : DEFAULTS.CMD_PREFIX,
    actionDelayMs: parseIntInRange(env.ACTION_DELAY_MS, DEFAULTS.ACTION_DELAY_MS, 0, 60000),
    port: parseIntInRange(env.PORT, DEFAULTS.PORT, 1, 65535),
    enableHealthServer: parseBool(env.ENABLE_HEALTH_SERVER, DEFAULTS.ENABLE_HEALTH_SERVER),
    maxFloodWaitSeconds: parseIntInRange(
      env.MAX_FLOOD_WAIT_SECONDS,
      DEFAULTS.MAX_FLOOD_WAIT_SECONDS,
      0,
      86400,
    ),
    maxFloodRetries: parseIntInRange(env.MAX_FLOOD_RETRIES, DEFAULTS.MAX_FLOOD_RETRIES, 0, 10),
  };
}

/**
 * Returns a list of human-readable problems with the config (empty = valid).
 */
function validateConfig(config) {
  const errors = [];
  if (!Number.isInteger(config.apiId) || config.apiId <= 0) {
    errors.push('API_ID باید یک عدد صحیح مثبت باشد (از my.telegram.org).');
  }
  if (!config.apiHash) {
    errors.push('API_HASH خالی است (از my.telegram.org).');
  } else if (!/^[0-9a-fA-F]{16,64}$/.test(config.apiHash)) {
    errors.push('API_HASH معتبر به نظر نمی‌رسد (باید رشتهٔ هگز باشد).');
  }
  if (!config.stringSession) {
    errors.push(
      'STRING_SESSION خالی است؛ اول `npm run login` را اجرا کن و خروجی را در .env (یا متغیرهای محیطی سرور) بگذار.',
    );
  }
  if (typeof config.cmdPrefix !== 'string' || config.cmdPrefix.length === 0) {
    errors.push('CMD_PREFIX نباید خالی باشد.');
  }
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    errors.push('PORT باید بین 1 تا 65535 باشد.');
  }
  return errors;
}

module.exports = {
  DEFAULTS,
  loadConfig,
  validateConfig,
  parseBool,
  parseIntInRange,
};
