'use strict';

const { NewMessage } = require('telegram/events');
const { escapeHtml } = require('../lib/format');
const logger = require('../logger');

const state = {
  enabled: false,
  text: process.env.AUTOREPLY_TEXT || 'سلام! الان نیستم، به‌محض اینکه آنلاین بشم جوابت رو می‌دم 🙏',
  cooldownMinutes: Math.max(1, Number(process.env.AUTOREPLY_COOLDOWN_MINUTES) || 30),
  lastRepliedAt: new Map(),
};

let listenerRegistered = false;

function registerAutoReplyListener(client, ownerId) {
  if (listenerRegistered) return;
  listenerRegistered = true;

  client.addEventHandler(async (event) => {
    try {
      if (!state.enabled) return;
      if (!event || !event.isPrivate) return;
      const msg = event.message;
      if (!msg || msg.out === true || msg.post === true) return;

      const senderId = msg.senderId !== undefined && msg.senderId !== null ? String(msg.senderId) : '';
      if (!senderId || (ownerId !== undefined && senderId === String(ownerId))) return;

      // Skip bots & Telegram service accounts
      let sender;
      try {
        sender = await msg.getSender();
      } catch {
        return;
      }
      if (!sender || sender.bot === true || sender.support === true || sender.verified === true) return;
      if (sender.className && sender.className !== 'User') return;

      const now = Date.now();
      const cooldownMs = state.cooldownMinutes * 60 * 1000;
      const prev = state.lastRepliedAt.get(senderId) || 0;
      if (now - prev < cooldownMs) return;

      state.lastRepliedAt.set(senderId, now);
      if (state.lastRepliedAt.size > 2000) {
        state.lastRepliedAt.delete(state.lastRepliedAt.keys().next().value);
      }

      await client.sendMessage(event.chatId || senderId, {
        message: state.text,
        replyTo: msg.id,
        linkPreview: false,
      });
      logger.info(`پاسخ خودکار ارسال شد (کاربر: ${senderId}).`);
    } catch (err) {
      logger.error('خطا در ارسال پاسخ خودکار:', err && err.message ? err.message : err);
    }
  }, new NewMessage({ incoming: true }));
}

const autoreplyCommand = {
  name: 'autoreply',
  description: 'منشی خودکار برای پیام‌های شخصی (پی‌وی)',
  longRunning: false,

  async run(ctx) {
    const p = ctx.config.cmdPrefix;
    const raw = (ctx.raw || '').trim();
    const parts = raw ? raw.split(/\s+/) : [];
    const sub = (parts[0] || 'status').toLowerCase();

    if (sub === 'on') {
      const customText = raw.slice(parts[0].length).trim();
      if (customText) state.text = customText;
      state.enabled = true;
      await ctx.reply(
        `✅ <b>منشی خودکار روشن شد!</b>\n` +
          `متن پاسخ:\n<code>${escapeHtml(state.text)}</code>\n` +
          `فاصلهٔ تکرار برای هر نفر: <b>${state.cooldownMinutes} دقیقه</b>\n` +
          `برای خاموش کردن: <code>${p}autoreply off</code>`,
      );
      return;
    }

    if (sub === 'off') {
      state.enabled = false;
      await ctx.reply('🔴 <b>منشی خودکار خاموش شد.</b>');
      return;
    }

    if (sub === 'cooldown') {
      const minutes = Number(parts[1]);
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
        await ctx.reply(`⚠️ عدد معتبر بین ۱ تا ۱۴۴۰ دقیقه وارد کن.\nمثال: <code>${p}autoreply cooldown 30</code>`);
        return;
      }
      state.cooldownMinutes = Math.floor(minutes);
      await ctx.reply(`⏱ فاصلهٔ تکرار پاسخ خودکار روی <b>${state.cooldownMinutes} دقیقه</b> تنظیم شد.`);
      return;
    }

    await ctx.reply(
      `💬 <b>وضعیت منشی خودکار:</b> ${state.enabled ? '🟢 روشن' : '🔴 خاموش'}\n` +
        `متن پاسخ:\n<code>${escapeHtml(state.text)}</code>\n` +
        `فاصلهٔ تکرار برای هر نفر: <b>${state.cooldownMinutes} دقیقه</b>\n\n` +
        `دستورها:\n` +
        `<code>${p}autoreply on متن پاسخ</code>\n` +
        `<code>${p}autoreply off</code>\n` +
        `<code>${p}autoreply cooldown 30</code>`,
    );
  },
};

module.exports = {
  command: autoreplyCommand,
  registerAutoReplyListener,
  state,
};
