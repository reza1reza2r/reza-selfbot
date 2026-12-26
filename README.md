# 🤖 reza-selfbot

سلف‌بات سبک و امن تلگرام (Userbot) با **Node.js** و **GramJS (`telegram`)** — برای پاک‌سازی ربات‌های تبلیغاتی بدون تیک‌آبی، ترک کانال‌های اضافه، بی‌صدا کردن گروهی و ذخیرهٔ سریع در Saved Messages.

- فقط دستورهای **خودت** را اجرا می‌کند (`out === true` و فرستنده = خودت)
- پیش‌فرض همهٔ دستورهای مخرب **`dry` (پیش‌نمایش بدون تغییر)** است
- چت شخصی انسان‌ها، ربات‌های تیک‌آبی، چت‌های سنجاق‌شده و کانال/گروه‌هایی که مالک یا ادمینشان هستی **هرگز** دست نمی‌خورند
- فاصلهٔ زمانی بین هر عمل (`ACTION_DELAY_MS`) + مدیریت خودکار `FLOOD_WAIT` با سقف امن
- سرور سلامت HTTP برای زنده ماندن روی هاست‌های Node.js (Wispbyte / Freesrv)

---

## ⚡️ راه‌اندازی سریع (۵ مرحله)

### ۱) گرفتن `API_ID` و `API_HASH`
1. برو به [my.telegram.org](https://my.telegram.org) و با شمارهٔ تلگرامت وارد شو.
2. روی **API development tools** بزن.
3. یک اپ بساز (اسم و پلتفرم دلخواه؛ مثلاً `reza-selfbot` / `Desktop`).
4. مقدار **`api_id`** و **`api_hash`** را بردار.

### ۲) کلون و نصب
```bash
git clone https://github.com/reza1reza2r/reza-selfbot.git
cd reza-selfbot
npm install
```
> نیاز به **Node.js 18 یا بالاتر** دارد.

### ۳) ساخت `STRING_SESSION`
```bash
npm run login
```
به ترتیب می‌پرسد: `API_ID` → `API_HASH` → شماره تلفن (با کد کشور، مثل `+98912...`) → کد ورودی تلگرام → رمز دومرحله‌ای (اگر فعال باشد).
در پایان یک خط مثل زیر چاپ می‌شود؛ آن را کپی کن:
```
STRING_SESSION=1BQANOTEuMTA4LjU2LjE...
```

### 🌐 روش وب روی Railway (بدون ترمینال)
اگر روی **Railway** دیپلوی می‌کنی و به ترمینال دسترسی نداری، می‌توانی `STRING_SESSION` را از مرورگر گوشی بسازی:
1. ریپو را در Railway دیپلوی کن؛ لازم نیست همهٔ متغیرها از اول کامل باشند (می‌توانی فقط `API_ID` و `API_HASH` را بگذاری یا هیچ‌کدام).
2. اگر `API_ID`، `API_HASH` یا `STRING_SESSION` ناقص/نامعتبر باشد، برنامه دیگر Crash نمی‌کند؛ سرور HTTP روی `PORT` بالا می‌ماند و رابط وب راه‌اندازی روی `/` و `/login` فعال می‌شود.
3. دامنهٔ Railway را در مرورگر باز کن (مثلاً `https://<your-app>.up.railway.app/login`): `API_ID` و `API_HASH` و شمارهٔ تلگرام → کد ورود → رمز دومرحله‌ای (اگر داری).
4. دکمهٔ **کپی** را بزن و `STRING_SESSION` را در Railway → **Variables** بگذار (همراه با `API_ID` و `API_HASH` اگر از قبل نبودند) و **Redeploy** کن.
5. بعد از کامل شدن متغیرها، ربات به‌صورت معمولی به تلگرام وصل می‌شود و `/login` برای امنیت **غیرفعال (404)** می‌شود.
> نشست ورود موقت حدود ۱۰ دقیقه در حافظه معتبر است و بعد از آن خودکار بسته می‌شود. `API_HASH`، کد ورود، رمز 2FA و `STRING_SESSION` هرگز در لاگ‌ها ثبت نمی‌شوند.

### 👥 افزودن اکانت‌های بیشتر (کنترل چنداکانتی)
اکانت شمارهٔ ۱ همان `STRING_SESSION` فعلی است و **کنترلر** می‌ماند: دستورها را از Saved Messages همین اکانت می‌فرستی و اکانت‌های متصل آن را اجرا می‌کنند. هر اکانت اضافه یک `STRING_SESSION` جداگانه دارد که با همان `API_ID` و `API_HASH` مشترک کار می‌کند.

**روش ۱ — وب روی Railway (بدون ترمینال):**
1. در Railway → Variables مقدار `ENABLE_LOGIN` را `true` بگذار و Redeploy کن (این کار نشست فعلی ربات را عوض نمی‌کند).
2. آدرس `https://<your-app>.up.railway.app/login` را باز کن (`/` همچنان پاسخ سلامت را می‌دهد).
3. با **اکانت جدید** (شماره، کد ورود، رمز دومرحله‌ای اگر دارد) وارد شو.
4. `STRING_SESSION` نمایش‌داده‌شده را در یک متغیر جدید به اسم `STRING_SESSION_2` بگذار. اکانت بعدی: `STRING_SESSION_3`، ... تا `STRING_SESSION_20`.
5. مقدار `STRING_SESSION` اصلی را **عوض نکن**. `ENABLE_LOGIN` را دوباره `false` کن (بهتر است) و Redeploy بزن.

**روش ۲ — ترمینال:** روی سیستم خودت `npm run login` را اجرا کن و خروجی را در `STRING_SESSION_2` (و به همین ترتیب `STRING_SESSION_3` …) بگذار.

**روش ۳ — `EXTRA_SESSIONS`:** چند نشست را جداشده با کاما یا خط جدید در متغیر `EXTRA_SESSIONS` بگذار.

نکات چنداکانتی:
- نشست‌های تکراری به‌طور خودکار نادیده گرفته می‌شوند تا خطای `AUTH_KEY_DUPLICATED` پیش نیاید. برای اکانت اضافه همیشه یک نشست تازه بساز (اگر دوباره با همان اکانت اصلی وارد شوی، تلگرام یک نشست جدید جدا می‌سازد که مشکلی ندارد؛ ولی همان رشتهٔ `STRING_SESSION` اصلی را دوباره در `STRING_SESSION_2` نگذار).
- اگر اتصال یکی از اکانت‌های اضافه شکست بخورد (نشست منقضی/باطل)، فقط همان اکانت در `.acc list` با ❌ و علت خطا نشان داده می‌شود؛ ربات و اکانت #1 سالم می‌مانند و `/login` هم بی‌دلیل باز نمی‌شود.
- یک `STRING_SESSION` را هم‌زمان در دو سرور/کانتینر روشن نکن.
- بین اجرای دستور روی اکانت‌ها `MULTI_ACTION_DELAY_MS` (پیش‌فرض ۲۲۰۰ میلی‌ثانیه) فاصله می‌افتد و `FLOOD_WAIT` هر اکانت جداگانه مدیریت می‌شود؛ با `.stop` می‌شود بقیهٔ اکانت‌ها را لغو کرد.

### ۴) فایل `.env`
```bash
cp .env.example .env
```
بعد `.env` را باز کن و مقادیر را بگذار:
```env
API_ID=1234567
API_HASH=0123456789abcdef0123456789abcdef
STRING_SESSION=مقداری-که-گرفتی
CMD_PREFIX=.
ACTION_DELAY_MS=1200
PORT=3000
ENABLE_HEALTH_SERVER=true
```

### ۵) اجرا
```bash
npm start
```
در تلگرام برو به **Saved Messages** و بفرست:
```
.help
```

---

## ⚙️ متغیرهای محیطی

| متغیر | پیش‌فرض | توضیح |
|---|---|---|
| `API_ID` | — | از my.telegram.org (اجباری) |
| `API_HASH` | — | از my.telegram.org (اجباری) |
| `STRING_SESSION` | — | خروجی `npm run login` (اجباری — مثل رمز عبور است!) و اکانت #1 / کنترلر |
| `STRING_SESSION_2` … `STRING_SESSION_20` | — | اختیاری: نشست اکانت‌های اضافه برای کنترل چنداکانتی |
| `EXTRA_SESSIONS` | — | اختیاری: چند `STRING_SESSION` جداشده با کاما یا خط جدید |
| `CMD_PREFIX` | `.` | پیشوند دستورها |
| `ACTION_DELAY_MS` | `450` | فاصلهٔ بین هر عمل (میلی‌ثانیه) برای جلوگیری از FloodWait |
| `MULTI_ACTION_DELAY_MS` | `2200` | فاصلهٔ بین اکانت‌ها در عملیات چنداکانتی مثل `.acc all join` (میلی‌ثانیه) |
| `ENABLE_LOGIN` | `false` | اختیاری: وقتی ربات وصل است، `/login` را برای ساخت نشست اکانت جدید باز نگه دار |
| `PORT` | `3000` | پورت سرور سلامت HTTP |
| `ENABLE_HEALTH_SERVER` | `true` | روشن/خاموش کردن سرور سلامت |
| `MAX_FLOOD_WAIT_SECONDS` | `300` | اختیاری: سقف انتظار در صورت FLOOD_WAIT (ثانیه) |
| `MAX_FLOOD_RETRIES` | `3` | اختیاری: حداکثر تعداد تلاش مجدد بعد از FLOOD_WAIT |

---

## 📖 دستورها (فارسی)

همهٔ دستورها را **از Saved Messages خودت** (یا هر چتی که پیامت `out` باشد) بفرست.

| دستور | کار |
|---|---|
| `.help` | لیست دستورها و مثال‌ها |
| `.ping` | پونگ + آپ‌تایم + مصرف RAM |
| `.stats` | آمار زندهٔ گفتگوها: کل، ربات‌های بدون تیک‌آبی، ربات‌های تیک‌آبی، سنجاق‌شده‌ها، کانال‌ها، گروه‌ها، چت‌های شخصی |
| `.cleanbots [dry\|del\|block] [limit]` | پاک‌سازی ربات‌های بدون تیک‌آبی. پیش‌فرض **`dry`** (فقط پیش‌نمایش). `del` = حذف چت و تاریخچه. `block` = بلاک کردن + حذف. `limit` = حداکثر تعداد |
| `.cleanbots_unread <min> [dry\|del\|block] [limit]` | همان فیلترهای امن، فقط ربات‌هایی که حداقل `min` پیام نخوانده دارند |
| `.leavechannels [dry\|run]` | پیش‌فرض **`dry`**. `run` فقط کانال‌های پخش (نه گروه) غیرسنجاق و غیرمالک/ادمین را ترک می‌کند |
| `.muteall [bots\|channels\|dry]` | بی‌صدا کردن دائمی (forever): ربات‌های بدون تیک‌آبی غیرسنجاق، یا کانال‌های غیرسنجاق و غیرمالک/ادمین. پیش‌فرض **`dry`** |
| `.save` | روی یک پیام/مدیا **ریپلای** بزن و `.save` را بفرست → کپی تمیز آن در Saved Messages ذخیره می‌شود (اگر کپی ممکن نبود، فوروارد می‌شود) |
| `.acc list` | لیست و وضعیت اکانت‌های متصل/خطادار (`#1` = اکانت اصلی و کنترلر) |
| `.acc join <@channel\|لینک> [all\|1,2..]` | عضویت همهٔ اکانت‌ها (یا شماره‌های مشخص) در کانال/گروه؛ مقصد می‌تواند `@channel`، `https://t.me/channel`، `https://t.me/+INVITE` یا `t.me/joinchat/HASH` باشد |
| `.acc leave <@channel\|لینک> [all\|1,2..]` | خروج اکانت‌ها از کانال/گروه (اگر از قبل عضو نبودند، `ℹ️ از قبل عضو نبود`) |
| `.acc start <@bot\|لینک ربات> [کد]` | استارت ربات روی اکانت‌ها (با کد رفرال)؛ لینک کامل مثل `https://t.me/SomeBot?start=ref123` هم قبول است و کد `start` خودکار از لینک خوانده می‌شود |
| `.acc phone <@bot\|لینک ربات> [all\|1,2..]` | ارسال شمارهٔ تلفنِ خودِ اکانت به ربات (مخاطب/contact) — وقتی ربات دکمهٔ «ارسال شماره تلفن» را نشان می‌دهد؛ روی هر اکانت شمارهٔ همان اکانت ارسال می‌شود و جدا از `.acc start` است (هیچ‌وقت خودکار ارسال نمی‌شود) |
| `.acc <1\|2..\|all> ping` | تست اتصال و تأخیر اکانت(ها) |
| `.acc <1\|2..\|all> stats` | آمار فشردهٔ گفتگوهای اکانت(ها) |

### مثال‌ها
```
.stats
.cleanbots dry
.cleanbots del 50
.cleanbots block
.cleanbots_unread 3 dry
.cleanbots_unread 5 block 100
.leavechannels dry
.leavechannels run
.muteall dry
.muteall bots
.muteall channels
.acc list
.acc join @channel
.acc join https://t.me/+AbC123
.acc join t.me/joinchat/XyZ123
.acc 2 join @channel
.acc join @channel 1,3
.acc leave @channel
.acc all leave @channel
.acc start @SomeBot ref123
.acc start https://t.me/SomeBot?start=ref123
.acc 2 start @SomeBot ref123
.acc phone @SomeBot
.acc 2 phone @SomeBot
.acc all phone https://t.me/SomeBot
.acc phone @SomeBot 1,2
.acc all ping
.acc 2 stats
```

> در `.acc` می‌توانی شمارهٔ اکانت‌ها را قبل از زیردستور بنویسی (`.acc 2 join @channel`، `.acc all start @SomeBot ref123`) یا برای `join/leave/phone/ping/stats` بعد از آن (`.acc join @channel 2`). `all` یعنی همهٔ اکانت‌های متصل. اگر اکانتی در دسترس نباشد، با علتش (`❌ خطا`) گزارش می‌شود و بقیه ادامه می‌دهند.

### 🛡 فیلترهای امنیتی (همیشه فعال)
- **چت شخصی انسان‌ها**: فقط کاربرانی که `bot === true` باشند هدف هستند؛ چت شخصی انسان هرگز.
- **ربات‌های تیک‌آبی** (`verified: true`): هرگز.
- **چت‌های سنجاق‌شده** (`pinned: true`): هرگز.
- **کانال/گروه‌های مالک یا ادمین** (`creator: true` یا `adminRights`): هرگز (نه ترک، نه بی‌صدا، نه حذف).
- **گروه‌ها**: `.leavechannels` و `.muteall channels` فقط کانال پخش را هدف می‌گیرند، نه گروه‌ها.
- **کانال‌های تیک‌آبی** و **پیج‌های فورواردنشدنی (Forbidden)** هم محافظت می‌شوند.
- مورد ناشناخته = محافظت‌شده (fail-closed).

---

## 🏥 سرور سلامت (Health Check) و صفحهٔ ورود وب
- `GET /health` همیشه → پاسخ `200` با JSON:
```json
{ "status": "ok", "service": "reza-selfbot", "connected": true, "setupMode": false, "accountsTotal": 3, "accountsConnected": 2, "uptimeSeconds": 123, "timestamp": "..." }
```
- `accountsTotal` تعداد کل اکانت‌های تنظیم‌شده (`STRING_SESSION` + اکانت‌های اضافه) و `accountsConnected` تعداد اکانت‌هایی است که در حال حاضر وصل‌اند.
- وقتی `STRING_SESSION` وصل و معتبر باشد: `GET /` همان JSON سلامت را می‌دهد و `/login` → `404` — مگر اینکه `ENABLE_LOGIN=true` باشد؛ در آن حالت `/login` (فقط همین مسیر، نه `/`) برای ساخت نشست اکانت جدید باز می‌ماند و صفحه در حالت «افزودن اکانت» نمایش داده می‌شود و `STRING_SESSION` اصلی را دست نمی‌زند.
- وقتی تنظیمات ناقص/نامعتبر باشد (حالت `setupMode`): `GET /` و `GET /login` صفحهٔ وب ورود (HTML فارسی، تیره و موبایل‌پسند) را برمی‌گردانند و `GET /health` همچنان JSON با `"setupMode": true` است.
- APIهای ورود: `POST /api/login/start` (ارسال کد) و `POST /api/login/verify` (تأیید کد/رمز 2FA) — فقط در حالت `setupMode` فعال‌اند، بدنهٔ JSON حداکثر ۱۶KB، محدودیت نرخ ساده، و پیام‌های خطای فارسی برای `PHONE_CODE_INVALID`، `PHONE_CODE_EXPIRED`، `PASSWORD_HASH_INVALID`، `FLOOD_WAIT` و... .
- روی هاست‌هایی مثل **Wispbyte / Freesrv / Railway** کافی است متغیرهای محیطی (به‌خصوص `STRING_SESSION` و `PORT`) را بگذاری و دستور شروع را `npm start` قرار دهی.
- اگر هاست پورت را از متغیر `PORT` می‌دهد، همان را دست نزن.

---

## 🧪 تست و بررسی
```bash
node tests/filters.test.js   # تست واحد فیلترهای امنیتی، پارسر دستورها و کانفیگ
node tests/acc.test.js       # تست واحد چنداکانتی: نشست‌ها، لینک کانال/ربات و .acc
node --check src/index.js    # بررسی سینتکس (روی همهٔ فایل‌ها قابل اجراست)
```

---

## ⚠️ هشدارهای مهم (لطفاً بخوان)

### امنیت `STRING_SESSION`
- `STRING_SESSION` **مثل رمز عبور کامل حساب تلگرام** است. هر کس آن را داشته باشد می‌تواند به حساب تو دسترسی پیدا کند.
- آن را **هرگز** در چت، اسکرین‌شات، Issue، ریپوی عمومی، گیت‌هاب یا جای عمومی نگذار. فایل `.env` در `.gitignore` است.
- اگر لو رفت: تلگرام → **Settings → Devices** → آن نشست را **Terminate** کن و با `npm run login` نشست جدید بساز.

### قوانین تلگرام و FloodWait
- این پروژه یک **سلف‌بات (Userbot)** است؛ یعنی از حساب شخصی تو به‌صورت خودکار استفاده می‌کند. تلگرام برای خودکارسازی حساب کاربری محدودیت‌های خودش را دارد و در صورت استفادهٔ سنگین ممکن است محدودیت موقت یا مسدودی اعمال کند. **مسئولیت استفاده با خودت است.**
- قبل از هر عملیات واقعی، اول حالت **`dry`** را ببین و تعداد را با **`limit`** کم نگه دار.
- `ACTION_DELAY_MS` را خیلی کم نکن (پیش‌فرض ۱۲۰۰ms امن است).
- در صورت `FLOOD_WAIT`، برنامه خودش صبر و تلاش مجدد می‌کند؛ اگر انتظار تلگرام بیشتر از سقف (`MAX_FLOOD_WAIT_SECONDS`) باشد، عملیات را متوقف می‌کند تا محدودیت طولانی‌تری نخوری.

---

## 📁 ساختار پروژه
```
reza-selfbot/
├─ src/
│  ├─ index.js            # نقطهٔ شروع: اتصال چنداکانتی، سرور سلامت/ورود وب، خاموشی تمیز
│  ├─ login.js            # npm run login — ساخت STRING_SESSION در ترمینال
│  ├─ webLogin.js         # رابط وب /login (راه‌اندازی اولیه یا افزودن اکانت با ENABLE_LOGIN)
│  ├─ config.js           # خواندن/اعتبارسنجی متغیرهای محیطی + پارس نشست‌های چنداکانتی
│  ├─ client.js           # ساخت کلاینت GramJS
│  ├─ health.js           # سرور سلامت HTTP + مسیردهی به صفحهٔ ورود وب
│  ├─ logger.js
│  ├─ commands/           # help, ping, stats, cleanbots, leavechannels, muteall, save, acc
│  └─ lib/                # filters (امنیت), args, flood, batch, dialogs, format, ui, clients (چنداکانتی)
├─ tests/                 # filters.test.js (۴۲ تست) + acc.test.js (۲۴ تست)
├─ .env.example
└─ .gitignore
```
