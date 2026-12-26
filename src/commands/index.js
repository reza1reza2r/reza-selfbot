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
const autoreplyModule = require('./autoreply');
const cleandeletedCommand = require('./cleandeleted');
const watchModule = require('./watch');
const stopCommand = require('./stop');
const accCommand = require('./acc');

const allCommands = [
  helpCommand,
  pingCommand,
  statsCommand,
  stopCommand,
  ...cleanbotsModule.commands,
  cleandeletedCommand,
  leavechannelsCommand,
  muteallCommand,
  saveCommand,
  autoreplyModule.command,
  ...watchModule.commands,
  accCommand,
];

function registerCommands(client, config, { ownerId, pool } = {}) {
  const registry = new Map(allCommands.map((command) => [command.name, command]));
  const recentMessageIds = new Set();
  let busy = false;

  async function handler(event) {
    try {
      const message = event && event.message;
      if (!message || typeof message.message !== 'string' || message.message.length === 0) return;

      const meId = ownerId !== undefined ? ownerId : (await client.getMe()).id;
      const fromSavedPoll = Boolean(event && event.fromSavedPoll);
      if (!fromSavedPoll && !isOwnerMessage(message, meId)) return;

      // Guard against duplicate event delivery for the same message.
      const dedupeKey = `msg:${message.id}`;
      if (recentMessageIds.has(dedupeKey)) return;
      recentMessageIds.add(dedupeKey);
      if (recentMessageIds.size > 500) {
        recentMessageIds.delete(recentMessageIds.values().next().value);
      }

      const parsed = parseCommand(message.message, config.cmdPrefix);
      if (!parsed) return;

      const chatId = fromSavedPoll
        ? 'me'
        : event.chatId !== undefined
          ? event.chatId
          : message.chatId;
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
          ownerId,
          pool,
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

  // 1) Real-time update handler
  client.addEventHandler(handler, new NewMessage({}));

  // 1b) Optional human-DM auto-reply listener (starts OFF until `.autoreply on`)
  autoreplyModule.registerAutoReplyListener(client, ownerId);

  // 1c) Real-time online-status watcher (`.watch @user [@target]`)
  watchModule.registerWatchListener(client);

  // 2) Bulletproof Saved Messages poller (GramJS sometimes misses self-sent updates in Saved Messages)
  let lastSavedId = 0;
  let pollInFlight = false;
  (async () => {
    try {
      const initial = await client.getMessages('me', { limit: 1 });
      if (initial && initial[0] && initial[0].id) {
        lastSavedId = initial[0].id;
      }
      logger.info(`پایش Saved Messages فعال شد (شروع از پیام #${lastSavedId}).`);
      await client.sendMessage('me', {
        message: `✅ <b>reza-selfbot</b> وصل و آماده است!\nبرای تست بفرست: <code>${escapeHtml(config.cmdPrefix)}stats</code>`,
        parseMode: 'html',
        linkPreview: false,
      });
    } catch (err) {
      logger.error('خطا در مقداردهی اولیه Saved Messages:', err && err.message ? err.message : err);
    }
  })();

  const pollTimer = setInterval(async () => {
    if (pollInFlight) return;
    pollInFlight = true;
    try {
      const msgs = await client.getMessages('me', { limit: 5 });
      if (!Array.isArray(msgs) || msgs.length === 0) return;
      const fresh = msgs
        .filter((m) => m && typeof m.id === 'number' && m.id > lastSavedId)
        .sort((a, b) => a.id - b.id);
      for (const m of fresh) {
        lastSavedId = Math.max(lastSavedId, m.id);
        await handler({ message: m, chatId: 'me', fromSavedPoll: true });
      }
    } catch (err) {
      logger.error('خطا در پایش Saved Messages:', err && err.message ? err.message : err);
    } finally {
      pollInFlight = false;
    }
  }, 3000);
  if (typeof pollTimer.unref === 'function') pollTimer.unref();

  return { handler, commands: registry, pollTimer };
}

module.exports = { registerCommands };
