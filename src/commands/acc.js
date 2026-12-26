'use strict';

/**
 * `.acc` — multi-account controller command.
 *
 * Account #1 (primary STRING_SESSION) receives the command in its Saved
 * Messages and executes it on the selected accounts (all | 1 | 2 | 1,3 | 1-3):
 *   .acc list
 *   .acc join <@ch1|link> [@ch2|link ...] [nomute] [target]
 *   .acc leave <@channel|link> [target]
 *   .acc start <@bot|full bot link> [startParam]
 *   .acc phone <@bot|full bot link> [target]
 *   .acc <target> ping | stats
 *
 * Every account action is isolated: FloodWait is handled per account (via
 * withFloodWait) and a failure on one account never stops the others. The
 * `.stop` cancel flag is checked between accounts, and accounts are staggered
 * with MULTI_ACTION_DELAY_MS so they don't hit Telegram at the same instant.
 */

const crypto = require('node:crypto');
const { Api } = require('telegram');
const { parseAccArgs } = require('../lib/args');
const { withFloodWait, isFloodWaitError, floodSeconds, sleep } = require('../lib/flood');
const { isCancelled, resetCancel } = require('../lib/batch');
const { escapeHtml, shortError } = require('../lib/format');
const { editStatus } = require('../lib/ui');
const { selectTargetAccounts } = require('../lib/clients');
const { fetchAllDialogs } = require('../lib/dialogs');
const { getDialogKind } = require('../lib/filters');
const logger = require('../logger');

const MUTE_FOREVER = 2147483647; // max int32 -> muted "forever" (same as muteall)

const ERROR_TEXT = Object.freeze({
  USER_ALREADY_PARTICIPANT: 'از قبل عضو است',
  USER_NOT_PARTICIPANT: 'از قبل عضو نیست',
  INVITE_HASH_EXPIRED: 'لینک دعوت منقضی شده است',
  INVITE_HASH_INVALID: 'لینک دعوت نامعتبر است',
  INVITE_HASH_EMPTY: 'هش لینک دعوت خالی است',
  CHANNEL_PRIVATE: 'کانال/گروه خصوصی است یا دسترسی نیست',
  CHANNEL_INVALID: 'کانال/گروه معتبر نیست',
  CHANNELS_TOO_MUCH: 'سقف عضویت در کانال/گروه‌ها پر شده است',
  USERNAME_INVALID: 'یوزرنیم نامعتبر است',
  USERNAME_NOT_OCCUPIED: 'چنین یوزرنیمی وجود ندارد',
  USER_BANNED_IN_CHANNEL: 'این اکانت در کانال/گروه بن شده است',
  CHAT_WRITE_FORBIDDEN: 'اجازهٔ نوشتن در این چت نیست',
  PEER_ID_INVALID: 'چت/ربات پیدا نشد',
  BOT_METHOD_INVALID: 'این ربات اجازهٔ استارت را نداد',
  START_PARAM_INVALID: 'پارامتر start نامعتبر است',
  AUTH_KEY_UNREGISTERED: 'نشست اکانت منقضی/باطل شده است',
  AUTH_KEY_INVALID: 'نشست اکانت نامعتبر است',
  SESSION_REVOKED: 'نشست اکانت لغو شده است',
  SESSION_EXPIRED: 'نشست اکانت منقضی شده است',
  AUTH_KEY_DUPLICATED: 'این نشست هم‌زمان جای دیگری استفاده شده است',
  USER_DEACTIVATED: 'حساب تلگرام غیرفعال شده است',
  USER_DEACTIVATED_BAN: 'حساب تلگرام مسدود شده است',
  SESSION_EMPTY: 'نشست این اکانت خالی است',
  FLOOD_WAIT_TOO_LONG: 'محدودیت FloodWait طولانی‌تر از سقف مجاز است',
  FLOOD_WAIT_RETRY_LIMIT: 'بعد از چند بار FloodWait هنوز محدودیت است',
});

// Errors where falling back from messages.StartBot to a plain "/start" DM
// makes no sense (session/flood problems should abort the account action).
const NON_FALLBACK_ERRORS = new Set([
  'AUTH_KEY_UNREGISTERED',
  'AUTH_KEY_INVALID',
  'SESSION_REVOKED',
  'SESSION_EXPIRED',
  'AUTH_KEY_DUPLICATED',
  'USER_DEACTIVATED',
  'USER_DEACTIVATED_BAN',
  'FLOOD_WAIT_TOO_LONG',
  'FLOOD_WAIT_RETRY_LIMIT',
]);

function telegramErrorName(err) {
  if (!err) return '';
  const raw = String(err.errorMessage || err.message || err);
  const m = raw.match(/FLOOD_(?:PREMIUM_)?WAIT_(?:\d+|TOO_LONG|RETRY_LIMIT)/) || raw.match(/\b[A-Z][A-Z0-9_]{2,}\b/);
  return m ? m[0] : '';
}

function describeError(err) {
  if (!err) return 'خطای ناشناخته';
  if (isFloodWaitError(err)) {
    const secs = floodSeconds(err);
    return `محدودیت FloodWait${secs > 0 ? ` (${secs} ثانیه)` : ''}`;
  }
  const name = telegramErrorName(err);
  if (ERROR_TEXT[name]) return `${ERROR_TEXT[name]} (${name})`;
  const raw = String(err.errorMessage || err.message || err);
  if (/No user has .* as username/i.test(raw)) return 'چنین یوزرنیمی وجود ندارد (USERNAME_NOT_OCCUPIED)';
  if (/Cannot find any entity/i.test(raw)) return 'چنین کانال/کاربری پیدا نشد';
  if (/Cannot get entity from a channel/i.test(raw)) {
    return 'عضو این کانال/گروه نیستی یا لینک دعوت خصوصی است';
  }
  if (name) return `${name}: ${shortError(err)}`;
  return shortError(err);
}

function okOutcome(text = '✅ موفق') {
  return { kind: 'ok', text };
}
function infoOutcome(text) {
  return { kind: 'info', text };
}
function errorOutcome(err) {
  return { kind: 'error', text: `❌ خطا: ${escapeHtml(describeError(err))}` };
}
function errorText(text) {
  return { kind: 'error', text: `❌ خطا: ${escapeHtml(text)}` };
}

function randomLong() {
  return BigInt('0x' + crypto.randomBytes(8).toString('hex'));
}

/** Normalize a Telegram phone (e.g. "98911..." or "+98 911...") to "+98911...". */
function formatPhoneNumber(raw) {
  const text = String(raw === undefined || raw === null ? '' : raw).trim();
  if (!text) return '';
  const digits = text.replace(/[^\d]/g, '');
  if (digits.length < 5) return '';
  return `+${digits}`;
}

// ---------------------------------------------------------------------------
// Per-account actions (throw on real errors so withFloodWait can retry them)
// ---------------------------------------------------------------------------

function muteSettings() {
  return new Api.InputPeerNotifySettings({
    showPreviews: false,
    silent: true,
    muteUntil: MUTE_FOREVER,
  });
}

async function mutePeer(client, peer) {
  const inputPeer = await client.getInputEntity(peer);
  await client.invoke(
    new Api.account.UpdateNotifySettings({
      peer: new Api.InputNotifyPeer({ peer: inputPeer }),
      settings: muteSettings(),
    }),
  );
}

/** Join once (no FloodWait handling here — caller wraps with withFloodWait). */
async function joinChannelOnce(client, target) {
  try {
    const res =
      target.kind === 'invite'
        ? await client.invoke(new Api.messages.ImportChatInvite({ hash: target.value }))
        : await client.invoke(new Api.channels.JoinChannel({ channel: target.value }));
    const chat = res && Array.isArray(res.chats) && res.chats.length > 0 ? res.chats[0] : null;
    return { already: false, chat };
  } catch (err) {
    if (telegramErrorName(err) === 'USER_ALREADY_PARTICIPANT') return { already: true, chat: null };
    throw err;
  }
}

/** Find a peer we can pass to account.UpdateNotifySettings after joining. */
async function resolveChannelPeer(client, target, joinedChat) {
  if (joinedChat) return joinedChat;
  if (target.kind === 'username') return target.value;
  const invite = await client.invoke(new Api.messages.CheckChatInvite({ hash: target.value }));
  if (invite && invite.className === 'ChatInviteAlready' && invite.chat) return invite.chat;
  throw new Error('کانال/گروه برای بی‌صدا کردن پیدا نشد');
}

/**
 * Join one channel/group for one account and, unless `mute` is false, mute it
 * forever. A mute failure never turns the join into a failure — it is reported
 * alongside the successful join.
 */
async function joinSingleForAccount(account, target, { mute = true, floodOptions } = {}) {
  const { client } = account;

  let joined;
  try {
    joined = await withFloodWait(() => joinChannelOnce(client, target), floodOptions);
  } catch (err) {
    return errorOutcome(err);
  }

  if (!mute) {
    return joined.already ? infoOutcome('ℹ️ از قبل عضو') : okOutcome('✅ عضو شد');
  }

  let muteFailure = null;
  try {
    const peer = await resolveChannelPeer(client, target, joined.chat);
    await withFloodWait(() => mutePeer(client, peer), floodOptions);
  } catch (err) {
    muteFailure = describeError(err);
  }

  if (joined.already) {
    return infoOutcome(
      muteFailure
        ? `ℹ️ از قبل عضو (بی‌صدا نشد: ${escapeHtml(muteFailure)})`
        : 'ℹ️ از قبل عضو (بی‌صدا شد)',
    );
  }
  return okOutcome(
    muteFailure
      ? `✅ عضو شد (بی‌صدا نشد: ${escapeHtml(muteFailure)})`
      : '✅ عضو شد و بی‌صدا شد',
  );
}

async function leaveEntity(client, entity) {
  const className = entity && entity.className;
  if (className === 'Chat' || className === 'ChatForbidden') {
    await client.invoke(
      new Api.messages.DeleteChatUser({
        chatId: entity.id,
        userId: new Api.InputUserSelf(),
      }),
    );
    return;
  }
  await client.invoke(new Api.channels.LeaveChannel({ channel: entity }));
}

async function leaveForAccount(account, target) {
  const { client } = account;
  try {
    if (target.kind === 'invite') {
      const invite = await client.invoke(new Api.messages.CheckChatInvite({ hash: target.value }));
      const className = invite && invite.className;
      if (className === 'ChatInviteAlready' && invite.chat) {
        if (invite.chat.left === true) return infoOutcome('ℹ️ از قبل عضو نبود');
        await leaveEntity(client, invite.chat);
        return okOutcome();
      }
      if (className === 'ChatInvite' || className === 'ChatInvitePeek') {
        return infoOutcome('ℹ️ از قبل عضو نبود');
      }
      return errorText('نتیجهٔ غیرمنتظره از تلگرام برای لینک دعوت');
    }

    const entity = await client.getEntity(target.value);
    if (entity && entity.className === 'User') {
      return errorText('این یوزرنیم مربوط به کانال یا گروه نیست');
    }
    if (entity && entity.left === true) return infoOutcome('ℹ️ از قبل عضو نبود');
    await leaveEntity(client, entity);
    return okOutcome();
  } catch (err) {
    if (telegramErrorName(err) === 'USER_NOT_PARTICIPANT') return infoOutcome('ℹ️ از قبل عضو نبود');
    throw err;
  }
}

async function startForAccount(account, botUsername, startParam) {
  const { client } = account;
  const bot = await client.getEntity(botUsername);
  if (!bot || bot.className !== 'User' || bot.bot !== true) {
    return errorText('این یوزرنیم مربوط به یک ربات نیست');
  }

  try {
    await client.invoke(
      new Api.messages.StartBot({
        bot,
        peer: bot,
        randomId: randomLong(),
        startParam: startParam || '',
      }),
    );
  } catch (err) {
    if (isFloodWaitError(err)) throw err;
    const name = telegramErrorName(err);
    if (NON_FALLBACK_ERRORS.has(name) || /^FLOOD_WAIT_/i.test(name)) throw err;
    // Some bots/entities don't accept messages.StartBot — fall back to a plain DM.
    logger.warn(
      `StartBot برای @${botUsername} خطا داد (${describeError(err)})؛ تلاش با ارسال /start ...`,
    );
    await client.sendMessage(bot, {
      message: startParam ? `/start ${startParam}` : '/start',
      linkPreview: false,
    });
  }
  return okOutcome();
}

async function pingForAccount(account) {
  const startedAt = Date.now();
  await account.client.invoke(new Api.updates.GetState());
  return { kind: 'ok', text: `🏓 ${Date.now() - startedAt} ms` };
}

async function phoneForAccount(account, botUsername) {
  const { client } = account;
  let me = account.me || null;
  if (!me || !me.phone) {
    const fresh = await client.getMe();
    if (fresh) {
      me = fresh;
      account.me = fresh;
    }
  }
  const phoneNumber = formatPhoneNumber(me && me.phone);
  if (!phoneNumber) return errorText('شماره تلفن این اکانت در دسترس نیست');

  const bot = await client.getEntity(botUsername);
  if (!bot || bot.className !== 'User' || bot.bot !== true) {
    return errorText('این یوزرنیم مربوط به یک ربات نیست');
  }

  const peer = await client.getInputEntity(botUsername);
  await client.invoke(
    new Api.messages.SendMedia({
      peer,
      media: new Api.InputMediaContact({
        phoneNumber,
        firstName: me.firstName || 'User',
        lastName: me.lastName || '',
        vcard: '',
      }),
      message: '',
      randomId: randomLong(),
    }),
  );
  return { kind: 'ok', text: '✅ شماره ارسال شد' };
}

async function statsForAccount(account) {
  const dialogs = await fetchAllDialogs(account.client);
  let bots = 0;
  let channels = 0;
  let groups = 0;
  let personal = 0;
  let unknown = 0;
  for (const dialog of dialogs) {
    const kind = getDialogKind(dialog);
    if (kind === 'bot') bots += 1;
    else if (kind === 'channel') channels += 1;
    else if (kind === 'group') groups += 1;
    else if (kind === 'personal') personal += 1;
    else unknown += 1;
  }
  const text =
    `📊 کل: ${dialogs.length} • ربات: ${bots} • کانال: ${channels} • گروه: ${groups} • شخصی: ${personal}` +
    (unknown ? ` • نامشخص: ${unknown}` : '');
  return { kind: 'ok', text };
}

function buildAction(parsed) {
  switch (parsed.sub) {
    case 'leave':
      return (account) => leaveForAccount(account, parsed.target);
    case 'start':
      return (account) => startForAccount(account, parsed.bot.value, parsed.startParam);
    case 'phone':
      return (account) => phoneForAccount(account, parsed.bot.value);
    case 'ping':
      return (account) => pingForAccount(account);
    case 'stats':
      return (account) => statsForAccount(account);
    default:
      return async () => infoOutcome('ℹ️ زیردستور ناشناخته');
  }
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function formatAccountLabel(account) {
  const me = account.me;
  if (!me) {
    return `<b>#${account.index}</b> <code>${escapeHtml(account.envName || account.label || '')}</code>`;
  }
  const name = [me.firstName, me.lastName].filter(Boolean).join(' ').trim();
  const handle = me.username ? `@${me.username}` : '';
  const who = [name, handle].filter(Boolean).join(' ') || `id:${me.id}`;
  return `<b>#${account.index}</b> ${escapeHtml(who)}`;
}

function formatProblemLine(problem) {
  const label = `<b>#${problem.index}</b>${
    problem.envName ? ` <code>${escapeHtml(problem.envName)}</code>` : ''
  }`;
  if (problem.status === 'missing') {
    return `⚠️ ${label} — ${escapeHtml(problem.error || 'اکانت وجود ندارد')}`;
  }
  if (problem.status === 'pending' || problem.status === 'connecting') {
    return `⏳ ${label} — هنوز وصل نشده است`;
  }
  const reason = escapeHtml(problem.error || 'متصل نیست');
  return `❌ ${label} — ${reason}`;
}

function targetLabel(target) {
  return target.kind === 'invite' ? 'لینک دعوت' : `@${target.value}`;
}

function channelLabel(target) {
  if (!target) return '';
  return target.kind === 'invite' ? `+${target.value}` : `@${target.value}`;
}

function actionTitle(parsed) {
  switch (parsed.sub) {
    case 'join': {
      const channels = parsed.channels || [];
      if (channels.length === 1) {
        return `عضویت در ${targetLabel(channels[0])}${parsed.mute ? ' و بی‌صدا کردن' : ''}`;
      }
      return `عضویت در ${channels.length} کانال/گروه${parsed.mute ? ' (بی‌صدا کردن خودکار)' : ''}`;
    }
    case 'leave':
      return `خروج از ${targetLabel(parsed.target)}`;
    case 'start':
      return `استارت ربات @${parsed.bot.value}${parsed.startParam ? ` (کد: ${parsed.startParam})` : ''}`;
    case 'phone':
      return `ارسال شمارهٔ تلفن به ربات @${parsed.bot.value}`;
    case 'ping':
      return 'تست اتصال اکانت‌ها';
    case 'stats':
      return 'آمار گفتگوهای اکانت‌ها';
    default:
      return 'اجرای دستور';
  }
}

function renderAccountList(pool, p) {
  const accounts = pool.accounts || [];
  const connected = pool.countConnected();
  const lines = [
    `👥 <b>اکانت‌های selfbot</b> — متصل: <code>${connected}</code> از <code>${accounts.length}</code>`,
    '',
  ];

  for (const account of accounts) {
    const label = formatAccountLabel(account);
    if (account.status === 'connected') {
      const source = account.isPrimary ? 'اکانت اصلی / کنترلر' : account.envName || account.label || '';
      const id = account.me && account.me.id !== undefined ? String(account.me.id) : '';
      lines.push(`✅ ${label} · <code>${escapeHtml(id)}</code> — ${escapeHtml(source)}`);
    } else if (account.status === 'error') {
      lines.push(`❌ ${label} — <code>${escapeHtml(account.error || 'خطای ناشناخته')}</code>`);
    } else {
      lines.push(`⏳ ${label} — در حال اتصال...`);
    }
  }

  lines.push('');
  if (accounts.length <= 1) {
    lines.push(
      'ℹ️ هنوز اکانت اضافه‌ای تنظیم نشده. در Railway → Variables مقدار <code>STRING_SESSION_2</code> را بگذار (یا با <code>ENABLE_LOGIN=true</code> از /login بساز).',
    );
  }
  lines.push('راهنما:');
  lines.push(
    `<code>${escapeHtml(p)}acc join @channel</code> · <code>${escapeHtml(p)}acc 2 join @channel</code>`,
  );
  lines.push(
    `<code>${escapeHtml(p)}acc join @ch1 @ch2 https://t.me/+AbC123</code> — چندلینکی + بی‌صدا کردن خودکار`,
  );
  lines.push(
    `<code>${escapeHtml(p)}acc start @SomeBot ref123</code> · <code>${escapeHtml(p)}acc all ping</code>`,
  );
  lines.push(`<code>${escapeHtml(p)}acc phone @SomeBot</code> — ارسال شمارهٔ تلفن به ربات`);
  return lines.join('\n');
}

function renderFinal({ title, results, problemLines, aborted }) {
  const lines = [`👥 <b>${title}</b>`, ''];
  for (const r of results) {
    const chan = r.channel ? ` → <code>${escapeHtml(channelLabel(r.channel))}</code>` : '';
    lines.push(`• ${formatAccountLabel(r.account)}${chan} — ${r.text}`);
  }
  if (problemLines.length > 0) {
    lines.push('', '<b>اکانت‌های رد شده:</b>', ...problemLines);
  }

  const ok = results.filter((r) => r.kind === 'ok').length;
  const info = results.filter((r) => r.kind === 'info').length;
  const errCount = results.filter((r) => r.kind === 'error').length;
  const cancelled = results.filter((r) => r.kind === 'cancelled').length;
  const parts = [`✅ ${ok}`];
  if (info) parts.push(`ℹ️ ${info}`);
  if (errCount) parts.push(`❌ ${errCount}`);
  if (cancelled) parts.push(`⏹ ${cancelled}`);
  lines.push('', `جمع: ${parts.join(' · ')}`);
  if (aborted) lines.push('⏹ با <code>.stop</code> لغو شد؛ اکانت‌های باقی‌مانده اجرا نشدند.');
  return lines.join('\n');
}

function usageText(p) {
  return [
    '⚠️ <b>راهنمای دستور acc</b>',
    `<code>${p}acc list</code> — لیست و وضعیت اکانت‌های متصل`,
    `<code>${p}acc join &lt;@channel|لینک&gt; [@ch2 ...] [nomute] [all|1,2]</code> — عضویت در یک یا چند کانال/گروه + بی‌صدا کردن خودکار`,
    `<code>${p}acc leave &lt;@channel|لینک&gt; [all|1,2]</code> — خروج از کانال/گروه`,
    `<code>${p}acc start &lt;@bot|لینک ربات&gt; [کد]</code> — استارت ربات (کد رفرال)`,
    `<code>${p}acc phone &lt;@bot|لینک ربات&gt; [all|1,2]</code> — ارسال شمارهٔ تلفن اکانت به ربات (دکمهٔ «ارسال شماره تلفن»)`,
    `<code>${p}acc &lt;1|2|all&gt; ping</code> / <code>${p}acc &lt;1|2|all&gt; stats</code>`,
    '',
    'مثال‌ها:',
    `<code>${p}acc join @channel</code> · <code>${p}acc 2 join @channel</code>`,
    `<code>${p}acc join https://t.me/+AbC123</code> · <code>${p}acc leave @channel</code>`,
    `<code>${p}acc join @ch1 @ch2 https://t.me/+AbC123</code> — چندلینک با هم، همه بی‌صدا می‌شوند`,
    `<code>${p}acc 2 join @ch1, https://t.me/ch2</code> · <code>${p}acc join @ch1 @ch2 nomute</code> — بدون بی‌صدا کردن`,
    `<code>${p}acc start @SomeBot ref123</code>`,
    `<code>${p}acc start https://t.me/SomeBot?start=ref123</code>`,
    `<code>${p}acc phone @SomeBot</code> · <code>${p}acc 2 phone @SomeBot</code>`,
  ].join('\n');
}

const accCommand = {
  name: 'acc',
  description: 'کنترل چند اکانت: list | join | leave | start | phone | ping | stats',
  longRunning: true,

  async run(ctx) {
    const p = ctx.config.cmdPrefix;
    const parsed = parseAccArgs(ctx.args);

    if (!parsed.ok) {
      await ctx.reply(`⚠️ ${escapeHtml(parsed.error)}\n\n${usageText(p)}`);
      return;
    }

    const pool = ctx.pool;
    if (!pool) {
      await ctx.reply('❌ مدیریت چنداکانتی در دسترس نیست (client pool ساخته نشده).');
      return;
    }

    if (parsed.sub === 'list') {
      await ctx.reply(renderAccountList(pool, p));
      return;
    }

    const { accounts, problems } = selectTargetAccounts(pool.accounts, parsed.targets);
    const problemLines = problems.map(formatProblemLine);
    if (accounts.length === 0) {
      const lines = ['⚠️ هیچ اکانت متصلی برای اجرا پیدا نشد.'];
      if (problemLines.length > 0) lines.push('', ...problemLines);
      await ctx.reply(lines.join('\n'));
      return;
    }

    const isJoin = parsed.sub === 'join';
    const jobs = [];
    if (isJoin) {
      // One job per (account, channel) so each join/mute is isolated and
      // reported individually.
      for (const account of accounts) {
        for (const channel of parsed.channels) {
          jobs.push({ account, channel });
        }
      }
    } else {
      for (const account of accounts) jobs.push({ account });
    }

    const staggered = jobs.length > 1;
    const delayMs = staggered ? Math.max(0, Number(ctx.config.multiActionDelayMs) || 0) : 0;
    const title = escapeHtml(actionTitle(parsed));
    const action = buildAction(parsed);

    const status = await ctx.reply(`⏳ ${title} — روی ${accounts.length} اکانت...`);
    resetCancel();

    const results = [];
    let aborted = false;

    for (let i = 0; i < jobs.length; i += 1) {
      const job = jobs[i];
      const account = job.account;

      if (isCancelled()) {
        aborted = true;
        for (const rest of jobs.slice(i)) {
          results.push({
            account: rest.account,
            channel: rest.channel,
            kind: 'cancelled',
            text: '⏹ لغو شد',
          });
        }
        break;
      }

      if (staggered) {
        const chan = job.channel ? ` → ${escapeHtml(channelLabel(job.channel))}` : '';
        await editStatus(
          status,
          `⏳ ${title} — ${i + 1}/${jobs.length} (${formatAccountLabel(account)}${chan})`,
        );
      }

      const floodOptions = {
        maxRetries: ctx.config.maxFloodRetries,
        maxWaitSeconds: ctx.config.maxFloodWaitSeconds,
        onFlood: (seconds, attempt) => {
          logger.warn(
            `FLOOD_WAIT ${seconds}s — اکانت #${account.index} — تلاش ${attempt} (${parsed.sub})`,
          );
        },
      };

      let outcome;
      if (isJoin) {
        outcome = await joinSingleForAccount(account, job.channel, {
          mute: parsed.mute,
          floodOptions,
        });
      } else {
        try {
          outcome = await withFloodWait(() => action(account), floodOptions);
        } catch (err) {
          outcome = errorOutcome(err);
        }
      }
      results.push({ account, channel: job.channel, ...outcome });

      if (staggered) {
        await editStatus(status, `⏳ ${title} — ${results.length}/${jobs.length}`);
      }

      if (i < jobs.length - 1 && delayMs > 0 && !isCancelled()) {
        await sleep(delayMs);
      }
    }

    const finalText = renderFinal({ title, results, problemLines, aborted });
    const edited = await editStatus(status, finalText);
    if (!edited) await ctx.reply(finalText);
  },
};

module.exports = accCommand;
module.exports._internals = {
  telegramErrorName,
  describeError,
  renderAccountList,
  formatPhoneNumber,
  channelLabel,
  MUTE_FOREVER,
  muteSettings,
  joinSingleForAccount,
};
