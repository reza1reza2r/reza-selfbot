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
      '<b>چند اکانتی (.acc):</b>',
      `<code>${p}acc list</code> — لیست و وضعیت اکانت‌های متصل (اکانت #1 کنترلر است)`,
      `<code>${p}acc join &lt;@channel|لینک&gt; [@ch2 ...] [nomute] [all|1,2]</code> — عضویت در یک یا چند کانال/گروه (با فاصله، ویرگول یا خط جدید) و بی‌صدا کردن خودکار هر کانال؛ <code>nomute</code> = بدون بی‌صدا کردن`,
      `<code>${p}acc leave &lt;@channel|لینک&gt; [all|1,2]</code> — خروج اکانت‌ها از کانال/گروه`,
      `<code>${p}acc start &lt;@bot|لینک ربات&gt; [کد]</code> — استارت ربات با کد رفرال (لینک کامل با ?start= هم قبول است)`,
      `<code>${p}acc phone &lt;@bot|لینک ربات&gt; [all|1,2]</code> — ارسال شمارهٔ تلفن اکانت به ربات (وقتی ربات دکمهٔ «ارسال شماره تلفن» می‌خواهد)`,
      `<code>${p}acc &lt;1|2|all&gt; ping</code> / <code>${p}acc &lt;1|2|all&gt; stats</code> — تست اتصال / آمار اکانت‌ها`,
      '',
      '<b>مثال‌ها:</b>',
      `<code>${p}cleanbots dry</code>`,
      `<code>${p}cleanbots del 50</code>`,
      `<code>${p}cleanbots_unread 3 block</code>`,
      `<code>${p}leavechannels run</code>`,
      `<code>${p}muteall channels</code>`,
      `<code>${p}acc join @channel</code> · <code>${p}acc 2 join @channel</code>`,
      `<code>${p}acc join https://t.me/+AbC123</code> · <code>${p}acc leave @channel</code>`,
      `<code>${p}acc join @ch1 @ch2 https://t.me/+AbC123</code> — چندلینک؛ همه خودکار بی‌صدا می‌شوند`,
      `<code>${p}acc 2 join @ch1, https://t.me/ch2</code> · <code>${p}acc join @ch1 @ch2 nomute</code>`,
      `<code>${p}acc start @SomeBot ref123</code> · <code>${p}acc start https://t.me/SomeBot?start=ref123</code>`,
      `<code>${p}acc phone @SomeBot</code> · <code>${p}acc 2 phone @SomeBot</code>`,
      `<code>${p}acc all ping</code> · <code>${p}acc 2 stats</code>`,
      '',
      '🛡 <b>محافظت خودکار:</b> چت‌های شخصی انسان‌ها، ربات‌های تیک‌آبی، چت‌های سنجاق‌شده و کانال/گروه‌های مالک یا ادمین هرگز دست نمی‌خورند.',
      '🔒 همهٔ دستورها فقط روی پیام‌های ارسالیِ خودت (از Saved Messages) اجرا می‌شوند.',
    ].join('\n');

    await ctx.reply(text);
  },
};
