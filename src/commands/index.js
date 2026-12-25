'use strict';

const { NewMessage } = require('telegram/events');
const { isOwnerMessage } = require('../lib/filters');
const { parseCommand } = require('../lib/args');
const { escapeHtml, shortError } = require('../lib/format');
const logger = require('../logger');

const helpCommand = require('./help');
const pingCommand = require('./ping');
const statsCommand = require('./stats');
const cleanbotsModule = require('./cleanbots');
const leavechannelsCommand = require('./leavechannels');
const muteallCommand = require('./muteall');
const saveCommand = require('./save');

const allCommands = [
  helpCommand,
  pingCommand,
  statsCommand,
  ...cleanbotsModule.commands,
  leavechannelsCommand,
  muteallCommand,
  saveCommand,
];

function registerCommands(client, config, { ownerId } = {}) {
  const registry = new Map(allCommands.map((command) => [command.name, command]));
  const recentMessageIds = new Set();
  let busy = false;

  async function handler(event) {
    try {
      const message = event && event.message;
      if (!message || typeof message.message !== 'string' || message.message.length === 0) return;

      const me = await client.getMe();
      if (!isOwnerMessage(message, ownerId !== undefined ? ownerId : me && me.id)) return;

      // Guard against duplicate event delivery for the same message.
      const dedupeKey = `${message.chatId || event.chatId || ''}:${message.id}`;
      if (recentMessageIds.has(dedupeKey)) return;
      recentMessageIds.add(dedupeKey);
      if (recentMessageIds.size > 500) {
        recentMessageIds.delete(recentMessageIds.values().next().value);
      }

      const parsed = parseCommand(message.message, config.cmdPrefix);
      if (!parsed) return;

      const chatId = event.chatId !== undefined ? event.chatId : message.chatId;
      const reply = (text, extra = {}) =>
        client.sendMessage(chatId, {
          message: text,
          replyTo: message.id,
          parseMode: 'html',
          linkPreview: false,
          ...extra,
        });

      const command = registry.get(parsed.name);
      logger.info(`دستور دریافت شد: ${config.cmdPrefix}${parsed.name}`);
      if (!command) {
        await reply(
          `❓ دستور ناشناخته: <code>${escapeHtml(config.cmdPrefix + parsed.name)}</code>\n` +
            `برای دیدن لیست دستورها بفرست: <code>${escapeHtml(config.cmdPrefix)}help</code>`,
        );
        return;
      }

      if (command.longRunning && busy) {
        await reply('⏳ یک عملیات گروهی دیگر در حال اجراست؛ صبر کن تا تمام شود.');
        return;
      }

      if (command.longRunning) busy = true;
      try {
        await command.run({
          client,
          config,
          event,
          message,
          args: parsed.args,
          raw: parsed.raw,
          reply,
        });
      } finally {
        if (command.longRunning) busy = false;
      }
    } catch (err) {
      logger.error('خطا در پردازش دستور:', err);
      try {
        const chatId = event && (event.chatId !== undefined ? event.chatId : event.message && event.message.chatId);
        if (chatId !== undefined && event && event.message) {
          await client.sendMessage(chatId, {
            message: `❌ خطا: <code>${escapeHtml(shortError(err))}</code>`,
            replyTo: event.message.id,
            parseMode: 'html',
            linkPreview: false,
          });
        }
      } catch {
        // ignore reply failure
      }
    }
  }

  client.addEventHandler(handler, new NewMessage({}));
  return { handler, commands: registry };
}

module.exports = { registerCommands };
