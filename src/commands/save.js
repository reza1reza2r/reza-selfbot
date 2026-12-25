'use strict';

const { escapeHtml, shortError } = require('../lib/format');

module.exports = {
  name: 'save',
  description: 'ریپلای روی پیام/مدیا → کپی در Saved Messages',
  longRunning: false,

  async run(ctx) {
    const { message, client, config } = ctx;

    if (!message.replyTo) {
      await ctx.reply(
        `⚠️ روی یک پیام (متن یا مدیا) ریپلای بزن و بعد <code>${escapeHtml(config.cmdPrefix)}save</code> را بفرست.`,
      );
      return;
    }

    let replied;
    try {
      replied = await message.getReplyMessage();
    } catch (err) {
      replied = null;
    }
    if (!replied) {
      await ctx.reply('⚠️ پیامِ ریپلای‌شده پیدا نشد (شاید حذف شده باشد).');
      return;
    }

    // 1) Clean copy (no "forwarded from" header) -> works for text + most media.
    try {
      await client.sendMessage('me', { message: replied });
      await ctx.reply('✅ در <b>Saved Messages</b> ذخیره شد.');
      return;
    } catch (copyErr) {
      // 2) Fallback: forward the original message.
      try {
        const fromPeer = await message.getInputChat();
        await client.forwardMessages('me', {
          messages: [replied.id],
          fromPeer,
        });
        await ctx.reply('✅ در <b>Saved Messages</b> ذخیره شد (به‌صورت فوروارد).');
        return;
      } catch (forwardErr) {
        await ctx.reply(
          `❌ ذخیره نشد: <code>${escapeHtml(shortError(forwardErr) || shortError(copyErr))}</code>`,
        );
      }
    }
  },
};
