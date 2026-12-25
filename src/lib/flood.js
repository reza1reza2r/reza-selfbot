'use strict';

const { FloodWaitError } = require('telegram/errors');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isFloodWaitError(err) {
  if (!err) return false;
  if (err instanceof FloodWaitError) return true;
  const message = String(err.errorMessage || err.message || '');
  if (/^FLOOD_(PREMIUM_)?WAIT_\d+/.test(message)) return true;
  return err.code === 420 && typeof err.seconds === 'number';
}

function floodSeconds(err) {
  if (err && typeof err.seconds === 'number' && Number.isFinite(err.seconds)) {
    return Math.max(0, Math.floor(err.seconds));
  }
  const match = String((err && (err.errorMessage || err.message)) || '').match(/WAIT_(\d+)/);
  return match ? Number.parseInt(match[1], 10) : 0;
}

function fatalFloodError(code, message) {
  const err = new Error(message);
  err.code = code;
  err.fatal = true;
  return err;
}

/**
 * Run `fn` and automatically sleep & retry on Telegram FLOOD_WAIT errors,
 * up to `maxRetries` waits and only while the requested wait is <= `maxWaitSeconds`.
 * Waits beyond the cap abort with a fatal error instead of sleeping forever.
 */
async function withFloodWait(fn, { maxRetries = 3, maxWaitSeconds = 300, onFlood } = {}) {
  let retries = 0;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      if (!isFloodWaitError(err)) throw err;

      const seconds = floodSeconds(err);
      if (retries >= maxRetries) {
        throw fatalFloodError(
          'FLOOD_WAIT_RETRY_LIMIT',
          `FLOOD_WAIT_RETRY_LIMIT: بعد از ${retries} بار انتظار هنوز محدودیت است (آخرین: ${seconds} ثانیه)`,
        );
      }
      if (seconds > maxWaitSeconds) {
        throw fatalFloodError(
          'FLOOD_WAIT_TOO_LONG',
          `FLOOD_WAIT_TOO_LONG: تلگرام ${seconds} ثانیه انتظار می‌خواهد (سقف مجاز: ${maxWaitSeconds} ثانیه)`,
        );
      }

      retries += 1;
      if (typeof onFlood === 'function') {
        try {
          onFlood(seconds, retries);
        } catch {
          // ignore callback errors
        }
      }
      await sleep((seconds + 1) * 1000);
    }
  }
}

module.exports = { sleep, isFloodWaitError, floodSeconds, withFloodWait };
