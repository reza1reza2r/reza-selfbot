'use strict';

const { Api } = require('telegram');
const { formatDuration, formatBytes } = require('../lib/format');

module.exports = {
  name: 'ping',
  description: 'تست اتصال + آپ‌تایم + RAM',
  longRunning: false,

  async run(ctx) {
    const startedAt = Date.now();
    await ctx.client.invoke(new Api.updates.GetState());
    const latency = Date.now() - startedAt;
    const ram = formatBytes(process.memoryUsage().rss);
    const uptime = formatDuration(process.uptime());

    await ctx.reply(
      '🏓 <b>پونگ!</b>\n' +
        `⏱ پاسخ تلگرام: <code>${latency} ms</code>\n` +
        `⏳ آپ‌تایم: <code>${uptime}</code>\n` +
        `🧠 حافظه (RAM): <code>${ram}</code>`,
    );
  },
};
