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
| `STRING_SESSION` | — | خروجی `npm run login` (اجباری — مثل رمز عبور است!) |
| `CMD_PREFIX` | `.` | پیشوند دستورها |
| `ACTION_DELAY_MS` | `1200` | فاصلهٔ بین هر عمل (میلی‌ثانیه) برای جلوگیری از FloodWait |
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
```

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
{ "status": "ok", "service": "reza-selfbot", "connected": true, "uptimeSeconds": 123, "setupMode": false, "timestamp": "..." }
```
- وقتی همهٔ `API_ID` / `API_HASH` / `STRING_SESSION` کامل و معتبر باشند: `GET /` هم همان JSON سلامت را می‌دهد و `/login` → `404`.
- وقتی تنظیمات ناقص/نامعتبر باشد (حالت `setupMode`): `GET /` و `GET /login` صفحهٔ وب ورود (HTML فارسی، تیره و موبایل‌پسند) را برمی‌گردانند و `GET /health` همچنان JSON با `"setupMode": true` است.
- APIهای ورود: `POST /api/login/start` (ارسال کد) و `POST /api/login/verify` (تأیید کد/رمز 2FA) — فقط در حالت `setupMode` فعال‌اند، بدنهٔ JSON حداکثر ۱۶KB، محدودیت نرخ ساده، و پیام‌های خطای فارسی برای `PHONE_CODE_INVALID`، `PHONE_CODE_EXPIRED`، `PASSWORD_HASH_INVALID`، `FLOOD_WAIT` و... .
- روی هاست‌هایی مثل **Wispbyte / Freesrv / Railway** کافی است متغیرهای محیطی (به‌خصوص `STRING_SESSION` و `PORT`) را بگذاری و دستور شروع را `npm start` قرار دهی.
- اگر هاست پورت را از متغیر `PORT` می‌دهد، همان را دست نزن.

---

## 🧪 تست و بررسی
```bash
node tests/filters.test.js   # تست واحد فیلترهای امنیتی، پارسر دستورها و کانفیگ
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
│  ├─ index.js            # نقطهٔ شروع: اتصال، سرور سلامت/ورود وب، خاموشی تمیز
│  ├─ login.js            # npm run login — ساخت STRING_SESSION در ترمینال
│  ├─ webLogin.js         # رابط وب /login یک‌باره برای Railway (بدون ترمینال)
│  ├─ config.js           # خواندن/اعتبارسنجی متغیرهای محیطی
│  ├─ client.js           # ساخت کلاینت GramJS
│  ├─ health.js           # سرور سلامت HTTP + مسیردهی به صفحهٔ ورود وب
│  ├─ logger.js
│  ├─ commands/           # help, ping, stats, cleanbots, leavechannels, muteall, save
│  └─ lib/                # filters (امنیت), args, flood, batch, dialogs, format, ui
├─ tests/filters.test.js  # تست واحد
├─ .env.example
└─ .gitignore
```
