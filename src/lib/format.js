'use strict';

/** Escape text for Telegram HTML parse mode. */
function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 3725 -> "1h 2m 5s" */
function formatDuration(totalSeconds) {
  let s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const days = Math.floor(s / 86400);
  s -= days * 86400;
  const hours = Math.floor(s / 3600);
  s -= hours * 3600;
  const minutes = Math.floor(s / 60);
  s -= minutes * 60;
  const parts = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  parts.push(`${s}s`);
  return parts.join(' ');
}

/** Bytes -> "45.2 MB" */
function formatBytes(bytes) {
  const mb = Number(bytes) / (1024 * 1024);
  if (!Number.isFinite(mb)) return '0.0 MB';
  return `${mb.toFixed(1)} MB`;
}

/** Short single-line error text safe for logs and Telegram messages. */
function shortError(err) {
  if (!err) return 'خطای ناشناخته';
  const message = err.errorMessage || err.message || String(err);
  return String(message).split('\n')[0].slice(0, 160);
}

module.exports = { escapeHtml, formatDuration, formatBytes, shortError };
