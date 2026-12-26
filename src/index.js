'use strict';

const { loadConfig, validateConfig } = require('./config');
const { createClientPool, STATUS } = require('./lib/clients');
const { registerCommands } = require('./commands');
const { startHealthServer } = require('./health');
const { createWebLogin, isSessionFormatValid } = require('./webLogin');
const { formatDuration } = require('./lib/format');
const logger = require('./logger');

async function main() {
  const config = loadConfig();
  const problems = validateConfig(config);
  const sessionOk = isSessionFormatValid(config.stringSession);
  const setupMode = problems.length > 0 || !sessionOk;

  // Web login is reachable while setup is incomplete (or the configured
  // primary session turns out to be unauthorized at startup). When the bot is
  // already connected it stays 404 unless ENABLE_LOGIN=true — that lets Reza
  // generate a STRING_SESSION_2 from the browser without touching account #1.
  const setupState = { active: setupMode };
  const webLogin = createWebLogin({
    env: process.env,
    isSetupActive: () => setupState.active,
    isLoginEnabled: () => Boolean(config.enableLogin),
  });

  let healthServer = null;
  let pool = null;
  let shuttingDown = false;

  function ensureHttpServer(getStatus) {
    if (healthServer) return healthServer;
    healthServer = startHealthServer({
      port: config.port,
      route: (req, res, urlPath) => webLogin.handle(req, res, urlPath),
      getStatus,
    });
    return healthServer;
  }

  function setupStatus() {
    return {
      connected: false,
      setupMode: true,
      accountsTotal: config.sessions.length,
      accountsConnected: 0,
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }

  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`سیگنال ${signal} دریافت شد؛ در حال خاموش شدن تمیز...`);
    try {
      if (healthServer) healthServer.close();
    } catch {
      // ignore
    }
    try {
      await webLogin.closeAll();
    } catch {
      // ignore
    }
    try {
      if (pool) await pool.destroyAll();
    } catch {
      // ignore
    }
    process.exit(0);
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('uncaughtException', (err) => {
    logger.error('uncaughtException:', err);
  });
  process.on('unhandledRejection', (err) => {
    logger.error('unhandledRejection:', err);
  });

  // -------------------------------------------------------------------------
  // Setup mode: missing/invalid env vars → serve the web login wizard
  // instead of crash-looping on Railway.
  // -------------------------------------------------------------------------
  if (setupMode) {
    logger.warn('\n⛔️ تنظیمات ناقص است؛ برنامه بسته نمی‌شود و رابط وب راه‌اندازی فعال می‌شود:');
    if (problems.length > 0) {
      for (const problem of problems) logger.warn('   • ' + problem);
    } else {
      logger.warn('   • STRING_SESSION نامعتبر یا ناقص است.');
    }
    ensureHttpServer(setupStatus);
    logger.info(`رابط وب راه‌اندازی فعال است: http://0.0.0.0:${config.port}/login (و /)`);
    logger.info('بعد از ورود، مقادیر API_ID، API_HASH و STRING_SESSION را در Railway → Variables بگذار و Redeploy کن.');
    logger.info(
      'برای اکانت‌های اضافه: STRING_SESSION_2 … STRING_SESSION_20 (یا ENABLE_LOGIN=true برای ساخت نشست در /login).',
    );
    return;
  }

  // -------------------------------------------------------------------------
  // Normal mode: all credentials present → run the self-bot, /login = 404
  // (unless ENABLE_LOGIN=true, then /login stays open to add extra accounts).
  // -------------------------------------------------------------------------
  setupState.active = false;
  pool = createClientPool(config);
  const primary = pool.getPrimary();

  if (config.enableHealthServer || config.enableLogin) {
    ensureHttpServer(() => {
      const connected = Boolean(
        !setupState.active &&
          primary &&
          primary.status === STATUS.CONNECTED &&
          primary.client &&
          primary.client.connected,
      );
      return {
        connected,
        setupMode: Boolean(setupState.active),
        accountsTotal: pool ? pool.countTotal() : config.sessions.length,
        accountsConnected: pool ? pool.countConnected() : 0,
        uptimeSeconds: Math.floor(process.uptime()),
      };
    });
  }

  async function fallbackToSetupMode() {
    try {
      if (pool) await pool.destroyAll();
    } catch {
      // ignore
    }
    pool = null;
    setupState.active = true;
    ensureHttpServer(setupStatus);
    logger.info(`رابط وب راه‌اندازی فعال است: http://0.0.0.0:${config.port}/login (و /)`);
  }

  logger.info('در حال اتصال به تلگرام...');
  try {
    await pool.connectPrimary();
  } catch (err) {
    const message = (err && err.message) || String(err);
    logger.error('راه‌اندازی ناموفق بود:', message);
    if (/AUTH_KEY_UNREGISTERED/i.test(message)) {
      logger.error(
        'STRING_SESSION معتبر نیست یا منقضی شده است؛ به‌جای خروج، رابط وب راه‌اندازی فعال شد تا نشست جدید بسازی: /login',
      );
      await fallbackToSetupMode();
      return;
    }
    if (/session|AUTH_KEY_DUPLICATED|SESSION_REVOKED|SESSION_EXPIRED/i.test(message)) {
      logger.error('STRING_SESSION باطل/تکراری شده است؛ رابط /login فعال می‌شود تا نشست جدید بسازی.');
      await fallbackToSetupMode();
      return;
    }
    throw err;
  }

  const me = primary.me;
  logger.info(
    `متصل شد به عنوان ${me.firstName || ''} ${me.lastName || ''}`.trim() +
      (me.username ? ` (@${me.username})` : '') +
      ` — id: ${me.id}`,
  );
  logger.info(
    `پیشوند دستور: ${config.cmdPrefix} | فاصلهٔ هر عمل: ${config.actionDelayMs}ms | فاصلهٔ بین اکانت‌ها: ${config.multiActionDelayMs}ms`,
  );
  if (pool.countTotal() > 1) {
    logger.info(`${pool.countTotal() - 1} اکانت اضافه پیکربندی شده — اتصال در پس‌زمینه انجام می‌شود.`);
  }
  if (config.enableLogin) {
    logger.info('ENABLE_LOGIN=true است؛ صفحهٔ /login برای ساخت نشست اکانت جدید باز است.');
  }
  logger.info(`از Saved Messages خودت دستور بفرست. راهنما: ${config.cmdPrefix}help`);

  registerCommands(primary.client, config, { ownerId: me.id, pool });
  logger.info(`ربات آماده است. آپ‌تایم: ${formatDuration(process.uptime())}`);

  // Extra accounts connect one by one in the background: a broken extra session
  // only marks that account as `error` and never disturbs account #1.
  if (pool.countTotal() > 1) {
    pool
      .connectExtras({ delayMs: 1000 })
      .then((results) => {
        const okCount = results.filter((r) => r.ok).length;
        logger.info(`اتصال اکانت‌های اضافه تمام شد: ${okCount}/${results.length} متصل.`);
      })
      .catch((err) => logger.error('خطا در اتصال اکانت‌های اضافه:', (err && err.message) || err));
  }
}

main().catch((err) => {
  const message = (err && err.message) || String(err);
  logger.error('راه‌اندازی ناموفق بود:', message);
  process.exit(1);
});
