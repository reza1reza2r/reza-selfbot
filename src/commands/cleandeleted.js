'use strict';

const { Api } = require('telegram');
const { fetchAllDialogs, sampleList } = require('../lib/dialogs');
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
    const limit = args[1] !== undefined ? Number(args[1]) : null;

    if (!['dry', 'del'].includes(mode)) {
      await ctx.reply(
        `⚠️ حالت نامعتبر.\n` +
          `مثال: <code>${p}cleandeleted dry</code> یا <code>${p}cleandeleted del</code> یا <code>${p}cleandeleted del 50</code>`,
      );
      return;
    }

    if (limit !== null && (!Number.isFinite(limit) || limit < 1)) {
      await ctx.reply(`⚠️ عدد limit باید مثبت باشد. مثال: <code>${p}cleandeleted del 50</code>`);
      return;
    }

    const status = await ctx.reply('⏳ در حال پیدا کردن چت‌های Deleted Account...');
    const dialogs = await fetchAllDialogs(ctx.client);
    const matched = dialogs.filter(isDeletedAccountDialog);
    const targets = limit ? matched.slice(0, Math.floor(limit)) : matched;

    if (targets.length === 0) {
      await editStatus(ctx.client, status, '✅ هیچ چت <b>Deleted Account</b> غیرپین‌شده‌ای پیدا نشد.');
      return;
    }

    if (mode === 'dry') {
      const sample = sampleList(targets, 15);
      await editStatus(
        ctx.client,
        status,
        `🔍 <b>پیش‌نمایش پاک‌سازی Deleted Account</b>\n` +
          `تعداد پیدا‌شده: <b>${matched.length}</b> چت (غیرپین)\n\n` +
          `${sample}\n\n` +
          `برای حذف همه بفرست: <code>${p}cleandeleted del</code>\n` +
          `برای حذف دسته‌ای: <code>${p}cleandeleted del 50</code>`,
      );
      return;
    }

    await editStatus(ctx.client, status, `🧹 شروع حذف <b>${targets.length}</b> چت Deleted Account...`);

    const summary = await runBatch({
      items: targets,
      delayMs: ctx.config.actionDelayMs,
      floodOptions: {
        maxWaitSeconds: ctx.config.maxFloodWaitSeconds,
        maxRetries: ctx.config.maxFloodRetries,
      },
      onProgress: async (done, total, okCount, failCount) => {
        if (done % 10 === 0 || done === total) {
          await editStatus(
            ctx.client,
            status,
            `🧹 حذف Deleted Account: <b>${done}/${total}</b>\nموفق: ${okCount} | خطا: ${failCount}`,
          );
        }
      },
      action: async (dialog) => {
        const peer = dialog.inputEntity || dialog.entity;
        await ctx.client.invoke(
          new Api.messages.DeleteHistory({
            peer,
            maxId: 0,
            revoke: true,
          }),
        );
      },
    });

    logger.info(`cleandeleted تمام شد: ${summary.ok}/${summary.total} موفق، ${summary.fail} خطا.`);
    await editStatus(
      ctx.client,
      status,
      `✅ <b>پاک‌سازی Deleted Account تمام شد!</b>\n` +
        `حذف‌شده: <b>${summary.ok}</b> از <b>${summary.total}</b>\n` +
        `خطا: ${summary.fail}` +
        (summary.aborted ? `\n⚠️ متوقف شد: <code>${escapeHtml(summary.abortReason || 'flood_wait')}</code>` : ''),
    );
  },
};

module.exports = cleandeletedCommand;
