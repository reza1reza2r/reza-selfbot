'use strict';

const logger = require('../logger');
const { escapeHtml } = require('./format');
const { floodSeconds } = require('./flood');

const CACHE_TTL_MS = 3 * 60 * 1000;
// Cache is kept per client so extra accounts never receive account #1's dialogs.
let cacheByClient = new WeakMap();

function getCache(client) {
  return client ? cacheByClient.get(client) || null : null;
}

function setCache(client, list) {
  if (!client) return;
  cacheByClient.set(client, { list, at: Date.now() });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clearDialogsCache(client) {
  if (client) cacheByClient.delete(client);
  else cacheByClient = new WeakMap();
}

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label} بیش از ${Math.round(ms / 1000)} ثانیه طول کشید (احتمالاً محدودیت FLOOD تلگرام).`)), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/**
 * Fetch dialogs gently with caching, hard timeout + FloodWait protection.
 * Uses 100/folder by default so it finishes in ~1s and never hangs on FLOOD_WAIT.
 */
async function fetchAllDialogs(client, { forceRefresh = false, maxPerFolder = 250 } = {}) {
  const now = Date.now();
  const cached = getCache(client);
  if (!forceRefresh && cached && cached.list && now - cached.at < CACHE_TTL_MS) {
    return cached.list;
  }

  const byId = new Map();
  const folders = [0, 1]; // 0 = main list, 1 = archive

  for (const folder of folders) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const dialogs = await withTimeout(
          client.getDialogs({
            folder,
            limit: maxPerFolder,
          }),
          15000,
          `خواندن گفتگوها (پوشه ${folder})`,
        );
        for (const dialog of dialogs || []) {
          if (!dialog || !dialog.entity) continue;
          const key = String(dialog.id !== undefined ? dialog.id : dialog.entity.id);
          if (!byId.has(key)) byId.set(key, dialog);
        }
        if (folder === 0) await sleep(800);
        break;
      } catch (err) {
        const waitSec = floodSeconds ? floodSeconds(err) : null;
        if (waitSec && waitSec <= 120 && attempt === 0) {
          logger.warn(`FLOOD_WAIT در GetDialogs (folder=${folder}): ${waitSec}s صبر...`);
          await sleep((waitSec + 1) * 1000);
          continue;
        }
        if (folder === 0) {
          // Return stale cache (for this same client) instead of failing hard
          if (cached && cached.list && cached.list.length > 0) {
            logger.warn('GetDialogs خطا داد؛ از کش قبلی استفاده می‌شود:', err.message || err);
            return cached.list;
          }
          const secsMsg = waitSec ? ` (${waitSec} ثانیه صبر کن)` : '';
          const wrapped = new Error(
            (err && (err.errorMessage || err.message) ? String(err.errorMessage || err.message) : 'FLOOD_WAIT') +
              secsMsg,
          );
          throw wrapped;
        }
        logger.warn('خواندن گفتگوهای آرشیو ناموفق بود؛ ادامه می‌دهیم:', err.message || err);
        break;
      }
    }
  }

  const list = [...byId.values()];
  if (list.length > 0) {
    setCache(client, list);
  }
  return list;
}

function dialogLabel(dialog) {
  const entity = dialog && dialog.entity;
  const fullName = entity
    ? [entity.firstName, entity.lastName].filter(Boolean).join(' ').trim()
    : '';
  const name = (dialog && dialog.name) || fullName || (entity && entity.title) || 'بدون‌نام';
  const username = entity && entity.username ? `@${entity.username}` : '';
  return { name, username };
}

function describeDialog(dialog, index) {
  const { name, username } = dialogLabel(dialog);
  const unread = Number(dialog && dialog.unreadCount) || 0;
  const parts = [`${index + 1}. ${escapeHtml(name)}`];
  if (username) parts.push(`<code>${escapeHtml(username)}</code>`);
  if (unread > 0) parts.push(`نخوانده: ${unread}`);
  return parts.join(' — ');
}

function sampleList(dialogs, max = 20) {
  return (dialogs || [])
    .slice(0, max)
    .map((dialog, i) => describeDialog(dialog, i))
    .join('\n');
}

module.exports = { fetchAllDialogs, clearDialogsCache, dialogLabel, describeDialog, sampleList };
