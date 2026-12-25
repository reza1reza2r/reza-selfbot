'use strict';

const { Api } = require('telegram');
const { fetchAllDialogs, sampleList } = require('../lib/dialogs');
const { editStatus } = require('../lib/ui');
const { escapeHtml } = require('../lib/format');
const { runBatch } = require('../lib/batch');
const { parseLeaveArgs } = require('../lib/args');
const { canLeaveChannel } = require('../lib/filters');
const logger = require('../logger');

const SAMPLE_SIZE = 20;

module.exports = {
  name: 'leavechannels',
  description: 'ترک کانال‌های غیرسنجاق و غیرمالک (dry/run)',
  longRunning: true,

  async run(ctx) {
    const prefix = ctx.config.cmdPrefix;
    const options = parseLeaveArgs(ctx.args);

    if (!options.ok) {
      await ctx.reply(
        `⚠️ ${escapeHtml(options.error)}\nمثال: <code>${prefix}leavechannels dry</code> یا <code>${prefix}leavechannels run</code>`,
      );
      return;
    }

    const status = await ctx.reply('⏳ در حال خواندن گفتگوها...');
    const dialogs = await fetchAllDialogs(ctx.client);
    const targets = dialogs.filter(canLeaveChannel);

    if (options.mode === 'dry') {
      const lines = [
        '🧪 <b>پیش‌نمایش ترک کانال‌ها</b> — بدون هیچ تغییری',
        `کانال‌های واجد شرایط: <code>${targets.length}</code>`,
        'فیلترها: فقط کانال‌های پخش (نه گروه)، غیرسنجاق، غیرمالک/ادمین، بدون تیک‌آبی',
        '',
      ];
      if (targets.length === 0) {
        lines.push('✅ کانال واجد شرایطی پیدا نشد.');
      } else {
        lines.push('<b>نمونه (حداکثر ۲۰ مورد):</b>');
        lines.push(sampleList(targets, SAMPLE_SIZE));
        if (targets.length > SAMPLE_SIZE) lines.push(`… و ${targets.length - SAMPLE_SIZE} مورد دیگر`);
        lines.push('');
        lines.push(`برای اجرای واقعی: <code>${prefix}leavechannels run</code>`);
      }
      const text = lines.join('\n');
      const edited = await editStatus(status, text);
      if (!edited) await ctx.reply(text);
      return;
    }

    if (targets.length === 0) {
      const text = '✅ کانال واجد شرایطی برای ترک پیدا نشد.';
      const edited = await editStatus(status, text);
      if (!edited) await ctx.reply(text);
      return;
    }

    await editStatus(status, `🚪 در حال ترک ${targets.length} کانال...`);

    const summary = await runBatch({
      items: targets,
      actionDelayMs: ctx.config.actionDelayMs,
      maxFloodRetries: ctx.config.maxFloodRetries,
      maxFloodWaitSeconds: ctx.config.maxFloodWaitSeconds,
      onFlood: (seconds, attempt) => {
        logger.warn(`FLOOD_WAIT ${seconds}s — انتظار ${attempt} (leavechannels)`);
      },
      onItem: async (dialog) => {
        const inputPeer = await ctx.client.getInputEntity(dialog.entity);
        await ctx.client.invoke(new Api.channels.LeaveChannel({ channel: inputPeer }));
      },
      onProgress: async (done, partial) => {
        await editStatus(
          status,
          `🚪 در حال ترک کانال‌ها... ${done}/${targets.length}\nموفق: <code>${partial.ok}</code> — ناموفق: <code>${partial.failed}</code>`,
        );
      },
      progressEvery: 10,
    });

    const lines = [
      '✅ <b>ترک کانال‌ها تمام شد</b>',
      `موفق: <code>${summary.ok}</code> — ناموفق: <code>${summary.failed}</code> — کل: <code>${summary.total}</code>`,
    ];
    if (summary.aborted) lines.push(`⏹ متوقف شد: <code>${escapeHtml(summary.abortedReason || '')}</code>`);
    if (summary.errors.length > 0) {
      lines.push('نمونهٔ خطاها:');
      for (const error of summary.errors.slice(0, 3)) lines.push(`• <code>${escapeHtml(error)}</code>`);
    }

    const finalText = lines.join('\n');
    const edited = await editStatus(status, finalText);
    if (!edited) await ctx.reply(finalText);
  },
};
