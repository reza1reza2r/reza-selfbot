'use strict';

const { requestCancel } = require('../lib/batch');

const stopCommand = {
  name: 'stop',
  description: 'لغو عملیات گروهی در حال اجرا',
  longRunning: false,

  async run(ctx) {
    requestCancel();
    await ctx.reply('⏹ درخواست توقف ثبت شد — عملیات گروهی در حال اجرا بلافاصله بعد از آیتم فعلی متوقف می‌شود.');
  },
};

module.exports = stopCommand;
