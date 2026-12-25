'use strict';

/**
 * Pure safety classifier for reza-selfbot.
 *
 * Every destructive or state-changing operation (delete, block, leave, mute)
 * MUST pass through these helpers. Anything unknown or ambiguous is treated
 * as protected (fail-closed).
 *
 * Hard safety rules:
 *  - Human 1-on-1 DMs are never touched (only users with bot === true qualify).
 *  - Verified entities are never touched.
 *  - Pinned dialogs are never touched.
 *  - Entities owned by us or where we are admin are never touched.
 *  - Groups are never left or muted by channel operations.
 */

const BLOCK_REASON = Object.freeze({
  UNKNOWN_ENTITY: 'unknown_entity',
  NOT_A_BOT: 'not_a_bot',
  HUMAN_DM: 'human_dm',
  VERIFIED: 'verified',
  PINNED: 'pinned',
  OWNER_OR_ADMIN: 'owner_or_admin',
  SUPPORT: 'support',
  NOT_A_CHANNEL: 'not_a_channel',
  FORBIDDEN: 'forbidden',
  GROUP: 'group',
  ALREADY_LEFT: 'already_left',
});

function getEntity(dialog) {
  return dialog && typeof dialog === 'object' && dialog.entity ? dialog.entity : null;
}

function getClassName(entity) {
  if (!entity || typeof entity !== 'object') return '';
  if (typeof entity.className === 'string' && entity.className.length > 0) return entity.className;
  const ctor = entity.constructor;
  if (ctor && typeof ctor.className === 'string') return ctor.className;
  return '';
}

/**
 * Coarse dialog kind:
 *  'bot'      -> User with bot === true
 *  'personal' -> human User (1-on-1 DM)
 *  'channel'  -> broadcast Channel (non-megagroup)
 *  'group'    -> supergroup / gigagroup / basic Chat
 *  'unknown'  -> anything we cannot classify
 */
function getDialogKind(dialog) {
  const entity = getEntity(dialog);
  if (!entity) return 'unknown';
  const className = getClassName(entity);
  if (className === 'User') return entity.bot === true ? 'bot' : 'personal';
  if (className === 'Channel' || className === 'ChannelForbidden') {
    return entity.megagroup === true || entity.gigagroup === true ? 'group' : 'channel';
  }
  if (className === 'Chat' || className === 'ChatForbidden') return 'group';
  return 'unknown';
}

function isPinnedDialog(dialog) {
  return Boolean(dialog) && dialog.pinned === true;
}

function isVerifiedEntity(entity) {
  return Boolean(entity) && entity.verified === true;
}

/** True when we own the entity or hold admin rights in it. */
function isOwnerOrAdmin(entity) {
  if (!entity || typeof entity !== 'object') return false;
  if (entity.creator === true) return true;
  if (entity.adminRights) return true;
  return false;
}

/**
 * Reason a dialog is protected from bot cleanup / bot mute,
 * or null when it is an eligible unverified, non-pinned bot.
 */
function getBotCleanupBlockReason(dialog) {
  const entity = getEntity(dialog);
  if (!entity) return BLOCK_REASON.UNKNOWN_ENTITY;

  const className = getClassName(entity);
  if (className !== 'User') return BLOCK_REASON.NOT_A_BOT;
  if (entity.bot !== true) return BLOCK_REASON.HUMAN_DM; // human 1-on-1 DM
  if (entity.verified === true) return BLOCK_REASON.VERIFIED;
  if (isPinnedDialog(dialog)) return BLOCK_REASON.PINNED;
  if (isOwnerOrAdmin(entity)) return BLOCK_REASON.OWNER_OR_ADMIN;
  if (entity.support === true) return BLOCK_REASON.SUPPORT;
  return null;
}

function canCleanBot(dialog) {
  return getBotCleanupBlockReason(dialog) === null;
}

function canMuteBot(dialog) {
  return getBotCleanupBlockReason(dialog) === null;
}

/**
 * Reason a dialog is protected from channel leave / channel mute,
 * or null when it is an eligible broadcast channel
 * (non-pinned, not owner/admin, not verified, not a group).
 */
function getChannelTargetBlockReason(dialog) {
  const entity = getEntity(dialog);
  if (!entity) return BLOCK_REASON.UNKNOWN_ENTITY;

  const className = getClassName(entity);
  if (className === 'ChannelForbidden') return BLOCK_REASON.FORBIDDEN;
  if (className !== 'Channel') return BLOCK_REASON.NOT_A_CHANNEL;
  if (entity.megagroup === true || entity.gigagroup === true) return BLOCK_REASON.GROUP;
  if (isPinnedDialog(dialog)) return BLOCK_REASON.PINNED;
  if (isOwnerOrAdmin(entity)) return BLOCK_REASON.OWNER_OR_ADMIN;
  if (entity.verified === true) return BLOCK_REASON.VERIFIED;
  if (entity.left === true) return BLOCK_REASON.ALREADY_LEFT;
  return null;
}

function canLeaveChannel(dialog) {
  return getChannelTargetBlockReason(dialog) === null;
}

function canMuteChannel(dialog) {
  return getChannelTargetBlockReason(dialog) === null;
}

function getUnreadCount(dialog) {
  const n = Number(dialog && dialog.unreadCount);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** minUnread must be a finite number >= 1; invalid input never matches. */
function hasAtLeastUnread(dialog, minUnread) {
  const min = Number(minUnread);
  if (!Number.isFinite(min) || min < 1) return false;
  return getUnreadCount(dialog) >= min;
}

function idsEqual(a, b) {
  if (a === undefined || a === null || b === undefined || b === null) return false;
  return String(a) === String(b);
}

/**
 * Owner-only guard for commands.
 *  - message.out must be exactly true (Telegram only sets it on our own messages)
 *  - channel/broadcast posts (post === true) are rejected on purpose
 *  - when a senderId is present it must equal our own id
 */
function isOwnerMessage(message, ownerId) {
  if (!message || ownerId === undefined || ownerId === null) return false;
  if (message.out !== true) return false;
  if (message.post === true) return false;
  const senderId = message.senderId;
  if (senderId === undefined || senderId === null) return true;
  return idsEqual(senderId, ownerId);
}

module.exports = {
  BLOCK_REASON,
  getEntity,
  getClassName,
  getDialogKind,
  isPinnedDialog,
  isVerifiedEntity,
  isOwnerOrAdmin,
  getBotCleanupBlockReason,
  canCleanBot,
  canMuteBot,
  getChannelTargetBlockReason,
  canLeaveChannel,
  canMuteChannel,
  getUnreadCount,
  hasAtLeastUnread,
  idsEqual,
  isOwnerMessage,
};
