'use strict';

module.exports = {
  name: 'help',
  description: 'لیست دستورها و مثال‌ها',
  longRunning: false,

  async run(ctx) {
    const p = ctx.config.cmdPrefix;
    const text = [
      '🤖 <b>سلف‌بات رضا — راهنما</b>',
      '',
      '<b>دستورات:</b>',
      `<code>${p}help</code> — همین راهنما`,
      `<code>${p}ping</code> — تست اتصال + آپ‌تایم + RAM`,
      `<code>${p}stats</code> — آمار زندهٔ گفتگوها`,
      `<code>${p}stop</code> — لغو فوری عملیات گروهی در حال اجرا`,
      `<code>${p}cleanbots [dry|del|block] [limit]</code> — پاک‌سازی ربات‌های بدون تیک‌آبی (پیش‌فرض: dry)`,
      `<code>${p}cleanbots_unread &lt;min&gt; [dry|del|block] [limit]</code> — فقط ربات‌هایی با حداقل min پیام نخوانده`,
      `<code>${p}cleandeleted [dry|del] [limit]</code> — پاک‌سازی چت‌های Deleted Account (غیرپین)`,
      `<code>${p}leavechannels [dry|run]</code> — ترک کانال‌های غیرسنجاق و غیرمالک (پیش‌فرض: dry)`,
      `<code>${p}muteall [bots|channels|dry]</code> — بی‌صدا کردن دائمیِ ربات‌ها یا کانال‌ها`,
      `<code>${p}save</code> — با ریپلای روی یک پیام/مدیا، کپی آن را در Saved Messages ذخیره می‌کند`,
      `<code>${p}autoreply [on متن|off|cooldown دقیقه]</code> — منشی خودکار برای پیام‌های شخصی (پی‌وی)`,
      `<code>${p}watch @user [@target]</code> — هشدار آنلاین شدن کاربر (در Saved Messages یا پیوی @target)`,
      `<code>${p}unwatch @user|all</code> — توقف پایش آنلاین شدن`,
      `<code>${p}watchlist</code> — لیست کاربران در حال پایش`,
      '',
      '<b>مثال‌ها:</b>',
      `<code>${p}cleanbots dry</code>`,
      `<code>${p}cleanbots del 50</code>`,
      `<code>${p}cleanbots_unread 3 block</code>`,
      `<code>${p}leavechannels run</code>`,
      `<code>${p}muteall channels</code>`,
      '',
      '🛡 <b>محافظت خودکار:</b> چت‌های شخصی انسان‌ها، ربات‌های تیک‌آبی، چت‌های سنجاق‌شده و کانال/گروه‌های مالک یا ادمین هرگز دست نمی‌خورند.',
      '🔒 همهٔ دستورها فقط روی پیام‌های ارسالیِ خودت (از Saved Messages) اجرا می‌شوند.',
    ].join('\n');

    await ctx.reply(text);
  },
};
