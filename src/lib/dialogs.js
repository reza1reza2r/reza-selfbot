'use strict';

const logger = require('../logger');
const { escapeHtml } = require('./format');

/**
 * Fetch every dialog (main folder + archive), de-duplicated by dialog id.
 */
async function fetchAllDialogs(client) {
  const byId = new Map();
  const folders = [0, 1]; // 0 = main list, 1 = archive

  for (const folder of folders) {
    try {
      const dialogs = await client.getDialogs({ folder, limit: undefined });
      for (const dialog of dialogs || []) {
        if (!dialog || !dialog.entity) continue;
        const key = String(dialog.id !== undefined ? dialog.id : dialog.entity.id);
        if (!byId.has(key)) byId.set(key, dialog);
      }
    } catch (err) {
      if (folder === 0) throw err; // main list failure is fatal
      logger.warn('خواندن گفتگوهای آرشیو ناموفق بود؛ ادامه می‌دهیم:', err.message || err);
    }
  }

  return [...byId.values()];
}

function dialogLabel(dialog) {
  const entity = dialog && dialog.entity;
  const fullName = entity
    ? [entity.firstName, entity.lastName].filter(Boolean).join(' ').trim()
    : '';
  const name = (dialog && dialog.name) || fullName || (entity && entity.title) || 'بدون‌نام';
  const username = entity && entity.username ? `@${entity.username}` : '';
  return { name, username };
}

function describeDialog(dialog, index) {
  const { name, username } = dialogLabel(dialog);
  const unread = Number(dialog && dialog.unreadCount) || 0;
  const parts = [`${index + 1}. ${escapeHtml(name)}`];
  if (username) parts.push(`<code>${escapeHtml(username)}</code>`);
  if (unread > 0) parts.push(`نخوانده: ${unread}`);
  return parts.join(' — ');
}

function sampleList(dialogs, max = 20) {
  return (dialogs || [])
    .slice(0, max)
    .map((dialog, i) => describeDialog(dialog, i))
    .join('\n');
}

module.exports = { fetchAllDialogs, dialogLabel, describeDialog, sampleList };
