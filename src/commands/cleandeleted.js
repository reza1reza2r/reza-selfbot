'use strict';

const { Api } = require('telegram');
const { fetchAllDialogs, sampleList, clearDialogsCache } = require('../lib/dialogs');
const { editStatus } = require('../lib/ui');
const { escapeHtml } = require('../lib/format');
const { runBatch } = require('../lib/batch');
const { getEntity, getClassName, isPinnedDialog } = require('../lib/filters');
const logger = require('../logger');

function isDeletedAccountDialog(dialog) {
  const entity = getEntity(dialog);
  if (!entity) return false;
  if (getClassName(entity) !== 'User') return false;
  if (isPinnedDialog(dialog)) return false;
  return entity.deleted === true;
}

const cleandeletedCommand = {
  name: 'cleandeleted',
  description: 'پاک‌سازی چت‌های Deleted Account (غیرپین)',
  longRunning: true,

  async run(ctx) {
    const p = ctx.config.cmdPrefix;
    const args = Array.isArray(ctx.args) ? ctx.args : [];
    const mode = (args[0] || 'dry').toLowerCase();
    const arg2 = args[1] !== undefined ? String(args[1]).toLowerCase() : null;
    const scanAll = arg2 === 'all' || mode === 'all';
    const effectiveMode = mode === 'all' ? 'del' : mode;
    const limit = arg2 && arg2 !== 'all' ? Number(arg2) : null;

    if (!['dry', 'del'].includes(effectiveMode)) {
      await ctx.reply(
        `⚠️ حالت نامعتبر.\n` +
          `مثال: <code>${p}cleandeleted dry</code> یا <code>${p}cleandeleted del</code> یا <code>${p}cleandeleted del all</code> یا <code>${p}cleandeleted del 50</code>`,
      );
      return;
    }

    if (limit !== null && (!Number.isFinite(limit) || limit < 1)) {
      await ctx.reply(`⚠️ عدد limit باید مثبت باشد. مثال: <code>${p}cleandeleted del 50</code>`);
      return;
    }

    const status = await ctx.reply(
      scanAll
        ? '⏳ در حال اسکن کامل همهٔ گفتگوها برای Deleted Account...'
        : '⏳ در حال پیدا کردن چت‌های Deleted Account...',
    );
    const dialogs = await fetchAllDialogs(ctx.client, {
      forceRefresh: scanAll,
      maxPerFolder: scanAll ? 1000 : 250,
    });
    const matched = dialogs.filter(isDeletedAccountDialog);
    const targets = limit ? matched.slice(0, Math.floor(limit)) : matched;

    if (targets.length === 0) {
      await editStatus(status, '✅ هیچ چت <b>Deleted Account</b> غیرپین‌شده‌ای پیدا نشد.');
      return;
    }

    if (effectiveMode === 'dry') {
      const sample = sampleList(targets, 15);
      await editStatus(
        status,
        `🔍 <b>پیش‌نمایش پاک‌سازی Deleted Account</b>\n` +
          `تعداد پیدا‌شده: <b>${matched.length}</b> چت (غیرپین)\n\n` +
          `${sample}\n\n` +
          `برای حذف همه بفرست: <code>${p}cleandeleted del all</code>\n` +
          `برای حذف دسته‌ای: <code>${p}cleandeleted del 50</code>`,
      );
      return;
    }

    await editStatus(status, `🧹 شروع حذف <b>${targets.length}</b> چت Deleted Account...`);

    const summary = await runBatch({
      items: targets,
      actionDelayMs: ctx.config.actionDelayMs,
      maxFloodRetries: ctx.config.maxFloodRetries,
      maxFloodWaitSeconds: ctx.config.maxFloodWaitSeconds,
      onFlood: (seconds, attempt) => {
        logger.warn(`FLOOD_WAIT ${seconds}s — انتظار ${attempt} (cleandeleted)`);
      },
      onItem: async (dialog) => {
        const inputPeer = await ctx.client.getInputEntity(dialog.entity);
        await ctx.client.invoke(
          new Api.messages.DeleteHistory({
            peer: inputPeer,
            maxId: 0,
            revoke: true,
            justClear: false,
          }),
        );
      },
      onProgress: async (done, partial) => {
        await editStatus(
          status,
          `🧹 حذف Deleted Account: <b>${done}/${targets.length}</b>\nموفق: <code>${partial.ok}</code> — ناموفق: <code>${partial.failed}</code>`,
        );
      },
      progressEvery: 10,
    });

    if (summary.ok > 0) clearDialogsCache();

    const lines = [
      `✅ <b>پاک‌سازی Deleted Account تمام شد!</b>`,
      `موفق: <code>${summary.ok}</code> — ناموفق: <code>${summary.failed}</code> — کل: <code>${summary.total}</code>`,
    ];
    if (summary.aborted) {
      lines.push(`⏹ متوقف شد: <code>${escapeHtml(summary.abortedReason || '')}</code>`);
    }
    if (summary.errors.length > 0) {
      lines.push('نمونهٔ خطاها:');
      for (const error of summary.errors.slice(0, 3)) lines.push(`• <code>${escapeHtml(error)}</code>`);
    }

    logger.info(`cleandeleted تمام شد: ${summary.ok}/${summary.total} موفق، ${summary.failed} خطا.`);
    const finalText = lines.join('\n');
    const edited = await editStatus(status, finalText);
    if (!edited) await ctx.reply(finalText);
  },
};

module.exports = cleandeletedCommand;
