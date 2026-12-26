'use strict';

/** Command token parser helpers (pure functions, unit-tested). */

const CLEAN_MODES = Object.freeze(['dry', 'del', 'block']);
const LEAVE_MODES = Object.freeze(['dry', 'run']);
const MUTE_TARGETS = Object.freeze(['bots', 'channels', 'dry']);
const ACC_SUBCOMMANDS = Object.freeze(['list', 'join', 'leave', 'start', 'phone', 'ping', 'stats']);

const TELEGRAM_HOSTS = 't\\.me|telegram\\.me|telegram\\.dog';
const TG_USERNAME_RE = /^[a-zA-Z][a-zA-Z0-9_]{2,31}$/;
const TG_INVITE_HASH_RE = /^[A-Za-z0-9_-]{4,}$/;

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

// ---------------------------------------------------------------------------
// Multi-account (.acc) argument parsing (pure functions)
// ---------------------------------------------------------------------------

/**
 * `.acc <all|1|2|1,3|1-3> ...` — pick which accounts run the action.
 * Returns { ok, all, indexes } or { ok: false, error }.
 */
function parseTargetSpec(token) {
  const raw = String(token === undefined || token === null ? '' : token)
    .trim()
    .toLowerCase();
  if (!raw) {
    return { ok: false, error: 'هدف اکانت‌ها را مشخص کن: all یا شماره‌ها مثل 1 یا 1,3' };
  }
  if (raw === 'all') return { ok: true, all: true, indexes: [] };

  const indexes = [];
  for (const part of raw.split(',')) {
    const piece = part.trim();
    if (!piece) return { ok: false, error: `شمارهٔ اکانت نامعتبر: ${token}` };
    const range = /^(\d+)-(\d+)$/.exec(piece);
    if (range) {
      const from = Number.parseInt(range[1], 10);
      const to = Number.parseInt(range[2], 10);
      if (from < 1 || to < from || to - from > 50) {
        return { ok: false, error: `بازهٔ اکانت نامعتبر: ${piece}` };
      }
      for (let i = from; i <= to; i += 1) indexes.push(i);
    } else if (/^\d+$/.test(piece)) {
      const n = Number.parseInt(piece, 10);
      if (!Number.isSafeInteger(n) || n < 1 || n > 999) {
        return { ok: false, error: `شمارهٔ اکانت باید بین 1 تا 999 باشد: ${piece}` };
      }
      indexes.push(n);
    } else {
      return { ok: false, error: `شمارهٔ اکانت نامعتبر: ${piece}` };
    }
  }

  const unique = Array.from(new Set(indexes)).sort((a, b) => a - b);
  if (unique.length === 0) return { ok: false, error: 'شمارهٔ اکانت نامعتبر است.' };
  return { ok: true, all: false, indexes: unique };
}

function looksLikeTargetSpec(token) {
  const t = String(token === undefined || token === null ? '' : token)
    .trim()
    .toLowerCase();
  if (!t) return false;
  return t === 'all' || /^\d+([,-]\d+)*$/.test(t);
}

/** Strip the parser status flag so command results stay compact: { all, indexes }. */
function cleanTargets(spec) {
  return {
    all: Boolean(spec && spec.all),
    indexes: spec && Array.isArray(spec.indexes) ? spec.indexes.slice() : [],
  };
}

const ALL_TARGETS = () => ({ all: true, indexes: [] });

/**
 * Parses a channel/group reference for `.acc join` / `.acc leave`:
 *   @username · username · https://t.me/username · t.me/username/123
 *   https://t.me/+INVITE_HASH · t.me/joinchat/INVITE_HASH · +INVITE_HASH
 *   tg://resolve?domain=username
 * Returns { ok: true, kind: 'username'|'invite', value } or { ok: false, error }.
 */
function parseChannelTarget(raw) {
  const input = String(raw === undefined || raw === null ? '' : raw).trim();
  if (!input) return { ok: false, error: 'لینک یا آیدی کانال/گروه را بنویس.' };

  if (/^tg:\/\//i.test(input)) {
    const m = /^tg:\/\/resolve\?(.+)$/i.exec(input);
    if (m) {
      const params = new URLSearchParams(m[1]);
      const domain = String(params.get('domain') || '').trim();
      if (TG_USERNAME_RE.test(domain)) return { ok: true, kind: 'username', value: domain };
    }
    return { ok: false, error: 'لینک تلگرام معتبر نیست.' };
  }

  const linkRe = new RegExp(
    `^(?:https?:\\/\\/)?(?:www\\.)?(?:${TELEGRAM_HOSTS})\\/([^?#]*)(?:\\?([^#]*))?`,
    'i',
  );
  const link = linkRe.exec(input);
  if (link) {
    let path = String(link[1] || '').replace(/\/+$/, '');
    if (path.startsWith('+')) {
      const hash = path.slice(1);
      if (TG_INVITE_HASH_RE.test(hash)) return { ok: true, kind: 'invite', value: hash };
      return { ok: false, error: 'هش لینک دعوت نامعتبر است.' };
    }
    if (/^joinchat(\/|$)/i.test(path)) {
      const hash = path.slice('joinchat'.length).replace(/^\//, '');
      if (TG_INVITE_HASH_RE.test(hash)) return { ok: true, kind: 'invite', value: hash };
      return { ok: false, error: 'هش لینک دعوت نامعتبر است.' };
    }
    if (/^s\//i.test(path)) path = path.slice(2);
    const username = path.split('/')[0];
    if (TG_USERNAME_RE.test(username)) return { ok: true, kind: 'username', value: username };
    return { ok: false, error: 'لینک کانال/گروه معتبر نیست.' };
  }

  const at = /^@([A-Za-z][A-Za-z0-9_]{2,31})$/.exec(input);
  if (at) return { ok: true, kind: 'username', value: at[1] };

  const plus = /^\+([A-Za-z0-9_-]{4,})$/.exec(input);
  if (plus) return { ok: true, kind: 'invite', value: plus[1] };

  if (TG_USERNAME_RE.test(input)) return { ok: true, kind: 'username', value: input };

  return {
    ok: false,
    error: 'آیدی/لینک معتبر نیست. مثال: @channel یا https://t.me/+AbC123 یا t.me/joinchat/XyZ',
  };
}

/**
 * Parses a bot reference for `.acc start`:
 *   @SomeBot · SomeBot · https://t.me/SomeBot · t.me/SomeBot?start=ref123
 *   http://t.me/SomeBot?start=xyz · tg://resolve?domain=SomeBot&start=ref9
 * Extracts both the bot username and the ?start= referral param automatically.
 * Returns { ok: true, kind: 'username', value, startParam } or { ok: false, error }.
 */
function parseBotTarget(raw) {
  const input = String(raw === undefined || raw === null ? '' : raw).trim();
  if (!input) {
    return { ok: false, error: 'آیدی یا لینک ربات را بنویس؛ مثال: @SomeBot یا https://t.me/SomeBot?start=ref123' };
  }

  if (/^tg:\/\//i.test(input)) {
    const m = /^tg:\/\/resolve\?(.+)$/i.exec(input);
    if (m) {
      const params = new URLSearchParams(m[1]);
      const domain = String(params.get('domain') || '').trim();
      const startParam = String(params.get('start') || '').trim();
      if (TG_USERNAME_RE.test(domain)) {
        return { ok: true, kind: 'username', value: domain, startParam };
      }
    }
    return { ok: false, error: 'لینک ربات معتبر نیست.' };
  }

  const linkRe = new RegExp(
    `^(?:https?:\\/\\/)?(?:www\\.)?(?:${TELEGRAM_HOSTS})\\/([^?#]*)(?:\\?([^#]*))?`,
    'i',
  );
  const link = linkRe.exec(input);
  if (link) {
    let path = String(link[1] || '').replace(/\/+$/, '');
    if (path.startsWith('+') || /^joinchat(\/|$)/i.test(path)) {
      return { ok: false, error: 'برای start لینک ربات (مثل t.me/SomeBot) را بده، نه لینک دعوت کانال.' };
    }
    if (/^s\//i.test(path)) path = path.slice(2);
    const username = path.split('/')[0];
    if (!TG_USERNAME_RE.test(username)) return { ok: false, error: 'لینک ربات معتبر نیست.' };
    const params = new URLSearchParams(link[2] || '');
    const startParam = String(params.get('start') || '').trim();
    return { ok: true, kind: 'username', value: username, startParam };
  }

  const at = /^@([A-Za-z][A-Za-z0-9_]{2,31})$/.exec(input);
  if (at) return { ok: true, kind: 'username', value: at[1], startParam: '' };
  if (TG_USERNAME_RE.test(input)) return { ok: true, kind: 'username', value: input, startParam: '' };

  return {
    ok: false,
    error: 'آیدی/لینک ربات معتبر نیست. مثال: @SomeBot یا https://t.me/SomeBot?start=ref123',
  };
}

/**
 * `.acc` subcommand parser (pure). Examples:
 *   .acc list
 *   .acc join @channel
 *   .acc join @ch1 @ch2 https://t.me/+AbC123
 *   .acc join @ch1, https://t.me/ch2 1,3 nomute
 *   .acc all join @channel
 *   .acc 2 join @channel
 *   .acc join @channel 1,3
 *   .acc leave @channel
 *   .acc start @SomeBot ref123
 *   .acc 2 start @SomeBot ref123
 *   .acc start https://t.me/SomeBot?start=ref123
 *   .acc phone @SomeBot     .acc phone https://t.me/SomeBot 1,2
 *   .acc all ping        .acc 2 stats        .acc ping 2
 */
function parseAccArgs(args = []) {
  let tokens = (Array.isArray(args) ? args : [])
    .map((t) => String(t).trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return { ok: false, error: 'زیردستور را بنویس: list | join | leave | start | phone | ping | stats' };
  }

  // Optional `nomute` keyword anywhere in args (case-insensitive): skips the
  // automatic mute that `.acc join` performs after joining.
  let mute = true;
  if (tokens.some((t) => t.toLowerCase() === 'nomute')) {
    mute = false;
    tokens = tokens.filter((t) => t.toLowerCase() !== 'nomute');
    if (tokens.length === 0) {
      return { ok: false, error: 'زیردستور را بنویس: list | join | leave | start | phone | ping | stats' };
    }
  }

  let targets = null;
  if (looksLikeTargetSpec(tokens[0])) {
    const parsedTargets = parseTargetSpec(tokens[0]);
    if (!parsedTargets.ok) return parsedTargets;
    targets = cleanTargets(parsedTargets);
    tokens.shift();
  }

  const sub = (tokens.shift() || '').toLowerCase();
  if (!ACC_SUBCOMMANDS.includes(sub)) {
    return { ok: false, error: `زیردستور ناشناخته: ${sub || '(خالی)'}` };
  }

  if (sub === 'list') {
    if (tokens.length > 0) {
      return { ok: false, error: 'آرگومان اضافه برای list: فقط .acc list را بفرست.' };
    }
    return { ok: true, sub: 'list', targets: null };
  }

  if (sub === 'join') {
    // Flatten whitespace/newlines inside tokens (the dispatcher already splits
    // by \s+, but direct callers may pass "@ch1\n@ch2" as one token).
    let rest = tokens.flatMap((t) => String(t).split(/\s+/)).filter(Boolean);

    // Trailing account selector (1,2 / all) — checked before splitting commas so
    // "1,3" is never mistaken for channel targets.
    let finalTargets = targets || ALL_TARGETS();
    if (rest.length > 0 && looksLikeTargetSpec(rest[rest.length - 1])) {
      if (targets) {
        return { ok: false, error: 'هدف اکانت‌ها را دو بار مشخص کردی.' };
      }
      const trailing = parseTargetSpec(rest[rest.length - 1]);
      if (!trailing.ok) return { ok: false, error: trailing.error };
      finalTargets = cleanTargets(trailing);
      rest = rest.slice(0, -1);
    }

    // Multiple channel targets separated by spaces, commas or newlines.
    const pieces = [];
    for (const token of rest) {
      for (const part of String(token).split(',')) {
        const piece = part.trim();
        if (!piece) continue;
        if (piece.toLowerCase() === 'nomute') {
          mute = false;
          continue;
        }
        pieces.push(piece);
      }
    }

    if (pieces.length === 0) {
      return { ok: false, error: 'لینک یا آیدی کانال/گروه را بنویس؛ مثال: @channel یا https://t.me/+AbC123' };
    }

    const channels = [];
    const seen = new Set();
    for (const piece of pieces) {
      const parsedTarget = parseChannelTarget(piece);
      if (!parsedTarget.ok) return parsedTarget;
      const key = `${parsedTarget.kind}:${
        parsedTarget.kind === 'username' ? parsedTarget.value.toLowerCase() : parsedTarget.value
      }`;
      if (seen.has(key)) continue;
      seen.add(key);
      channels.push({ kind: parsedTarget.kind, value: parsedTarget.value });
    }

    if (channels.length === 0) {
      return { ok: false, error: 'لینک یا آیدی کانال/گروه را بنویس؛ مثال: @channel یا https://t.me/+AbC123' };
    }

    return {
      ok: true,
      sub: 'join',
      targets: finalTargets,
      channels,
      mute,
    };
  }

  if (sub === 'leave') {
    if (tokens.length === 0) {
      return { ok: false, error: 'لینک یا آیدی کانال/گروه را بنویس؛ مثال: @channel یا https://t.me/+AbC123' };
    }
    const parsedTarget = parseChannelTarget(tokens.shift());
    if (!parsedTarget.ok) return parsedTarget;

    let finalTargets = targets || ALL_TARGETS();
    if (tokens.length > 0) {
      if (targets) return { ok: false, error: 'هدف اکانت‌ها را دو بار مشخص کردی.' };
      const trailing = parseTargetSpec(tokens.shift());
      if (!trailing.ok) return { ok: false, error: trailing.error };
      finalTargets = cleanTargets(trailing);
    }
    if (tokens.length > 0) return { ok: false, error: `آرگومان اضافه: ${tokens.join(' ')}` };

    return {
      ok: true,
      sub: 'leave',
      targets: finalTargets,
      target: { kind: parsedTarget.kind, value: parsedTarget.value },
    };
  }

  if (sub === 'start') {
    if (tokens.length === 0) {
      return { ok: false, error: 'آیدی یا لینک ربات را بنویس؛ مثال: .acc start @SomeBot ref123' };
    }
    const parsedBot = parseBotTarget(tokens.shift());
    if (!parsedBot.ok) return parsedBot;

    let startParam = parsedBot.startParam || '';
    if (tokens.length > 0) {
      const extra = tokens.shift();
      if (startParam) {
        return { ok: false, error: 'پارامتر start هم در لینک بود هم جدا نوشتی؛ فقط یکی را بده.' };
      }
      startParam = extra;
    }
    if (tokens.length > 0) return { ok: false, error: 'پارامتر start فقط یک کلمه است.' };

    return {
      ok: true,
      sub: 'start',
      targets: targets || ALL_TARGETS(),
      bot: { kind: parsedBot.kind, value: parsedBot.value },
      startParam,
    };
  }

  if (sub === 'phone') {
    if (tokens.length === 0) {
      return { ok: false, error: 'آیدی یا لینک ربات را بنویس؛ مثال: .acc phone @SomeBot' };
    }
    const parsedBot = parseBotTarget(tokens.shift());
    if (!parsedBot.ok) return parsedBot;

    let finalTargets = targets || ALL_TARGETS();
    if (tokens.length > 0) {
      if (targets) return { ok: false, error: 'هدف اکانت‌ها را دو بار مشخص کردی.' };
      const trailing = parseTargetSpec(tokens.shift());
      if (!trailing.ok) return { ok: false, error: trailing.error };
      finalTargets = cleanTargets(trailing);
    }
    if (tokens.length > 0) return { ok: false, error: `آرگومان اضافه: ${tokens.join(' ')}` };

    return {
      ok: true,
      sub: 'phone',
      targets: finalTargets,
      bot: { kind: parsedBot.kind, value: parsedBot.value },
    };
  }

  // ping | stats
  let finalTargets = targets || ALL_TARGETS();
  if (tokens.length > 0) {
    if (targets) return { ok: false, error: 'هدف اکانت‌ها را دو بار مشخص کردی.' };
    const trailing = parseTargetSpec(tokens.shift());
    if (!trailing.ok) return { ok: false, error: trailing.error };
    finalTargets = cleanTargets(trailing);
  }
  if (tokens.length > 0) return { ok: false, error: `آرگومان اضافه: ${tokens.join(' ')}` };

  return { ok: true, sub, targets: finalTargets };
}

module.exports = {
  CLEAN_MODES,
  LEAVE_MODES,
  MUTE_TARGETS,
  ACC_SUBCOMMANDS,
  parseCommand,
  parseCleanArgs,
  parseUnreadCleanArgs,
  parseLeaveArgs,
  parseMuteArgs,
  parseTargetSpec,
  looksLikeTargetSpec,
  parseChannelTarget,
  parseBotTarget,
  parseAccArgs,
};
