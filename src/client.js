'use strict';

const { TelegramClient } = require('telegram');
const { StringSession } = require('telegram/sessions');

/**
 * Build the GramJS client from validated config.
 * floodSleepThreshold is set to 0 so every FLOOD_WAIT surfaces to our own
 * withFloodWait wrapper, which enforces the safe wait cap & retry limit.
 */
function createClient(config, sessionString = config.stringSession) {
  const session = new StringSession(sessionString);

  return new TelegramClient(session, config.apiId, config.apiHash, {
    connectionRetries: 5,
    retryDelay: 2000,
    autoReconnect: true,
    floodSleepThreshold: 0,
    deviceModel: 'reza-selfbot',
    systemVersion: 'Node.js',
    appVersion: '1.0.0',
  });
}

module.exports = { createClient };
