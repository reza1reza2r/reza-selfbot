'use strict';

const { Api } = require('telegram');
const { fetchAllDialogs, sampleList } = require('../lib/dialogs');
const { editStatus } = require('../lib/ui');
const { escapeHtml } = require('../lib/format');
const { runBatch } = require('../lib/batch');
const { parseCleanArgs, parseUnreadCleanArgs } = require('../lib/args');
const { canCleanBot, hasAtLeastUnread } = require('../lib/filters');
const logger = require('../logger');

const SAMPLE_SIZE = 20;

function modeLabel(mode) {
  if (mode === 'block') return 'بلاک + حذف چت';
  if (mode === 'del') return 'حذف چت و تاریخچه';
  return 'پیش‌نمایش (بدون تغییر)';
}

function usageText(prefix, unread) {
  if (unread) {
    return (
      `⚠️ <code>${prefix}cleanbots_unread &lt;min&gt; [dry|del|block] [limit]</code>\n` +
      `مثال: <code>${prefix}cleanbots_unread 3 dry</code> یا <code>${prefix}cleanbots_unread 5 block 100</code>`
    );
  }
  return (
    `⚠️ <code>${prefix}cleanbots [dry|del|block] [limit]</code>\n` +
    `مثال: <code>${prefix}cleanbots dry</code> یا <code>${prefix}cleanbots del 50</code>`
  );
}

async function runCleanup(ctx, { unreadMode }) {
  const { prefix } = { prefix: ctx.config.cmdPrefix };

  let options;
  if (unreadMode) {
    options = parseUnreadCleanArgs(ctx.args);
  } else {
    options = parseCleanArgs(ctx.args);
  }

  if (!options.ok) {
    await ctx.reply(`${escapeHtml(options.error)}\n${usageText(prefix, unreadMode)}`);
    return;
  }

  const { mode, limit } = options;
  const minUnread = unreadMode ? options.min : null;

  const status = await ctx.reply('⏳ در حال خواندن گفتگوها...');
  const dialogs = await fetchAllDialogs(ctx.client);

  let targets = dialogs.filter((dialog) => {
    if (!canCleanBot(dialog)) return false;
    if (unreadMode && !hasAtLeastUnread(dialog, minUnread)) return false;
    return true;
  });

  const matchedTotal = targets.length;
  if (limit && targets.length > limit) targets = targets.slice(0, limit);

  const filterLine = unreadMode
    ? `فیلترها: ربات بدون تیک‌آبی، غیرسنجاق، با حداقل ${minUnread} پیام نخوانده`
    : 'فیلترها: فقط ربات بدون تیک‌آبی، غیرسنجاق، بدون مالکیت/ادمین بودن';

  if (mode === 'dry') {
    const lines = [
      `🧪 <b>پیش‌نمایش پاک‌سازی ربات‌ها${unreadMode ? ' (خوانده‌نشده)' : ''}</b> — بدون هیچ تغییری`,
      `ربات‌های واجد شرایط: <code>${matchedTotal}</code>` +
        (limit ? ` — محدود به <code>${targets.length}</code> مورد اول` : ''),
      filterLine,
      '',
    ];

    if (targets.length === 0) {
      lines.push('✅ ربات واجد شرایطی پیدا نشد.');
    } else {
      lines.push('<b>نمونه (حداکثر ۲۰ مورد):</b>');
      lines.push(sampleList(targets, SAMPLE_SIZE));
      if (targets.length > SAMPLE_SIZE) {
        lines.push(`… و ${targets.length - SAMPLE_SIZE} مورد دیگر`);
      }
      lines.push('');
      lines.push('برای اجرای واقعی:');
      lines.push(`<code>${prefix}cleanbots${unreadMode ? '_unread ' + minUnread : ''} del${limit ? ' ' + limit : ''}</code> — حذف چت و تاریخچه`);
      lines.push(`<code>${prefix}cleanbots${unreadMode ? '_unread ' + minUnread : ''} block${limit ? ' ' + limit : ''}</code> — بلاک کردن + حذف`);
    }

    const text = lines.join('\n');
    const edited = await editStatus(status, text);
    if (!edited) await ctx.reply(text);
    return;
  }

  if (targets.length === 0) {
    const text = `✅ ربات واجد شرایطی برای پاک‌سازی پیدا نشد.\n${filterLine}`;
    const edited = await editStatus(status, text);
    if (!edited) await ctx.reply(text);
    return;
  }

  const startedText =
    `🧹 <b>پاک‌سازی ربات‌ها</b> — حالت: ${modeLabel(mode)}\n` +
    `تعداد: <code>${targets.length}</code> (از ${matchedTotal} واجد شرایط)\n` +
    'در حال اجرا...';
  await editStatus(status, startedText);

  const summary = await runBatch({
    items: targets,
    actionDelayMs: ctx.config.actionDelayMs,
    maxFloodRetries: ctx.config.maxFloodRetries,
    maxFloodWaitSeconds: ctx.config.maxFloodWaitSeconds,
    onFlood: (seconds, attempt) => {
      logger.warn(`FLOOD_WAIT ${seconds}s — انتظار ${attempt} (cleanbots)`);
    },
    onItem: async (dialog) => {
      const inputPeer = await ctx.client.getInputEntity(dialog.entity);
      if (mode === 'block') {
        await ctx.client.invoke(new Api.contacts.Block({ id: inputPeer }));
      }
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
        `🧹 در حال پاک‌سازی... ${done}/${targets.length}\nموفق: <code>${partial.ok}</code> — ناموفق: <code>${partial.failed}</code>`,
      );
    },
    progressEvery: 10,
  });

  const lines = [
    `✅ <b>پاک‌سازی ربات‌ها تمام شد</b> — حالت: ${modeLabel(mode)}`,
    `موفق: <code>${summary.ok}</code> — ناموفق: <code>${summary.failed}</code> — کل: <code>${summary.total}</code>`,
  ];
  if (summary.aborted) {
    lines.push(`⏹ متوقف شد: <code>${escapeHtml(summary.abortedReason || '')}</code>`);
  }
  if (summary.errors.length > 0) {
    lines.push('نمونهٔ خطاها:');
    for (const error of summary.errors.slice(0, 3)) lines.push(`• <code>${escapeHtml(error)}</code>`);
  }

  const finalText = lines.join('\n');
  const edited = await editStatus(status, finalText);
  if (!edited) await ctx.reply(finalText);
}

const cleanbotsCommand = {
  name: 'cleanbots',
  description: 'پاک‌سازی ربات‌های بدون تیک‌آبی (dry/del/block)',
  longRunning: true,
  async run(ctx) {
    await runCleanup(ctx, { unreadMode: false });
  },
};

const cleanbotsUnreadCommand = {
  name: 'cleanbots_unread',
  description: 'پاک‌سازی ربات‌های بدون تیک‌آبی با حداقل پیام نخوانده',
  longRunning: true,
  async run(ctx) {
    await runCleanup(ctx, { unreadMode: true });
  },
};

module.exports = { commands: [cleanbotsCommand, cleanbotsUnreadCommand] };
