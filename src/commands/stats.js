'use strict';

const { fetchAllDialogs } = require('../lib/dialogs');
const { editStatus } = require('../lib/ui');
const {
  getDialogKind,
  isPinnedDialog,
  isVerifiedEntity,
  canCleanBot,
  canLeaveChannel,
  canMuteBot,
  canMuteChannel,
} = require('../lib/filters');

module.exports = {
  name: 'stats',
  description: 'آمار زندهٔ گفتگوها',
  longRunning: false,

  async run(ctx) {
    const status = await ctx.reply('⏳ در حال خواندن گفتگوها...');
    const dialogs = await fetchAllDialogs(ctx.client);

    let botsCleanable = 0;
    let botsVerified = 0;
    let botsTotal = 0;
    let pinned = 0;
    let channels = 0;
    let leaveableChannels = 0;
    let groups = 0;
    let personal = 0;

    for (const dialog of dialogs) {
      const kind = getDialogKind(dialog);
      if (isPinnedDialog(dialog)) pinned += 1;

      if (kind === 'bot') {
        botsTotal += 1;
        if (isVerifiedEntity(dialog.entity)) botsVerified += 1;
        if (canCleanBot(dialog) && canMuteBot(dialog)) botsCleanable += 1;
      } else if (kind === 'channel') {
        channels += 1;
        if (canLeaveChannel(dialog) && canMuteChannel(dialog)) leaveableChannels += 1;
      } else if (kind === 'group') {
        groups += 1;
      } else if (kind === 'personal') {
        personal += 1;
      }
    }

    const text = [
      '📊 <b>آمار زندهٔ گفتگوها</b>',
      '',
      `• کل گفتگوها: <code>${dialogs.length}</code>`,
      `• ربات‌های بدون تیک‌آبی (غیرسنجاق): <code>${botsCleanable}</code>`,
      `• ربات‌های تیک‌آبی: <code>${botsVerified}</code> (از کل ${botsTotal} ربات)`,
      `• چت‌های سنجاق‌شده: <code>${pinned}</code>`,
      `• کانال‌ها: <code>${channels}</code> (قابل ترک: <code>${leaveableChannels}</code>)`,
      `• گروه‌ها: <code>${groups}</code>`,
      `• چت‌های شخصی: <code>${personal}</code>`,
    ].join('\n');

    const edited = await editStatus(status, text);
    if (!edited) await ctx.reply(text);
  },
};
