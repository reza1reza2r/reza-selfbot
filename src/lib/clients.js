'use strict';

/**
 * Multi-account client pool.
 *
 * Account #1 (STRING_SESSION) is the primary controller: it runs the Saved
 * Messages command listener and answers all replies. Extra accounts
 * (STRING_SESSION_2..20 / EXTRA_SESSIONS) only execute commands sent from
 * account #1's Saved Messages.
 *
 * Extra accounts connect in isolation: a bad/expired/flood-limited extra
 * session is logged and marked `status: 'error'` without throwing or touching
 * account #1, so the container stays up and `/login` is NOT reopened for it.
 */

const { createClient } = require('../client');
const defaultLogger = require('../logger');
const { shortError } = require('./format');

const STATUS = Object.freeze({
  PENDING: 'pending',
  CONNECTING: 'connecting',
  CONNECTED: 'connected',
  ERROR: 'error',
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function describeMe(me) {
  if (!me) return '';
  const name = [me.firstName, me.lastName].filter(Boolean).join(' ').trim();
  const handle = me.username ? `@${me.username}` : '';
  const who = [name, handle].filter(Boolean).join(' ');
  return who ? `${who} (id: ${me.id})` : `id: ${me.id}`;
}

function createClientPool(config, options = {}) {
  const logger = options.logger || defaultLogger;
  const createClientFn = options.createClient || createClient;

  const source =
    Array.isArray(config.sessions) && config.sessions.length > 0
      ? config.sessions
      : config.stringSession
        ? [{ index: 1, envName: 'STRING_SESSION', label: 'اکانت اصلی', session: config.stringSession }]
        : [];

  const sessions = new Map();
  const accounts = source.map((entry, i) => {
    const index = Number.isInteger(entry.index) && entry.index > 0 ? entry.index : i + 1;
    sessions.set(index, entry.session);
    return {
      index,
      label: entry.label || entry.envName || `اکانت ${index}`,
      envName: entry.envName || `STRING_SESSION_${index}`,
      isPrimary: index === 1,
      client: null,
      me: null,
      status: STATUS.PENDING,
      error: null,
    };
  });

  function getPrimary() {
    return accounts.find((a) => a.isPrimary) || accounts[0] || null;
  }

  function get(index) {
    const n = Number(index);
    return accounts.find((a) => a.index === n) || null;
  }

  function countTotal() {
    return accounts.length;
  }

  function isReady(account) {
    return Boolean(account && account.status === STATUS.CONNECTED && account.client);
  }

  function getConnected() {
    return accounts.filter(isReady);
  }

  function countConnected() {
    return getConnected().length;
  }

  async function connectAccount(account) {
    if (!account) throw new Error('اکانت پیدا نشد');
    const session = sessions.get(account.index);
    account.status = STATUS.CONNECTING;
    account.error = null;

    try {
      if (!session) {
        const err = new Error('SESSION_EMPTY: نشست این اکانت خالی است');
        err.errorMessage = 'SESSION_EMPTY';
        throw err;
      }

      const client = createClientFn(config, session);
      account.client = client;
      await client.connect();

      const authorized = await client.checkAuthorization();
      if (!authorized) {
        const err = new Error('AUTH_KEY_UNREGISTERED');
        err.errorMessage = 'AUTH_KEY_UNREGISTERED';
        throw err;
      }

      const me = await client.getMe();
      account.me = me;
      account.status = STATUS.CONNECTED;
      account.error = null;
      return account;
    } catch (err) {
      account.status = STATUS.ERROR;
      account.error = shortError(err);
      account.me = null;
      if (account.client) {
        try {
          await account.client.destroy();
        } catch {
          // ignore cleanup failures
        }
        account.client = null;
      }
      throw err;
    }
  }

  /**
   * Connect account #1. Errors propagate to index.js so it can reopen the
   * `/login` wizard exactly like the single-account version did.
   */
  async function connectPrimary() {
    const primary = getPrimary();
    if (!primary) throw new Error('STRING_SESSION تنظیم نشده است');
    return connectAccount(primary);
  }

  /**
   * Connect all extra accounts one by one with per-account try/catch.
   * Never throws: failures only mark that account as `error`.
   */
  async function connectExtras({ delayMs = 0 } = {}) {
    const results = [];
    const extras = accounts.filter((a) => !a.isPrimary);

    for (let i = 0; i < extras.length; i += 1) {
      const account = extras[i];
      if (delayMs > 0 && i > 0) await sleep(delayMs);
      try {
        await connectAccount(account);
        logger.info(`اکانت #${account.index} (${account.envName}) وصل شد — ${describeMe(account.me)}.`);
        results.push({ index: account.index, ok: true });
      } catch (err) {
        logger.warn(
          `اکانت #${account.index} (${account.envName}) وصل نشد: ${account.error || shortError(err)}`,
        );
        results.push({ index: account.index, ok: false, error: account.error || shortError(err) });
      }
    }

    return results;
  }

  async function destroyAll() {
    for (const account of accounts) {
      if (!account.client) continue;
      try {
        await account.client.destroy();
      } catch {
        // ignore cleanup failures
      }
      account.client = null;
      account.me = null;
      account.status = STATUS.PENDING;
      account.error = null;
    }
  }

  return {
    accounts,
    getPrimary,
    get,
    countTotal,
    countConnected,
    getConnected,
    isReady,
    connectAccount,
    connectPrimary,
    connectExtras,
    destroyAll,
  };
}

/**
 * Pick the accounts targeted by an `.acc` target spec.
 * Connected accounts are returned in order; every requested account that is
 * missing or not connected is reported in `problems` instead of throwing.
 */
function selectTargetAccounts(accounts, spec) {
  const list = Array.isArray(accounts) ? accounts : [];
  const ready = (a) => Boolean(a && a.status === STATUS.CONNECTED && a.client);
  const toProblem = (account) => ({
    index: account.index,
    envName: account.envName,
    status: account.status,
    error: account.error || null,
  });

  if (!spec || spec.all) {
    return {
      accounts: list.filter(ready),
      problems: list.filter((a) => !ready(a)).map(toProblem),
    };
  }

  const picked = [];
  const problems = [];
  for (const index of spec.indexes || []) {
    const account = list.find((a) => a.index === index);
    if (!account) {
      problems.push({ index, envName: null, status: 'missing', error: 'اکانتی با این شماره وجود ندارد' });
    } else if (!ready(account)) {
      problems.push(toProblem(account));
    } else {
      picked.push(account);
    }
  }
  return { accounts: picked, problems };
}

module.exports = { STATUS, createClientPool, selectTargetAccounts, describeMe };
