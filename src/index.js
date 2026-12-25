'use strict';

const { loadConfig, validateConfig } = require('./config');
const { createClient } = require('./client');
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

  // Web login is only reachable while setup is incomplete (or the configured
  // session turns out to be unauthorized at startup).
  const setupState = { active: setupMode };
  const webLogin = createWebLogin({
    env: process.env,
    isSetupActive: () => setupState.active,
  });

  let healthServer = null;
  let client = null;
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
      if (client) await client.destroy();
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
    ensureHttpServer(() => ({
      connected: false,
      setupMode: true,
      uptimeSeconds: Math.floor(process.uptime()),
    }));
    logger.info(`رابط وب راه‌اندازی فعال است: http://0.0.0.0:${config.port}/login (و /)`);
    logger.info('بعد از ورود، مقادیر API_ID، API_HASH و STRING_SESSION را در Railway → Variables بگذار و Redeploy کن.');
    return;
  }

  // -------------------------------------------------------------------------
  // Normal mode: all credentials present → run the self-bot, /login = 404.
  // -------------------------------------------------------------------------
  setupState.active = false;
  client = createClient(config);

  if (config.enableHealthServer) {
    ensureHttpServer(() => ({
      connected: Boolean(client.connected),
      setupMode: false,
      uptimeSeconds: Math.floor(process.uptime()),
    }));
  }

  logger.info('در حال اتصال به تلگرام...');
  await client.connect();

  const authorized = await client.checkAuthorization();
  if (!authorized) {
    logger.error(
      'STRING_SESSION معتبر نیست یا منقضی شده است؛ به‌جای خروج، رابط وب راه‌اندازی فعال شد تا نشست جدید بسازی: /login',
    );
    try {
      await client.destroy();
    } catch {
      // ignore
    }
    client = null;
    setupState.active = true;
    ensureHttpServer(() => ({
      connected: false,
      setupMode: true,
      uptimeSeconds: Math.floor(process.uptime()),
    }));
    logger.info(`رابط وب راه‌اندازی فعال است: http://0.0.0.0:${config.port}/login (و /)`);
    return;
  }

  const me = await client.getMe();
  logger.info(
    `متصل شد به عنوان ${me.firstName || ''} ${me.lastName || ''}`.trim() +
      (me.username ? ` (@${me.username})` : '') +
      ` — id: ${me.id}`,
  );
  logger.info(`پیشوند دستور: ${config.cmdPrefix} | فاصلهٔ هر عمل: ${config.actionDelayMs}ms`);
  logger.info(`از Saved Messages خودت دستور بفرست. راهنما: ${config.cmdPrefix}help`);

  registerCommands(client, config, { ownerId: me.id });
  logger.info(`ربات آماده است. آپ‌تایم: ${formatDuration(process.uptime())}`);
}

main().catch((err) => {
  const message = (err && err.message) || String(err);
  logger.error('راه‌اندازی ناموفق بود:', message);
  if (/session|AUTH_KEY_DUPLICATED|AUTH_KEY_UNREGISTERED|SESSION_REVOKED|SESSION_EXPIRED/i.test(message)) {
    logger.error('STRING_SESSION باطل/تکراری شده است؛ رابط /login فعال می‌شود تا نشست جدید بسازی.');
    try {
      if (client) {
        client.destroy().catch(() => {});
        client = null;
      }
    } catch {
      // ignore
    }
    setupState.active = true;
    setupState.warning = /AUTH_KEY_DUPLICATED/i.test(message)
      ? 'نشست قبلی به‌خاطر اتصال هم‌زمان دو کانتینر (AUTH_KEY_DUPLICATED) باطل شد. یک بار دیگر وارد شو و STRING_SESSION جدید را در Railway Variables بگذار.'
      : 'STRING_SESSION قبلی نامعتبر یا منقضی شده است. یک بار دیگر وارد شو و STRING_SESSION جدید را در Railway Variables بگذار.';
    ensureHttpServer(() => ({
      connected: false,
      setupMode: true,
      uptimeSeconds: Math.floor(process.uptime()),
    }));
    logger.info(`رابط وب راه‌اندازی فعال است: http://0.0.0.0:${config.port}/login (و /)`);
    return;
  }
  process.exit(1);
});
