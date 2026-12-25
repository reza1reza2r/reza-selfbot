'use strict';

const { escapeHtml } = require('../lib/format');
const logger = require('../logger');

// Map<userIdStr, { id: string, label: string, username: string, target: string, targetLabel: string, lastState: 'online'|'offline'|'unknown', lastAlertAt: number }>
const watched = new Map();
const ALERT_COOLDOWN_MS = 2 * 60 * 1000;
const POLL_INTERVAL_MS = 15 * 1000;
let defaultTarget = 'me';
let pollTimer = null;

function normalizeTarget(raw) {
  if (!raw) return 'me';
  const s = String(raw).trim();
  if (!s || s.toLowerCase() === 'me' || s.toLowerCase() === 'saved') return 'me';
  return s;
}

function formatNowTehran() {
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toLocaleTimeString('en-GB');
  }
}

function userLabel(entity, fallback) {
  if (!entity) return fallback || 'کاربر';
  const full = [entity.firstName, entity.lastName].filter(Boolean).join(' ').trim();
  const uname = entity.username ? `@${entity.username}` : '';
  if (full && uname) return `${full} (${uname})`;
  return full || uname || fallback || String(entity.id);
}

function isOnlineStatus(status) {
  if (!status || typeof status !== 'object') return false;
  return status.className === 'UserStatusOnline';
}

async function handleStatusTransition(client, entry, onlineNow, source) {
  const prev = entry.lastState;
  entry.lastState = onlineNow ? 'online' : 'offline';

  if (!onlineNow || prev === 'online') return;
  const now = Date.now();
  if (now - entry.lastAlertAt < ALERT_COOLDOWN_MS) return;
  entry.lastAlertAt = now;

  const dest = entry.target || defaultTarget || 'me';
  const text =
    `🟢 <b>${escapeHtml(entry.label)}</b> همین الان <b>آنلاین</b> شد!\n` +
    `🕒 ساعت: <code>${escapeHtml(formatNowTehran())}</code>`;

  try {
    await client.sendMessage(dest, {
      message: text,
      parseMode: 'html',
      linkPreview: false,
    });
    logger.info(`گزارش آنلاین شدن ${entry.label} (${source}) به ${dest} ارسال شد.`);
  } catch (err) {
    logger.warn(`خطا در ارسال هشدار آنلاین شدن به ${dest}:`, (err && err.message) || err);
    // Fallback notification to Saved Messages so the user sees why target failed
    if (dest !== 'me') {
      try {
        await client.sendMessage('me', {
          message:
            `${text}\n\n⚠️ <i>ارسال به مقصد</i> <code>${escapeHtml(dest)}</code> <i>ناموفق بود:</i> ` +
            `<code>${escapeHtml((err && err.message) || err)}</code>`,
          parseMode: 'html',
          linkPreview: false,
        });
      } catch {
        // ignore fallback failure
      }
    }
  }
}

function registerWatchListener(client) {
  // 1) Real-time update listener
  client.addEventHandler(async (update) => {
    try {
      if (!update || update.className !== 'UpdateUserStatus') return;
      const entry = watched.get(String(update.userId));
      if (!entry) return;
      await handleStatusTransition(client, entry, isOnlineStatus(update.status), 'push');
    } catch (err) {
      logger.warn('خطا در UpdateUserStatus:', (err && err.message) || err);
    }
  });

  // 2) Gentle 15s polling fallback (GramJS often skips UpdateUserStatus for non-open chats)
  if (!pollTimer) {
    pollTimer = setInterval(async () => {
      if (watched.size === 0) return;
      for (const entry of watched.values()) {
        try {
          const fresh = await client.getEntity(entry.username ? `@${entry.username}` : entry.id);
          if (fresh && fresh.status) {
            await handleStatusTransition(client, entry, isOnlineStatus(fresh.status), 'poll');
          }
        } catch (err) {
          logger.warn(`خطا در بررسی وضعیت ${entry.label}:`, (err && err.message) || err);
        }
      }
    }, POLL_INTERVAL_MS);
    if (typeof pollTimer.unref === 'function') pollTimer.unref();
  }
}

const watchCommand = {
  name: 'watch',
  description: 'پایش آنلاین شدن یک کاربر و ارسال هشدار',
  longRunning: false,

  async run(ctx) {
    const p = ctx.config.cmdPrefix;
    const args = Array.isArray(ctx.args) ? ctx.args : [];
    const targetUserRaw = args[0];

    if (!targetUserRaw) {
      await ctx.reply(
        `⚠️ آیدی کاربر را بده.\n` +
          `مثال:\n` +
          `<code>${p}watch @username</code> — خبر در Saved Messages\n` +
          `<code>${p}watch @username @destination</code> — خبر در پیوی یک آیدی دیگر\n` +
          `<code>${p}unwatch @username</code> — توقف پایش\n` +
          `<code>${p}watchlist</code> — لیست پایش‌ها`,
      );
      return;
    }

    const destRaw = args[1] ? normalizeTarget(args[1]) : defaultTarget;
    let dest = destRaw;
    let destLabel = destRaw === 'me' ? 'Saved Messages' : destRaw;

    if (destRaw !== 'me') {
      try {
        const destEntity = await ctx.client.getEntity(destRaw);
        destLabel = userLabel(destEntity, destRaw);
        dest = destEntity.id ? destEntity : destRaw;
      } catch (err) {
        await ctx.reply(
          `⚠️ مقصد <code>${escapeHtml(destRaw)}</code> پیدا نشد؛ لطفاً آیدی دقیق را چک کن.\n` +
            `خطا: <code>${escapeHtml((err && err.message) || err)}</code>`,
        );
        return;
      }
    }

    let entity;
    try {
      entity = await ctx.client.getEntity(targetUserRaw);
    } catch (err) {
      await ctx.reply(
        `❌ کاربر <code>${escapeHtml(targetUserRaw)}</code> پیدا نشد: <code>${escapeHtml((err && err.message) || err)}</code>`,
      );
      return;
    }

    if (!entity || entity.className !== 'User') {
      await ctx.reply('⚠️ این آیدی متعلق به یک کاربر معمولی نیست (کانال/گروه را نمی‌توان پایش آنلاین کرد).');
      return;
    }

    const idStr = String(entity.id);
    const label = userLabel(entity, targetUserRaw);
    const currentOnline = isOnlineStatus(entity.status);
    const privacyHidden =
      entity.status &&
      ['UserStatusRecently', 'UserStatusLastWeek', 'UserStatusLastMonth'].includes(entity.status.className);

    watched.set(idStr, {
      id: idStr,
      label,
      username: entity.username || '',
      target: dest,
      targetLabel: destLabel,
      lastState: currentOnline ? 'online' : 'offline',
      lastAlertAt: 0,
    });

    const privacyNote = privacyHidden
      ? `\n\n⚠️ <b>توجه:</b> وضعیت آخرین بازدید این کاربر مخفی است (recently/hidden)؛ تلگرام ممکن است رویداد دقیق آنلاین شدنش را نفرستد.`
      : '';

    await ctx.reply(
      `👁 پایش آنلاین شدن فعال شد! (هر ۱۵ ثانیه + لحظه‌ای)\n` +
        `کاربر: <b>${escapeHtml(label)}</b>\n` +
        `وضعیت فعلی: ${currentOnline ? '🟢 آنلاین' : '⚪️ آفلاین/نامشخص'}\n` +
        `مقصد هشدار: <b>${escapeHtml(destLabel)}</b>` +
        privacyNote,
    );
  },
};

const unwatchCommand = {
  name: 'unwatch',
  description: 'توقف پایش آنلاین شدن کاربر',
  longRunning: false,

  async run(ctx) {
    const p = ctx.config.cmdPrefix;
    const args = Array.isArray(ctx.args) ? ctx.args : [];
    const raw = args[0];
    if (!raw) {
      await ctx.reply(`⚠️ مثال: <code>${p}unwatch @username</code> یا <code>${p}unwatch all</code>`);
      return;
    }

    if (raw.toLowerCase() === 'all') {
      const count = watched.size;
      watched.clear();
      await ctx.reply(`🧹 پایش همهٔ کاربران متوقف شد (${count} مورد).`);
      return;
    }

    const needle = raw.replace(/^@/, '').toLowerCase();
    let removed = null;
    for (const [id, entry] of watched.entries()) {
      if (
        id === raw ||
        (entry.username && entry.username.toLowerCase() === needle) ||
        entry.label.toLowerCase().includes(needle)
      ) {
        removed = entry;
        watched.delete(id);
        break;
      }
    }

    if (!removed) {
      await ctx.reply(`⚠️ کاربر <code>${escapeHtml(raw)}</code> در لیست پایش نبود.`);
      return;
    }

    await ctx.reply(`✅ پایش <b>${escapeHtml(removed.label)}</b> متوقف شد.`);
  },
};

const watchlistCommand = {
  name: 'watchlist',
  description: 'نمایش لیست کاربران در حال پایش',
  longRunning: false,

  async run(ctx) {
    if (watched.size === 0) {
      await ctx.reply('📭 فعلاً هیچ کاربری در لیست پایش نیست.');
      return;
    }

    const lines = ['👁 <b>لیست پایش آنلاین شدن:</b>'];
    let i = 1;
    for (const entry of watched.values()) {
      const destText = entry.targetLabel || (entry.target === 'me' ? 'Saved Messages' : String(entry.target));
      const statusEmoji = entry.lastState === 'online' ? '🟢' : '⚪️';
      lines.push(`${i}. ${statusEmoji} <b>${escapeHtml(entry.label)}</b> → <code>${escapeHtml(destText)}</code>`);
      i += 1;
    }
    await ctx.reply(lines.join('\n'));
  },
};

module.exports = {
  commands: [watchCommand, unwatchCommand, watchlistCommand],
  registerWatchListener,
};
