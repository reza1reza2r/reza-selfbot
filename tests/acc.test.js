'use strict';

/**
 * Pure unit tests for the multi-account (.acc) feature: session parsing,
 * channel/bot link parsing, `.acc` subcommand parsing and target selection.
 * Run with:  node tests/acc.test.js
 */

const assert = require('node:assert/strict');

const configModule = require('../src/config');
const args = require('../src/lib/args');
const { selectTargetAccounts } = require('../src/lib/clients');
const {
  formatPhoneNumber,
  MUTE_FOREVER,
  muteSettings,
  channelLabel,
} = require('../src/commands/acc')._internals;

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
// Multi-session config
// ---------------------------------------------------------------------------

section('Multi-session config parsing');

test('parseSessions builds primary + numbered + extras in order', () => {
  const list = configModule.parseSessions({
    STRING_SESSION: 'primary',
    STRING_SESSION_2: 'second',
    STRING_SESSION_4: 'fourth',
    EXTRA_SESSIONS: 'extraA, extraB\n extraC',
  });
  assert.deepEqual(list, [
    { index: 1, envName: 'STRING_SESSION', label: 'اکانت اصلی', session: 'primary' },
    { index: 2, envName: 'STRING_SESSION_2', label: 'STRING_SESSION_2', session: 'second' },
    { index: 3, envName: 'STRING_SESSION_4', label: 'STRING_SESSION_4', session: 'fourth' },
    { index: 4, envName: 'EXTRA_SESSIONS', label: 'EXTRA_SESSIONS #1', session: 'extraA' },
    { index: 5, envName: 'EXTRA_SESSIONS', label: 'EXTRA_SESSIONS #2', session: 'extraB' },
    { index: 6, envName: 'EXTRA_SESSIONS', label: 'EXTRA_SESSIONS #3', session: 'extraC' },
  ]);
});

test('parseSessions supports STRING_SESSION_20 and trims whitespace', () => {
  const list = configModule.parseSessions({
    STRING_SESSION: '  s1 \n',
    STRING_SESSION_20: '\ts20 ',
  });
  assert.equal(list.length, 2);
  assert.equal(list[0].session, 's1');
  assert.equal(list[1].envName, 'STRING_SESSION_20');
  assert.equal(list[1].session, 's20');
});

test('parseSessions deduplicates silently and keeps the first occurrence', () => {
  const list = configModule.parseSessions({
    STRING_SESSION: 'same',
    STRING_SESSION_2: 'same',
    STRING_SESSION_3: 'other',
    EXTRA_SESSIONS: 'other, third, same',
  });
  assert.deepEqual(
    list.map((s) => [s.index, s.envName, s.session]),
    [
      [1, 'STRING_SESSION', 'same'],
      [2, 'STRING_SESSION_3', 'other'],
      [3, 'EXTRA_SESSIONS', 'third'],
    ],
  );
});

test('parseSessions skips empty values and handles EXTRA_SESSIONS as newline-separated', () => {
  const list = configModule.parseSessions({
    STRING_SESSION: 's1',
    STRING_SESSION_2: '',
    STRING_SESSION_3: '   ',
    EXTRA_SESSIONS: 'a\nb\n\nc',
  });
  assert.deepEqual(
    list.map((s) => s.session),
    ['s1', 'a', 'b', 'c'],
  );
});

test('loadConfig keeps STRING_SESSION as account #1 and exposes multi-account flags', () => {
  const cfg = configModule.loadConfig({
    API_ID: '12345',
    API_HASH: '0123456789abcdef',
    STRING_SESSION: 's1',
    STRING_SESSION_2: 's2',
  });
  assert.equal(cfg.stringSession, 's1');
  assert.equal(cfg.sessions.length, 2);
  assert.equal(cfg.sessions[0].isPrimary, undefined); // entries carry envName/label only
  assert.equal(cfg.sessions[0].envName, 'STRING_SESSION');
  assert.equal(cfg.sessions[1].envName, 'STRING_SESSION_2');
  assert.equal(cfg.multiActionDelayMs, 2200);
  assert.equal(cfg.enableLogin, false);
});

test('loadConfig reads MULTI_ACTION_DELAY_MS and ENABLE_LOGIN overrides', () => {
  const cfg = configModule.loadConfig({
    STRING_SESSION: 's1',
    MULTI_ACTION_DELAY_MS: '3000',
    ENABLE_LOGIN: 'true',
  });
  assert.equal(cfg.multiActionDelayMs, 3000);
  assert.equal(cfg.enableLogin, true);
});

// ---------------------------------------------------------------------------
// Channel / invite link parsing
// ---------------------------------------------------------------------------

section('Channel / invite target parsing');

test('parseChannelTarget accepts @username and public URLs', () => {
  assert.deepEqual(args.parseChannelTarget('@MyChannel'), {
    ok: true,
    kind: 'username',
    value: 'MyChannel',
  });
  assert.deepEqual(args.parseChannelTarget('https://t.me/MyChannel'), {
    ok: true,
    kind: 'username',
    value: 'MyChannel',
  });
  assert.deepEqual(args.parseChannelTarget('http://t.me/MyChannel'), {
    ok: true,
    kind: 'username',
    value: 'MyChannel',
  });
  assert.deepEqual(args.parseChannelTarget('t.me/MyChannel'), {
    ok: true,
    kind: 'username',
    value: 'MyChannel',
  });
  assert.deepEqual(args.parseChannelTarget('https://telegram.me/MyChannel/'), {
    ok: true,
    kind: 'username',
    value: 'MyChannel',
  });
  assert.deepEqual(args.parseChannelTarget('https://t.me/MyChannel/123'), {
    ok: true,
    kind: 'username',
    value: 'MyChannel',
  });
  assert.deepEqual(args.parseChannelTarget('tg://resolve?domain=MyChannel'), {
    ok: true,
    kind: 'username',
    value: 'MyChannel',
  });
  assert.deepEqual(args.parseChannelTarget('MyChannel'), {
    ok: true,
    kind: 'username',
    value: 'MyChannel',
  });
});

test('parseChannelTarget accepts private invite links and hashes', () => {
  assert.deepEqual(args.parseChannelTarget('https://t.me/+AbC123xyz'), {
    ok: true,
    kind: 'invite',
    value: 'AbC123xyz',
  });
  assert.deepEqual(args.parseChannelTarget('t.me/+AbC123xyz'), {
    ok: true,
    kind: 'invite',
    value: 'AbC123xyz',
  });
  assert.deepEqual(args.parseChannelTarget('t.me/joinchat/XyZ_123-abc'), {
    ok: true,
    kind: 'invite',
    value: 'XyZ_123-abc',
  });
  assert.deepEqual(args.parseChannelTarget('https://t.me/joinchat/XyZ_123-abc?single'), {
    ok: true,
    kind: 'invite',
    value: 'XyZ_123-abc',
  });
  assert.deepEqual(args.parseChannelTarget('+AbC123xyz'), {
    ok: true,
    kind: 'invite',
    value: 'AbC123xyz',
  });
});

test('parseChannelTarget rejects invalid targets', () => {
  assert.equal(args.parseChannelTarget('').ok, false);
  assert.equal(args.parseChannelTarget('   ').ok, false);
  assert.equal(args.parseChannelTarget('@ab').ok, false);
  assert.equal(args.parseChannelTarget('https://example.com/foo').ok, false);
  assert.equal(args.parseChannelTarget('t.me/+ab').ok, false);
  assert.equal(args.parseChannelTarget('t.me/joinchat/').ok, false);
});

// ---------------------------------------------------------------------------
// Bot link parsing (with ?start= referral param)
// ---------------------------------------------------------------------------

section('Bot target / referral link parsing');

test('parseBotTarget accepts @bot and bare usernames without start param', () => {
  assert.deepEqual(args.parseBotTarget('@SomeBot'), {
    ok: true,
    kind: 'username',
    value: 'SomeBot',
    startParam: '',
  });
  assert.deepEqual(args.parseBotTarget('SomeBot'), {
    ok: true,
    kind: 'username',
    value: 'SomeBot',
    startParam: '',
  });
});

test('parseBotTarget accepts full bot links with and without ?start=', () => {
  assert.deepEqual(args.parseBotTarget('https://t.me/SomeBot'), {
    ok: true,
    kind: 'username',
    value: 'SomeBot',
    startParam: '',
  });
  assert.deepEqual(args.parseBotTarget('t.me/SomeBot?start=ref123'), {
    ok: true,
    kind: 'username',
    value: 'SomeBot',
    startParam: 'ref123',
  });
  assert.deepEqual(args.parseBotTarget('https://t.me/SomeBot?start=ref123'), {
    ok: true,
    kind: 'username',
    value: 'SomeBot',
    startParam: 'ref123',
  });
  assert.deepEqual(args.parseBotTarget('http://t.me/SomeBot?start=xyz'), {
    ok: true,
    kind: 'username',
    value: 'SomeBot',
    startParam: 'xyz',
  });
  assert.deepEqual(args.parseBotTarget('https://t.me/SomeBot?foo=1&start=abc_123'), {
    ok: true,
    kind: 'username',
    value: 'SomeBot',
    startParam: 'abc_123',
  });
  assert.deepEqual(args.parseBotTarget('https://t.me/SomeBot/?start=ref9'), {
    ok: true,
    kind: 'username',
    value: 'SomeBot',
    startParam: 'ref9',
  });
});

test('parseBotTarget accepts tg:// deep links', () => {
  assert.deepEqual(args.parseBotTarget('tg://resolve?domain=SomeBot&start=ref9'), {
    ok: true,
    kind: 'username',
    value: 'SomeBot',
    startParam: 'ref9',
  });
  assert.deepEqual(args.parseBotTarget('tg://resolve?domain=SomeBot'), {
    ok: true,
    kind: 'username',
    value: 'SomeBot',
    startParam: '',
  });
});

test('parseBotTarget rejects invite links and garbage', () => {
  assert.equal(args.parseBotTarget('').ok, false);
  assert.equal(args.parseBotTarget('t.me/+AbC123xyz').ok, false);
  assert.equal(args.parseBotTarget('https://t.me/joinchat/XyZ_123-abc').ok, false);
  assert.equal(args.parseBotTarget('https://example.com/SomeBot').ok, false);
});

// ---------------------------------------------------------------------------
// .acc subcommand parsing
// ---------------------------------------------------------------------------

section('.acc subcommand parser');

const ALL = { all: true, indexes: [] };
const only = (...indexes) => ({ all: false, indexes });

test('parses .acc list', () => {
  assert.deepEqual(args.parseAccArgs(['list']), { ok: true, sub: 'list', targets: null });
});

test('parses .acc join with default all, prefix target and trailing target', () => {
  assert.deepEqual(args.parseAccArgs(['join', '@channel']), {
    ok: true,
    sub: 'join',
    targets: ALL,
    channels: [{ kind: 'username', value: 'channel' }],
    mute: true,
  });
  assert.deepEqual(args.parseAccArgs(['all', 'join', '@channel']), {
    ok: true,
    sub: 'join',
    targets: ALL,
    channels: [{ kind: 'username', value: 'channel' }],
    mute: true,
  });
  assert.deepEqual(args.parseAccArgs(['2', 'join', '@channel']), {
    ok: true,
    sub: 'join',
    targets: only(2),
    channels: [{ kind: 'username', value: 'channel' }],
    mute: true,
  });
  assert.deepEqual(args.parseAccArgs(['join', 'https://t.me/+AbC123', '1,3']), {
    ok: true,
    sub: 'join',
    targets: only(1, 3),
    channels: [{ kind: 'invite', value: 'AbC123' }],
    mute: true,
  });
  assert.deepEqual(args.parseAccArgs(['join', 't.me/joinchat/XyZ_123', '2']), {
    ok: true,
    sub: 'join',
    targets: only(2),
    channels: [{ kind: 'invite', value: 'XyZ_123' }],
    mute: true,
  });
});

test('parses .acc join with multiple links separated by spaces, commas and newlines', () => {
  assert.deepEqual(args.parseAccArgs(['join', '@ch1', '@ch2', 'https://t.me/+abc123']), {
    ok: true,
    sub: 'join',
    targets: ALL,
    channels: [
      { kind: 'username', value: 'ch1' },
      { kind: 'username', value: 'ch2' },
      { kind: 'invite', value: 'abc123' },
    ],
    mute: true,
  });
  // .acc 2 join @ch1, https://t.me/ch2
  assert.deepEqual(args.parseAccArgs(['2', 'join', '@ch1,', 'https://t.me/ch2']), {
    ok: true,
    sub: 'join',
    targets: only(2),
    channels: [
      { kind: 'username', value: 'ch1' },
      { kind: 'username', value: 'ch2' },
    ],
    mute: true,
  });
  // commas inside one token
  const comma = args.parseAccArgs(['join', '@ch1,@ch2,https://t.me/+abc123']);
  assert.equal(comma.ok, true);
  assert.deepEqual(comma.channels.map((c) => c.value), ['ch1', 'ch2', 'abc123']);
  // .acc all join @ch1\n@ch2 (newline inside one token or separate tokens)
  const nl = args.parseAccArgs(['all', 'join', '@ch1\n@ch2']);
  assert.equal(nl.ok, true);
  assert.deepEqual(nl.targets, ALL);
  assert.deepEqual(nl.channels.map((c) => c.value), ['ch1', 'ch2']);
  const nl2 = args.parseAccArgs(['join', '@ch1', '\n@ch2']);
  assert.equal(nl2.ok, true);
  assert.deepEqual(nl2.channels.map((c) => c.value), ['ch1', 'ch2']);
});

test('deduplicates join targets preserving order', () => {
  const res = args.parseAccArgs([
    'join',
    '@MyChannel',
    'https://t.me/mychannel',
    'https://t.me/+AbC123',
    't.me/+AbC123',
    '@other',
    '@myChannel',
  ]);
  assert.equal(res.ok, true);
  assert.deepEqual(res.channels, [
    { kind: 'username', value: 'MyChannel' },
    { kind: 'invite', value: 'AbC123' },
    { kind: 'username', value: 'other' },
  ]);
});

test('join defaults to mute: true and nomute (anywhere, any case) turns it off', () => {
  assert.equal(args.parseAccArgs(['join', '@ch1']).mute, true);
  assert.equal(args.parseAccArgs(['join', '@ch1', 'nomute']).mute, false);
  assert.equal(args.parseAccArgs(['join', '@ch1', '@ch2', 'NOMUTE']).mute, false);
  assert.equal(args.parseAccArgs(['Nomute', '2', 'join', '@ch1']).mute, false);
  assert.deepEqual(args.parseAccArgs(['Nomute', '2', 'join', '@ch1']).targets, only(2));
  const inline = args.parseAccArgs(['join', '@ch1,NoMute', 'https://t.me/ch2']);
  assert.equal(inline.ok, true);
  assert.equal(inline.mute, false);
  assert.deepEqual(inline.channels.map((c) => c.value), ['ch1', 'ch2']);
});

test('parses .acc join account selectors alongside multiple channel links', () => {
  assert.deepEqual(args.parseAccArgs(['2', 'join', '@ch1', '@ch2']), {
    ok: true,
    sub: 'join',
    targets: only(2),
    channels: [
      { kind: 'username', value: 'ch1' },
      { kind: 'username', value: 'ch2' },
    ],
    mute: true,
  });
  assert.deepEqual(args.parseAccArgs(['all', 'join', '@ch1', '@ch2']).targets, ALL);
  const trailing = args.parseAccArgs(['join', '@ch1', '@ch2', 'https://t.me/+abc123', '1,3']);
  assert.equal(trailing.ok, true);
  assert.deepEqual(trailing.targets, only(1, 3));
  assert.deepEqual(trailing.channels.map((c) => c.kind), ['username', 'username', 'invite']);
  const commaSelector = args.parseAccArgs(['join', '@ch1', '@ch2', '1,2']);
  assert.equal(commaSelector.ok, true);
  assert.deepEqual(commaSelector.targets, only(1, 2));
  assert.equal(commaSelector.channels.length, 2);
  // links and @usernames are never account selectors
  assert.deepEqual(args.parseAccArgs(['join', '@ch1', 'https://t.me/ch2']).targets, ALL);
  // account target given both before and after the subcommand is rejected
  assert.equal(args.parseAccArgs(['2', 'join', '@ch1', '@ch2', '3']).ok, false);
});

test('parses .acc leave with targets and ranges', () => {
  assert.deepEqual(args.parseAccArgs(['leave', '@channel']), {
    ok: true,
    sub: 'leave',
    targets: ALL,
    target: { kind: 'username', value: 'channel' },
  });
  assert.deepEqual(args.parseAccArgs(['1-3', 'leave', 'https://t.me/MyChannel']), {
    ok: true,
    sub: 'leave',
    targets: only(1, 2, 3),
    target: { kind: 'username', value: 'MyChannel' },
  });
  assert.deepEqual(args.parseAccArgs(['leave', '@channel', '2,2,4']), {
    ok: true,
    sub: 'leave',
    targets: only(2, 4),
    target: { kind: 'username', value: 'channel' },
  });
});

test('parses .acc start with @bot and explicit referral code', () => {
  assert.deepEqual(args.parseAccArgs(['start', '@SomeBot']), {
    ok: true,
    sub: 'start',
    targets: ALL,
    bot: { kind: 'username', value: 'SomeBot' },
    startParam: '',
  });
  assert.deepEqual(args.parseAccArgs(['start', '@SomeBot', 'ref123']), {
    ok: true,
    sub: 'start',
    targets: ALL,
    bot: { kind: 'username', value: 'SomeBot' },
    startParam: 'ref123',
  });
  assert.deepEqual(args.parseAccArgs(['2', 'start', '@SomeBot', 'ref123']), {
    ok: true,
    sub: 'start',
    targets: only(2),
    bot: { kind: 'username', value: 'SomeBot' },
    startParam: 'ref123',
  });
  assert.deepEqual(args.parseAccArgs(['all', 'start', '@SomeBot', 'ref123']), {
    ok: true,
    sub: 'start',
    targets: ALL,
    bot: { kind: 'username', value: 'SomeBot' },
    startParam: 'ref123',
  });
});

test('parses .acc start with FULL bot links (?start= extracted automatically)', () => {
  assert.deepEqual(args.parseAccArgs(['start', 'https://t.me/SomeBot?start=ref123']), {
    ok: true,
    sub: 'start',
    targets: ALL,
    bot: { kind: 'username', value: 'SomeBot' },
    startParam: 'ref123',
  });
  assert.deepEqual(args.parseAccArgs(['start', 't.me/SomeBot?start=ref123']), {
    ok: true,
    sub: 'start',
    targets: ALL,
    bot: { kind: 'username', value: 'SomeBot' },
    startParam: 'ref123',
  });
  assert.deepEqual(args.parseAccArgs(['2', 'start', 'http://t.me/SomeBot?start=xyz']), {
    ok: true,
    sub: 'start',
    targets: only(2),
    bot: { kind: 'username', value: 'SomeBot' },
    startParam: 'xyz',
  });
  assert.deepEqual(args.parseAccArgs(['start', 'https://t.me/SomeBot']), {
    ok: true,
    sub: 'start',
    targets: ALL,
    bot: { kind: 'username', value: 'SomeBot' },
    startParam: '',
  });
});

test('parses .acc phone with @bot, full URL, single index, all and trailing target list', () => {
  assert.deepEqual(args.parseAccArgs(['phone', '@SomeBot']), {
    ok: true,
    sub: 'phone',
    targets: ALL,
    bot: { kind: 'username', value: 'SomeBot' },
  });
  assert.deepEqual(args.parseAccArgs(['phone', 'https://t.me/SomeBot']), {
    ok: true,
    sub: 'phone',
    targets: ALL,
    bot: { kind: 'username', value: 'SomeBot' },
  });
  assert.deepEqual(args.parseAccArgs(['2', 'phone', '@SomeBot']), {
    ok: true,
    sub: 'phone',
    targets: only(2),
    bot: { kind: 'username', value: 'SomeBot' },
  });
  assert.deepEqual(args.parseAccArgs(['all', 'phone', '@SomeBot']), {
    ok: true,
    sub: 'phone',
    targets: ALL,
    bot: { kind: 'username', value: 'SomeBot' },
  });
  assert.deepEqual(args.parseAccArgs(['phone', '@SomeBot', '1,2']), {
    ok: true,
    sub: 'phone',
    targets: only(1, 2),
    bot: { kind: 'username', value: 'SomeBot' },
  });
  assert.deepEqual(args.parseAccArgs(['phone', 't.me/SomeBot?start=ref123']), {
    ok: true,
    sub: 'phone',
    targets: ALL,
    bot: { kind: 'username', value: 'SomeBot' },
  });
});

test('parses .acc ping and .acc stats with targets in both positions', () => {
  assert.deepEqual(args.parseAccArgs(['2', 'ping']), { ok: true, sub: 'ping', targets: only(2) });
  assert.deepEqual(args.parseAccArgs(['ping', '2']), { ok: true, sub: 'ping', targets: only(2) });
  assert.deepEqual(args.parseAccArgs(['all', 'stats']), { ok: true, sub: 'stats', targets: ALL });
  assert.deepEqual(args.parseAccArgs(['stats']), { ok: true, sub: 'stats', targets: ALL });
  assert.deepEqual(args.parseAccArgs(['1,3', 'stats']), { ok: true, sub: 'stats', targets: only(1, 3) });
});

test('rejects invalid .acc invocations', () => {
  assert.equal(args.parseAccArgs([]).ok, false);
  assert.equal(args.parseAccArgs(['nope']).ok, false);
  assert.equal(args.parseAccArgs(['join']).ok, false);
  assert.equal(args.parseAccArgs(['leave']).ok, false);
  assert.equal(args.parseAccArgs(['start']).ok, false);
  assert.equal(args.parseAccArgs(['0', 'ping']).ok, false);
  assert.equal(args.parseAccArgs(['list', 'extra']).ok, false);
  assert.equal(args.parseAccArgs(['join', '@chan', 'https://example.com/nope']).ok, false);
  assert.equal(args.parseAccArgs(['join', '@chan', 'x']).ok, false);
  assert.equal(args.parseAccArgs(['2', '2', 'ping']).ok, false);
  assert.equal(args.parseAccArgs(['2', 'join', '@chan', '3']).ok, false); // target given twice
  assert.equal(args.parseAccArgs(['start', 'https://t.me/+AbC123xyz']).ok, false);
  assert.equal(args.parseAccArgs(['start', 'https://t.me/SomeBot?start=ref123', 'other']).ok, false);
  assert.equal(args.parseAccArgs(['start', '@SomeBot', 'ref', 'extra']).ok, false);
  assert.equal(args.parseAccArgs(['phone']).ok, false);
  assert.equal(args.parseAccArgs(['phone', 't.me/+AbC123xyz']).ok, false);
  assert.equal(args.parseAccArgs(['2', 'phone', '@SomeBot', '3']).ok, false);
  assert.equal(args.parseAccArgs(['phone', '@SomeBot', '1,2', 'extra']).ok, false);
});

// ---------------------------------------------------------------------------
// .acc join auto-mute helpers
// ---------------------------------------------------------------------------

section('.acc join auto-mute helpers');

test('muteSettings mutes forever (same pattern as .muteall) and channelLabel formats targets', () => {
  assert.equal(MUTE_FOREVER, 2147483647);
  const settings = muteSettings();
  assert.equal(settings.muteUntil, 2147483647);
  assert.equal(settings.silent, true);
  assert.equal(settings.showPreviews, false);
  assert.equal(channelLabel({ kind: 'username', value: 'ch1' }), '@ch1');
  assert.equal(channelLabel({ kind: 'invite', value: 'AbC123' }), '+AbC123');
});

// ---------------------------------------------------------------------------
// Phone formatting (used by .acc phone contact media)
// ---------------------------------------------------------------------------

section('.acc phone contact formatting');

test('formatPhoneNumber normalizes raw digits and spaced numbers to +E.164', () => {
  assert.equal(formatPhoneNumber('989114902134'), '+989114902134');
  assert.equal(formatPhoneNumber('+98 911 490 2134'), '+989114902134');
  assert.equal(formatPhoneNumber('  '), '');
  assert.equal(formatPhoneNumber('abc'), '');
});

// ---------------------------------------------------------------------------
// Target account selection
// ---------------------------------------------------------------------------

section('Target account selection');

const fakeAccounts = [
  { index: 1, envName: 'STRING_SESSION', status: 'connected', client: {} },
  { index: 2, envName: 'STRING_SESSION_2', status: 'connected', client: {} },
  { index: 3, envName: 'STRING_SESSION_3', status: 'error', client: null, error: 'SESSION_REVOKED' },
  { index: 4, envName: 'STRING_SESSION_4', status: 'pending', client: null, error: null },
];

test('selectTargetAccounts(all) returns connected accounts and lists problems', () => {
  const result = selectTargetAccounts(fakeAccounts, { all: true, indexes: [] });
  assert.deepEqual(result.accounts.map((a) => a.index), [1, 2]);
  assert.deepEqual(result.problems.map((p) => p.index), [3, 4]);
  assert.equal(result.problems[0].error, 'SESSION_REVOKED');
});

test('selectTargetAccounts(indexes) picks requested ones and reports missing/not-connected', () => {
  const result = selectTargetAccounts(fakeAccounts, { all: false, indexes: [2, 3, 9] });
  assert.deepEqual(result.accounts.map((a) => a.index), [2]);
  assert.deepEqual(result.problems.map((p) => p.index), [3, 9]);
  assert.equal(result.problems[1].status, 'missing');
});

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

console.log('');
if (failures.length === 0) {
  console.log(`✅ همهٔ ${passed} تست acc موفق بودند.`);
  process.exit(0);
} else {
  console.error(`❌ ${failures.length} تست ناموفق از ${passed + failures.length} تست:`);
  for (const failure of failures) console.error(`   - ${failure.name}`);
  process.exit(1);
}
