'use strict';

/**
 * Pure unit tests for the safety classifier, owner guard, command argument
 * parser and config helpers. Run with:  node tests/filters.test.js
 */

const assert = require('node:assert/strict');

const filters = require('../src/lib/filters');
const args = require('../src/lib/args');
const configModule = require('../src/config');

let passed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures.push({ name, err });
    console.error(`  ✗ ${name}`);
    console.error(`    ${(err && err.message) || err}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const user = (over = {}) => ({ className: 'User', id: 101, bot: false, verified: false, ...over });
const channel = (over = {}) => ({
  className: 'Channel',
  id: 202,
  megagroup: false,
  gigagroup: false,
  creator: false,
  adminRights: null,
  verified: false,
  left: false,
  ...over,
});
const chat = (over = {}) => ({ className: 'Chat', id: 303, creator: false, adminRights: null, ...over });
const dialog = (entity, over = {}) => ({
  entity,
  pinned: false,
  unreadCount: 0,
  name: 'sample',
  ...over,
});

// ---------------------------------------------------------------------------
// Bot cleanup rules
// ---------------------------------------------------------------------------

section('Bot cleanup / mute classifier');

test('human 1-on-1 DM is NEVER eligible', () => {
  const d = dialog(user());
  assert.equal(filters.getDialogKind(d), 'personal');
  assert.equal(filters.canCleanBot(d), false);
  assert.equal(filters.canMuteBot(d), false);
  assert.equal(filters.getBotCleanupBlockReason(d), filters.BLOCK_REASON.HUMAN_DM);
});

test('human DM that is pinned is still protected', () => {
  const d = dialog(user(), { pinned: true });
  assert.equal(filters.canCleanBot(d), false);
  assert.equal(filters.getBotCleanupBlockReason(d), filters.BLOCK_REASON.HUMAN_DM);
});

test('unverified, non-pinned bot IS eligible', () => {
  const d = dialog(user({ bot: true }));
  assert.equal(filters.getDialogKind(d), 'bot');
  assert.equal(filters.canCleanBot(d), true);
  assert.equal(filters.canMuteBot(d), true);
  assert.equal(filters.getBotCleanupBlockReason(d), null);
});

test('bot without verified field (undefined) counts as unverified', () => {
  const d = dialog({ className: 'User', id: 104, bot: true });
  assert.equal(filters.canCleanBot(d), true);
});

test('verified bot (verified: true) is protected', () => {
  const d = dialog(user({ bot: true, verified: true }));
  assert.equal(filters.canCleanBot(d), false);
  assert.equal(filters.canMuteBot(d), false);
  assert.equal(filters.getBotCleanupBlockReason(d), filters.BLOCK_REASON.VERIFIED);
});

test('pinned bot dialog is protected', () => {
  const d = dialog(user({ bot: true }), { pinned: true });
  assert.equal(filters.canCleanBot(d), false);
  assert.equal(filters.getBotCleanupBlockReason(d), filters.BLOCK_REASON.PINNED);
});

test('bot with creator flag is protected from cleanup', () => {
  const d = dialog(user({ bot: true, creator: true }));
  assert.equal(filters.canCleanBot(d), false);
  assert.equal(filters.getBotCleanupBlockReason(d), filters.BLOCK_REASON.OWNER_OR_ADMIN);
});

test('bot with adminRights is protected from cleanup', () => {
  const d = dialog(user({ bot: true, adminRights: { deleteMessages: true } }));
  assert.equal(filters.canCleanBot(d), false);
  assert.equal(filters.getBotCleanupBlockReason(d), filters.BLOCK_REASON.OWNER_OR_ADMIN);
});

test('Telegram support account is protected', () => {
  const d = dialog(user({ bot: true, support: true }));
  assert.equal(filters.canCleanBot(d), false);
  assert.equal(filters.getBotCleanupBlockReason(d), filters.BLOCK_REASON.SUPPORT);
});

test('groups, channels and chats are never bot-cleanup targets', () => {
  for (const entity of [channel(), channel({ megagroup: true }), chat()]) {
    const d = dialog(entity);
    assert.equal(filters.canCleanBot(d), false);
    assert.equal(filters.getBotCleanupBlockReason(d), filters.BLOCK_REASON.NOT_A_BOT);
  }
});

test('missing/unknown entity fails closed', () => {
  assert.equal(filters.canCleanBot(null), false);
  assert.equal(filters.canCleanBot({}), false);
  assert.equal(filters.canCleanBot({ entity: null, pinned: false }), false);
  assert.equal(filters.canCleanBot({ entity: { className: 'Mystery', id: 1 } }), false);
  assert.equal(filters.getBotCleanupBlockReason(null), filters.BLOCK_REASON.UNKNOWN_ENTITY);
});

// ---------------------------------------------------------------------------
// Channel leave / mute rules
// ---------------------------------------------------------------------------

section('Channel leave / mute classifier');

test('normal broadcast channel IS leaveable and muteable', () => {
  const d = dialog(channel());
  assert.equal(filters.getDialogKind(d), 'channel');
  assert.equal(filters.canLeaveChannel(d), true);
  assert.equal(filters.canMuteChannel(d), true);
  assert.equal(filters.getChannelTargetBlockReason(d), null);
});

test('pinned channel is protected', () => {
  const d = dialog(channel(), { pinned: true });
  assert.equal(filters.canLeaveChannel(d), false);
  assert.equal(filters.canMuteChannel(d), false);
  assert.equal(filters.getChannelTargetBlockReason(d), filters.BLOCK_REASON.PINNED);
});

test('channel we created (creator: true) is protected', () => {
  const d = dialog(channel({ creator: true }));
  assert.equal(filters.canLeaveChannel(d), false);
  assert.equal(filters.getChannelTargetBlockReason(d), filters.BLOCK_REASON.OWNER_OR_ADMIN);
});

test('channel where we are admin (adminRights) is protected', () => {
  const d = dialog(channel({ adminRights: { postMessages: true } }));
  assert.equal(filters.canLeaveChannel(d), false);
  assert.equal(filters.getChannelTargetBlockReason(d), filters.BLOCK_REASON.OWNER_OR_ADMIN);
});

test('verified channel is protected', () => {
  const d = dialog(channel({ verified: true }));
  assert.equal(filters.canLeaveChannel(d), false);
  assert.equal(filters.getChannelTargetBlockReason(d), filters.BLOCK_REASON.VERIFIED);
});

test('supergroup (megagroup channel) is protected from leave by this command', () => {
  const d = dialog(channel({ megagroup: true }));
  assert.equal(filters.getDialogKind(d), 'group');
  assert.equal(filters.canLeaveChannel(d), false);
  assert.equal(filters.canMuteChannel(d), false);
  assert.equal(filters.getChannelTargetBlockReason(d), filters.BLOCK_REASON.GROUP);
});

test('gigagroup channel is protected', () => {
  const d = dialog(channel({ gigagroup: true }));
  assert.equal(filters.canLeaveChannel(d), false);
  assert.equal(filters.getChannelTargetBlockReason(d), filters.BLOCK_REASON.GROUP);
});

test('basic group Chat (with creator) is protected', () => {
  const d = dialog(chat({ creator: true }));
  assert.equal(filters.getDialogKind(d), 'group');
  assert.equal(filters.canLeaveChannel(d), false);
  assert.equal(filters.getChannelTargetBlockReason(d), filters.BLOCK_REASON.NOT_A_CHANNEL);
});

test('ChannelForbidden is protected', () => {
  const d = dialog({ className: 'ChannelForbidden', id: 909 });
  assert.equal(filters.getDialogKind(d), 'channel');
  assert.equal(filters.canLeaveChannel(d), false);
  assert.equal(filters.getChannelTargetBlockReason(d), filters.BLOCK_REASON.FORBIDDEN);
});

test('already-left channel is skipped', () => {
  const d = dialog(channel({ left: true }));
  assert.equal(filters.canLeaveChannel(d), false);
  assert.equal(filters.getChannelTargetBlockReason(d), filters.BLOCK_REASON.ALREADY_LEFT);
});

test('missing/unknown channel dialog fails closed', () => {
  assert.equal(filters.canLeaveChannel(null), false);
  assert.equal(filters.canMuteChannel({}), false);
  assert.equal(filters.getChannelTargetBlockReason(null), filters.BLOCK_REASON.UNKNOWN_ENTITY);
});

// ---------------------------------------------------------------------------
// Unread filter
// ---------------------------------------------------------------------------

section('Unread-count filter');

test('hasAtLeastUnread matches unreadCount >= min', () => {
  assert.equal(filters.hasAtLeastUnread(dialog(user({ bot: true }), { unreadCount: 5 }), 3), true);
  assert.equal(filters.hasAtLeastUnread(dialog(user({ bot: true }), { unreadCount: 3 }), 3), true);
  assert.equal(filters.hasAtLeastUnread(dialog(user({ bot: true }), { unreadCount: 2 }), 3), false);
  assert.equal(filters.hasAtLeastUnread(dialog(user({ bot: true }), { unreadCount: 0 }), 1), false);
  assert.equal(filters.hasAtLeastUnread(dialog(user({ bot: true })), 1), false);
});

test('invalid min values never match', () => {
  const d = dialog(user({ bot: true }), { unreadCount: 10 });
  assert.equal(filters.hasAtLeastUnread(d, 0), false);
  assert.equal(filters.hasAtLeastUnread(d, -2), false);
  assert.equal(filters.hasAtLeastUnread(d, NaN), false);
  assert.equal(filters.hasAtLeastUnread(d, 'abc'), false);
});

test('unread filter combined with safety: verified/pinned/human still excluded', () => {
  const candidates = [
    dialog(user({ bot: true }), { unreadCount: 9 }),
    dialog(user({ bot: true, verified: true }), { unreadCount: 9 }),
    dialog(user({ bot: true }), { unreadCount: 9, pinned: true }),
    dialog(user(), { unreadCount: 9 }),
    dialog(user({ bot: true }), { unreadCount: 1 }),
  ];
  const matched = candidates.filter((d) => filters.canCleanBot(d) && filters.hasAtLeastUnread(d, 3));
  assert.equal(matched.length, 1);
  assert.equal(matched[0], candidates[0]);
});

// ---------------------------------------------------------------------------
// Owner-only guard
// ---------------------------------------------------------------------------

section('Owner-only message guard');

test('outgoing message from own account is accepted', () => {
  assert.equal(filters.isOwnerMessage({ out: true, senderId: 777 }, 777), true);
  assert.equal(filters.isOwnerMessage({ out: true, senderId: '777' }, 777), true);
  assert.equal(filters.isOwnerMessage({ out: true, senderId: 777n }, 777), true);
});

test('outgoing message with missing senderId (private self chat) is accepted', () => {
  assert.equal(filters.isOwnerMessage({ out: true }, 777), true);
});

test('incoming message (out !== true) is rejected even with same sender', () => {
  assert.equal(filters.isOwnerMessage({ out: false, senderId: 777 }, 777), false);
  assert.equal(filters.isOwnerMessage({ senderId: 777 }, 777), false);
});

test('outgoing message with a different sender id is rejected', () => {
  assert.equal(filters.isOwnerMessage({ out: true, senderId: 888 }, 777), false);
});

test('channel/broadcast post is rejected', () => {
  assert.equal(filters.isOwnerMessage({ out: true, senderId: 777, post: true }, 777), false);
});

test('missing ownerId or missing message fails closed', () => {
  assert.equal(filters.isOwnerMessage({ out: true, senderId: 777 }, null), false);
  assert.equal(filters.isOwnerMessage({ out: true, senderId: 777 }, undefined), false);
  assert.equal(filters.isOwnerMessage(null, 777), false);
});

// ---------------------------------------------------------------------------
// Command parser
// ---------------------------------------------------------------------------

section('Command parser');

test('parses a simple command with prefix', () => {
  assert.deepEqual(args.parseCommand('.help', '.'), { name: 'help', args: [], raw: '.help' });
  assert.deepEqual(args.parseCommand('  .Stats  ', '.'), { name: 'stats', args: [], raw: '.Stats' });
});

test('parses command arguments and lowercases the command name', () => {
  assert.deepEqual(args.parseCommand('.cleanbots_unread 3 BLOCK 100', '.'), {
    name: 'cleanbots_unread',
    args: ['3', 'BLOCK', '100'],
    raw: '.cleanbots_unread 3 BLOCK 100',
  });
});

test('supports custom prefix', () => {
  assert.deepEqual(args.parseCommand('!ping', '!'), { name: 'ping', args: [], raw: '!ping' });
  assert.equal(args.parseCommand('.ping', '!'), null);
});

test('non-commands and empty commands return null', () => {
  assert.equal(args.parseCommand('hello world', '.'), null);
  assert.equal(args.parseCommand('', '.'), null);
  assert.equal(args.parseCommand('.', '.'), null);
  assert.equal(args.parseCommand('.   ', '.'), null);
  assert.equal(args.parseCommand(null, '.'), null);
  assert.equal(args.parseCommand('.ping', ''), null);
});

test('parses .cleanbots args (default dry, flexible order, limit)', () => {
  assert.deepEqual(args.parseCleanArgs([]), { ok: true, mode: 'dry', limit: null });
  assert.deepEqual(args.parseCleanArgs(['del']), { ok: true, mode: 'del', limit: null });
  assert.deepEqual(args.parseCleanArgs(['50', 'block']), { ok: true, mode: 'block', limit: 50 });
  assert.deepEqual(args.parseCleanArgs(['DRY', '10']), { ok: true, mode: 'dry', limit: 10 });
});

test('rejects invalid .cleanbots args', () => {
  assert.equal(args.parseCleanArgs(['remove']).ok, false);
  assert.equal(args.parseCleanArgs(['0']).ok, false);
  assert.equal(args.parseCleanArgs(['10', '20']).ok, false);
  assert.equal(args.parseCleanArgs(['del', 'block']).ok, false);
});

test('parses .cleanbots_unread args (min required)', () => {
  assert.deepEqual(args.parseUnreadCleanArgs(['3']), { ok: true, min: 3, mode: 'dry', limit: null });
  assert.deepEqual(args.parseUnreadCleanArgs(['5', 'block', '100']), {
    ok: true,
    min: 5,
    mode: 'block',
    limit: 100,
  });
  assert.equal(args.parseUnreadCleanArgs([]).ok, false);
  assert.equal(args.parseUnreadCleanArgs(['0']).ok, false);
  assert.equal(args.parseUnreadCleanArgs(['abc']).ok, false);
  assert.equal(args.parseUnreadCleanArgs(['3', 'nope']).ok, false);
});

test('parses .leavechannels args (default dry)', () => {
  assert.deepEqual(args.parseLeaveArgs([]), { ok: true, mode: 'dry' });
  assert.deepEqual(args.parseLeaveArgs(['dry']), { ok: true, mode: 'dry' });
  assert.deepEqual(args.parseLeaveArgs(['RUN']), { ok: true, mode: 'run' });
  assert.equal(args.parseLeaveArgs(['all']).ok, false);
  assert.equal(args.parseLeaveArgs(['dry', 'run']).ok, false);
});

test('parses .muteall args (default dry)', () => {
  assert.deepEqual(args.parseMuteArgs([]), { ok: true, target: 'dry' });
  assert.deepEqual(args.parseMuteArgs(['bots']), { ok: true, target: 'bots' });
  assert.deepEqual(args.parseMuteArgs(['CHANNELS']), { ok: true, target: 'channels' });
  assert.deepEqual(args.parseMuteArgs(['dry']), { ok: true, target: 'dry' });
  assert.equal(args.parseMuteArgs(['groups']).ok, false);
  assert.equal(args.parseMuteArgs(['bots', 'channels']).ok, false);
});

// ---------------------------------------------------------------------------
// Config helpers
// ---------------------------------------------------------------------------

section('Config helpers');

test('loadConfig applies defaults and parses env values', () => {
  const cfg = configModule.loadConfig({
    API_ID: '12345',
    API_HASH: '0123456789abcdef0123456789abcdef',
    STRING_SESSION: 'session-string',
    CMD_PREFIX: '!',
    ACTION_DELAY_MS: '500',
    PORT: '8080',
    ENABLE_HEALTH_SERVER: 'false',
  });
  assert.equal(cfg.apiId, 12345);
  assert.equal(cfg.apiHash, '0123456789abcdef0123456789abcdef');
  assert.equal(cfg.stringSession, 'session-string');
  assert.equal(cfg.cmdPrefix, '!');
  assert.equal(cfg.actionDelayMs, 500);
  assert.equal(cfg.port, 8080);
  assert.equal(cfg.enableHealthServer, false);
  assert.equal(cfg.maxFloodWaitSeconds, 300);
  assert.equal(cfg.maxFloodRetries, 3);
});

test('validateConfig accepts a complete config and reports missing pieces', () => {
  const valid = configModule.loadConfig({
    API_ID: '12345',
    API_HASH: '0123456789abcdef0123456789abcdef',
    STRING_SESSION: 'session-string',
  });
  assert.deepEqual(configModule.validateConfig(valid), []);

  const empty = configModule.loadConfig({});
  const problems = configModule.validateConfig(empty);
  assert.ok(problems.length >= 3);
  assert.ok(problems.some((p) => p.includes('API_ID')));
  assert.ok(problems.some((p) => p.includes('API_HASH')));
  assert.ok(problems.some((p) => p.includes('STRING_SESSION')));
});

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

console.log('');
if (failures.length === 0) {
  console.log(`✅ همهٔ ${passed} تست موفق بودند.`);
  process.exit(0);
} else {
  console.error(`❌ ${failures.length} تست ناموفق از ${passed + failures.length} تست:`);
  for (const failure of failures) console.error(`   - ${failure.name}`);
  process.exit(1);
}
