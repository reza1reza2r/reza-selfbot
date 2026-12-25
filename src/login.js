'use strict';

/**
 * Interactive login helper: `npm run login`
 * Asks for API_ID, API_HASH, phone number, login code and (if enabled)
 * the 2FA password, then prints the STRING_SESSION to paste into .env.
 */

const readline = require('node:readline');
const { TelegramClient } = require('telegram');
const { StringSession } = require('telegram/sessions');

function createPrompter() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  });

  return {
    ask(question) {
      return new Promise((resolve) => {
        rl.question(question, (answer) => resolve(String(answer).trim()));
      });
    },

    /** Like ask(), but typed characters are not echoed (for passwords). */
    askHidden(question) {
      return new Promise((resolve) => {
        process.stdout.write(question);
        const original = rl._writeToOutput;
        rl._writeToOutput = function writeMasked(str) {
          if (str === '\r\n' || str === '\n' || str === '\r') {
            original.call(rl, '\n');
          }
          // Swallow all other characters so the secret is never echoed.
        };
        rl.question('', (answer) => {
          rl._writeToOutput = original;
          resolve(String(answer));
        });
      });
    },

    close() {
      rl.close();
    },
  };
}

function line() {
  return '='.repeat(72);
}

async function main() {
  const prompter = createPrompter();
  let client = null;

  try {
    console.log('🔐 ورود به تلگرام — ساخت STRING_SESSION برای reza-selfbot\n');
    console.log('مقادیر فقط در همین ترمینال استفاده می‌شوند و جایی ذخیره/ارسال نمی‌شوند.\n');

    const apiIdRaw = await prompter.ask('API_ID (از my.telegram.org): ');
    const apiId = Number.parseInt(apiIdRaw, 10);
    if (!Number.isInteger(apiId) || apiId <= 0) {
      throw new Error('API_ID باید یک عدد صحیح مثبت باشد.');
    }

    const apiHash = (await prompter.ask('API_HASH: ')).trim();
    if (!apiHash) {
      throw new Error('API_HASH نمی‌تواند خالی باشد.');
    }

    client = new TelegramClient(new StringSession(''), apiId, apiHash, {
      connectionRetries: 5,
      retryDelay: 2000,
      floodSleepThreshold: 0,
    });

    let errorCount = 0;

    await client.start({
      phoneNumber: async () => {
        const phone = await prompter.ask('شماره تلفن با کد کشور (مثل +989121234567): ');
        if (!phone) throw new Error('شماره تلفن خالی است.');
        return phone;
      },
      phoneCode: async () => {
        const code = await prompter.ask('کد ورودی که تلگرام فرستاده: ');
        return code.replace(/\s+/g, '');
      },
      password: async (hint) => {
        console.log('');
        if (hint) console.log(`راهنمای رمز دومرحله‌ای: ${hint}`);
        const password = await prompter.askHidden('رمز تأیید دو مرحله‌ای (2FA): ');
        return password;
      },
      onError: async (err) => {
        errorCount += 1;
        const message = (err && (err.errorMessage || err.message)) || String(err);
        console.error(`\n⚠️ خطا: ${message}`);
        if (errorCount >= 4) {
          console.error('تعداد تلاش‌ها زیاد شد؛ خروج.');
          return true; // stop the auth flow
        }
        return false; // let GramJS ask again
      },
    });

    const me = await client.getMe();
    const sessionString = client.session.save();

    const displayName = [me.firstName, me.lastName].filter(Boolean).join(' ').trim() || 'کاربر';
    const username = me.username ? ` (@${me.username})` : '';

    console.log(`\n✅ ورود موفق: ${displayName}${username}`);
    console.log('\n' + line());
    console.log('STRING_SESSION=' + sessionString);
    console.log(line());
    console.log('\n👆 این خط را کپی کن و در فایل .env یا متغیرهای محیطی سرور (مثل Wispbyte/Freesrv) بگذار.');
    console.log('   نمونهٔ فایل .env:  STRING_SESSION=<مقدار بالا>');
    console.log('\n⚠️ هشدار امنیتی: STRING_SESSION مثل رمز عبور حساب تلگرام است.');
    console.log('   آن را در چت، اسکرین‌شات، ریپوی گیت‌هاب یا جای عمومی نگذار.');
    console.log('   اگر لو رفت، از تلگرام → Settings → Devices آن نشست را Terminate کن.\n');
  } catch (err) {
    const message = (err && (err.errorMessage || err.message)) || String(err);
    console.error(`\n❌ ورود ناموفق بود: ${message}`);
    process.exitCode = 1;
  } finally {
    try {
      if (client) await client.disconnect();
    } catch {
      // ignore
    }
    prompter.close();
  }
}

main();
