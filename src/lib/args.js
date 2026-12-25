'use strict';

/** Command token parser helpers (pure functions, unit-tested). */

const CLEAN_MODES = Object.freeze(['dry', 'del', 'block']);
const LEAVE_MODES = Object.freeze(['dry', 'run']);
const MUTE_TARGETS = Object.freeze(['bots', 'channels', 'dry']);

function isPositiveIntegerToken(token) {
  return /^\d+$/.test(token) && Number.parseInt(token, 10) >= 1 && Number.isSafeInteger(Number.parseInt(token, 10));
}

/**
 * Parse a message that starts with the command prefix.
 * Returns { name, args, raw } or null when it is not a command.
 */
function parseCommand(text, prefix) {
  if (typeof text !== 'string' || typeof prefix !== 'string' || prefix.length === 0) return null;
  const trimmed = text.trim();
  if (!trimmed.startsWith(prefix)) return null;
  const rest = trimmed.slice(prefix.length).trim();
  if (!rest) return null;
  const parts = rest.split(/\s+/);
  const name = parts.shift().toLowerCase();
  if (!name) return null;
  return { name, args: parts, raw: trimmed };
}

/** `.cleanbots [dry|del|block] [limit]` — order of mode/limit is flexible. */
function parseCleanArgs(args = []) {
  let mode = 'dry';
  let modeSeen = false;
  let limit = null;

  for (const raw of args) {
    const token = String(raw).trim();
    const lower = token.toLowerCase();
    if (CLEAN_MODES.includes(lower)) {
      if (modeSeen) return { ok: false, error: 'حالت تکراری است؛ فقط یک بار dry/del/block را بنویس.' };
      mode = lower;
      modeSeen = true;
    } else if (isPositiveIntegerToken(token)) {
      if (limit !== null) return { ok: false, error: 'فقط یک limit مجاز است.' };
      limit = Number.parseInt(token, 10);
    } else {
      return { ok: false, error: `آرگومان نامعتبر: ${token}` };
    }
  }
  return { ok: true, mode, limit };
}

/** `.cleanbots_unread <min> [dry|del|block] [limit]` */
function parseUnreadCleanArgs(args = []) {
  if (!args || args.length === 0) {
    return { ok: false, error: 'حداقل تعداد پیام نخوانده (min) را مشخص کن.' };
  }
  const first = String(args[0]).trim();
  if (!isPositiveIntegerToken(first)) {
    return { ok: false, error: 'min باید عدد صحیح مثبت (1 یا بیشتر) باشد.' };
  }
  const rest = parseCleanArgs(args.slice(1));
  if (!rest.ok) return rest;
  return { ok: true, min: Number.parseInt(first, 10), mode: rest.mode, limit: rest.limit };
}

/** `.leavechannels [dry|run]` — default is dry. */
function parseLeaveArgs(args = []) {
  if (!args || args.length === 0) return { ok: true, mode: 'dry' };
  if (args.length > 1) return { ok: false, error: 'فقط یک آرگومان مجاز است: dry یا run' };
  const mode = String(args[0]).trim().toLowerCase();
  if (LEAVE_MODES.includes(mode)) return { ok: true, mode };
  return { ok: false, error: 'حالت باید dry یا run باشد.' };
}

/** `.muteall [bots|channels|dry]` — default is dry. */
function parseMuteArgs(args = []) {
  if (!args || args.length === 0) return { ok: true, target: 'dry' };
  if (args.length > 1) return { ok: false, error: 'فقط یک آرگومان مجاز است: bots | channels | dry' };
  const target = String(args[0]).trim().toLowerCase();
  if (MUTE_TARGETS.includes(target)) return { ok: true, target };
  return { ok: false, error: 'هدف باید bots، channels یا dry باشد.' };
}

module.exports = {
  CLEAN_MODES,
  LEAVE_MODES,
  MUTE_TARGETS,
  parseCommand,
  parseCleanArgs,
  parseUnreadCleanArgs,
  parseLeaveArgs,
  parseMuteArgs,
};
