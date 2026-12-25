'use strict';

const { Api } = require('telegram');
const { fetchAllDialogs, sampleList } = require('../lib/dialogs');
const { editStatus } = require('../lib/ui');
const { escapeHtml } = require('../lib/format');
const { runBatch } = require('../lib/batch');
const { parseMuteArgs } = require('../lib/args');
const { canMuteBot, canMuteChannel } = require('../lib/filters');
const logger = require('../logger');

const MUTE_FOREVER = 2147483647; // max int32 -> muted "forever"
const SAMPLE_SIZE = 15;

function muteSettings() {
  return new Api.InputPeerNotifySettings({
    showPreviews: false,
    silent: true,
    muteUntil: MUTE_FOREVER,
  });
}

async function muteDialog(client, dialog) {
  const inputPeer = await client.getInputEntity(dialog.entity);
  await client.invoke(
    new Api.account.UpdateNotifySettings({
      peer: new Api.InputNotifyPeer({ peer: inputPeer }),
      settings: muteSettings(),
    }),
  );
}

module.exports = {
  name: 'muteall',
  description: 'بی‌صدا کردن دائمی ربات‌ها یا کانال‌ها (bots/channels/dry)',
  longRunning: true,

  async run(ctx) {
    const prefix = ctx.config.cmdPrefix;
    const options = parseMuteArgs(ctx.args);

    if (!options.ok) {
      await ctx.reply(
        `⚠️ ${escapeHtml(options.error)}\nمثال: <code>${prefix}muteall dry</code> | <code>${prefix}muteall bots</code> | <code>${prefix}muteall channels</code>`,
      );
      return;
    }

    const status = await ctx.reply('⏳ در حال خواندن گفتگوها...');
    const dialogs = await fetchAllDialogs(ctx.client);
    const botTargets = dialogs.filter(canMuteBot);
    const channelTargets = dialogs.filter(canMuteChannel);

    if (options.target === 'dry') {
      const lines = [
        '🔇 <b>پیش‌نمایش بی‌صدا کردن دائمی</b> — بدون هیچ تغییری',
        `ربات‌های واجد شرایط (بدون تیک‌آبی، غیرسنجاق): <code>${botTargets.length}</code>`,
        `کانال‌های واجد شرایط (غیرسنجاق، غیرمالک/ادمین): <code>${channelTargets.length}</code>`,
        '',
      ];
      if (botTargets.length > 0) {
        lines.push('<b>نمونهٔ ربات‌ها:</b>');
        lines.push(sampleList(botTargets, SAMPLE_SIZE));
        lines.push('');
      }
      if (channelTargets.length > 0) {
        lines.push('<b>نمونهٔ کانال‌ها:</b>');
        lines.push(sampleList(channelTargets, SAMPLE_SIZE));
        lines.push('');
      }
      if (botTargets.length === 0 && channelTargets.length === 0) {
        lines.push('✅ موردی برای بی‌صدا کردن پیدا نشد.');
      } else {
        lines.push('برای اجرای واقعی:');
        lines.push(`<code>${prefix}muteall bots</code> — بی‌صدا کردن ربات‌ها`);
        lines.push(`<code>${prefix}muteall channels</code> — بی‌صدا کردن کانال‌ها`);
      }
      const text = lines.join('\n');
      const edited = await editStatus(status, text);
      if (!edited) await ctx.reply(text);
      return;
    }

    const targets = options.target === 'bots' ? botTargets : channelTargets;
    const label = options.target === 'bots' ? 'ربات‌ها' : 'کانال‌ها';

    if (targets.length === 0) {
      const text = `✅ ${label} واجد شرایطی برای بی‌صدا کردن پیدا نشد.`;
      const edited = await editStatus(status, text);
      if (!edited) await ctx.reply(text);
      return;
    }

    await editStatus(status, `🔇 در حال بی‌صدا کردن ${targets.length} ${label}...`);

    const summary = await runBatch({
      items: targets,
      actionDelayMs: ctx.config.actionDelayMs,
      maxFloodRetries: ctx.config.maxFloodRetries,
      maxFloodWaitSeconds: ctx.config.maxFloodWaitSeconds,
      onFlood: (seconds, attempt) => {
        logger.warn(`FLOOD_WAIT ${seconds}s — انتظار ${attempt} (muteall)`);
      },
      onItem: (dialog) => muteDialog(ctx.client, dialog),
      onProgress: async (done, partial) => {
        await editStatus(
          status,
          `🔇 در حال بی‌صدا کردن ${label}... ${done}/${targets.length}\nموفق: <code>${partial.ok}</code> — ناموفق: <code>${partial.failed}</code>`,
        );
      },
      progressEvery: 10,
    });

    const lines = [
      `✅ <b>بی‌صدا کردن ${label} تمام شد</b> (برای همیشه)`,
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
