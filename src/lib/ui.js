'use strict';

const logger = require('../logger');

/** Edit a status message safely (never throws). */
async function editStatus(message, text) {
  if (!message || typeof message.edit !== 'function') return false;
  try {
    await message.edit({ text, parseMode: 'html', linkPreview: false });
    return true;
  } catch (err) {
    logger.warn('ویرایش پیام وضعیت ناموفق بود:', (err && err.message) || err);
    return false;
  }
}

module.exports = { editStatus };
