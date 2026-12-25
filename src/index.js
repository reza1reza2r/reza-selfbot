'use strict';

const { loadConfig, validateConfig } = require('./config');
const { createClient } = require('./client');
const { registerCommands } = require('./commands');
const { startHealthServer } = require('./health');
const { formatDuration } = require('./lib/format');
const logger = require('./logger');

async function main() {
  const config = loadConfig();
  const problems = validateConfig(config);

  if (problems.length > 0) {
    console.error('\n⛔️ تنظیمات ناقص است:');
    for (const problem of problems) console.error('   • ' + problem);
    console.error('\nفایل .env.example را به .env کپی کن و مقادیر را کامل کن.\n');
    process.exit(1);
  }

  const client = createClient(config);

  let healthServer = null;
  if (config.enableHealthServer) {
    healthServer = startHealthServer({
      port: config.port,
      getStatus: () => ({
        connected: Boolean(client.connected),
        uptimeSeconds: Math.floor(process.uptime()),
      }),
    });
  }

  let shuttingDown = false;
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
      await client.destroy();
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

  logger.info('در حال اتصال به تلگرام...');
  await client.connect();

  const authorized = await client.checkAuthorization();
  if (!authorized) {
    logger.error('STRING_SESSION معتبر نیست یا منقضی شده است. دوباره `npm run login` را اجرا کن.');
    try {
      await client.destroy();
    } catch {
      // ignore
    }
    process.exit(1);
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
  if (/session/i.test(message)) {
    logger.error('اگر STRING_SESSION خراب است، دوباره `npm run login` را اجرا کن.');
  }
  process.exit(1);
});
