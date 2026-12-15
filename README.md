# رایوانا (Rayvana) — پلتفرم هوش مصنوعی فارسی‌زبان برای تیم‌ها و کسب‌وکارها

رایوانا یک محصول نرم‌افزاری کامل (SaaS) برای گفت‌وگو با هوش مصنوعی است: حساب کاربری واقعی، فضای کاری تیمی، سهمیه‌ی مصرف ماهانه، پنل مدیریت، لاگ حسابرسی و استریم زنده‌ی پاسخ‌ها — با رابط کاربری فارسی و راست‌به‌چپ الهام‌گرفته از Claude.

- **فرانت‌اند:** Angular 22 (standalone، zoneless، Signal-first، بدون React) + Vitest
- **بک‌اند:** Express 5 + TypeScript (ESM) + PostgreSQL (یا PGlite تعبیه‌شده) + jose (JWT) + Zod + Pino
- **استقرار:** Vercel (SPA روی CDN + API به‌صورت یک Vercel Function)، هر سرور Node.js، یا **خودمیزبان با Docker Compose** (سرویس واحد + دیتابیس داخلی PGlite + پروفایل اختیاری Ollama/PostgreSQL) — مناسب شرایط قطع اینترنت و شبکه‌ی داخلی

---

## ✨ امکانات

### تجربه‌ی گفت‌وگو
- **استریم زنده (SSE)** — پاسخ کلمه‌به‌کلمه با رخدادهای `meta` / `text` / `thinking` / `done`
- **پشتیبانی چندمدلی:** Anthropic Claude، OpenAI GPT، Google Gemini، OpenRouter و مدل نمایشی داخلی «رایوانا دمو» (بدون کلید API)
- **مارک‌داون کامل** با هایلایت کد (۱۷ زبان پرکاربرد)، دکمه‌ی کپی و پاک‌سازی XSS با DOMPurify
- **پیوست فایل و تصویر** (کشیدن‌ورها کردن، Paste، انتخاب فایل) با محدودیت حجم و تعداد
- **مدیریت گفت‌وگوها:** جستجو، سنجاق، حذف، تولید دوباره‌ی پاسخ
- **تنظیمات مدل:** System Prompt، Temperature، Max Tokens، حالت تفکر (Thinking)
- **رابط کاربری** با پالت کرم/خاک‌رس، فونت وزیرمتن (self-hosted)، RTL کامل، واکنش‌گرا و حالت تیره‌ی خودکار برای بلوک کد

### حسابداری و کسب‌وکار
- **ثبت‌نام/ورود واقعی** با هش scrypt و نشست‌های قابل ابطال (JWT در کوکی `httpOnly` + پشتیبانی Bearer)
- **فضای کاری چندمستاجری:** هر کاربر فضای کاری شخصی دارد؛ می‌تواند اعضا (owner/admin/member) اضافه/حذف کند و بین فضاهای کاری سوییچ کند
- **سهمیه‌ی توکن ماهانه** به تفکیک پلن (رایگان ۱۰۰ هزار، حرفه‌ای ۲.۵ میلیون، تیمی ۱۰ میلیون، سازمانی ۱۰۰ میلیون)
- **متریک مصرف:** ثبت هر درخواست (توکن ورودی/خروجی، تأخیر، خطا) و گزارش مصرف به تفکیک سرویس‌دهنده
- **پلن‌ها و ارتقا:** صفحه‌ی قیمت‌گذاری، تغییر پلن توسط مالک فضای کاری، فرم درخواست فروش سازمانی
- **پنل مدیریت:** KPIها، نمودار مصرف ۱۴ روزه، سهم سرویس‌دهنده‌ها، مدیریت کاربران (نقش/پلن/وضعیت)، لاگ حسابرسی
- **پنل «کنترل رایوانا» (`/admin/control`):** همه‌ی لایه‌های سایت بدون دیپلوی مجدد — پرامپت سیستم، فیلتر محتوای ورودی/خروجی (واژه‌های ممنوع + قواعد regex جایگزینی/مسدودسازی، با نرمال‌سازی فارسی ی/ک و نیم‌فاصله)، مدل پیش‌فرض و نام نمایشی، قطع کامل سرویس‌دهنده‌های بیرونی، پین‌کردن پارامترهای تولید (دما/حداکثر توکن)، بستن ثبت‌نام، حالت تعمیر (۵۰۳ برای کاربران عادی، دسترسی کامل برای مدیر) و اعلان سراسری
- **مدل رایوانا روی سرور خودت:** سرویس‌دهنده‌ی `local` سازگار با OpenAI (Ollama / vLLM / llama.cpp / LM Studio) با نام مدل `rayvana-1` — بدون نیاز به اینترنت بیرونی

### امنیت و عملیات
- Helmet، محدودیت نرخ (کلی ۲۴۰/دقیقه، چت ۴۰/دقیقه، ورود ۳۰/۱۰دقیقه)، محدودیت حجم بدنه (۶MB)
- اعتبارسنجی همه‌ی ورودی‌ها با Zod، پیام خطای یکسان برای ورود ناموفق (جلوگیری از افشای ایمیل)
- لاگ ساخت‌یافته‌ی Pino با `request-id` و حذف خودکار فیلدهای حساس (Authorization/Cookie/password)
- **Health check** در `/api/health` و `/health` (وضعیت دیتابیس، نسخه، حالت دمو/ذخیره‌سازی موقت)
- خاموشی تدریجی (graceful shutdown)، مایگریشن‌های SQL نسخه‌دار، seed فقط در توسعه

---

## 🚀 شروع سریع (توسعه)

**پیش‌نیاز:** Node.js 22.22+ (ترجیحاً 24) و npm

```bash
npm install

# اجرای هم‌زمان API (:4000) و وب (:4200 با پروکسی /api و /health)
npm run dev
# → http://localhost:4200
```

حساب‌های دمو (فقط در حالت توسعه، رمز `rayvana-demo-1234`):

| ایمیل | نقش | پلن |
| --- | --- | --- |
| `demo@rayvana.local` | عضو | حرفه‌ای |
| `admin@rayvana.local` | مدیر سیستم | سازمانی |

> در پروداکشن (`NODE_ENV=production`) حساب دمو ساخته نمی‌شود مگر `SEED_DEMO_USER=true` را صریحاً تنظیم کنی.

### اجرای پروداکشن به‌صورت تک‌پروسه (Express هم API و هم SPA)

```bash
npm run build
SEED_DEMO_USER=true npm start
# → http://localhost:4000  (API + وب از web/dist/browser)
```

### متغیرهای محیطی

فایل [`.env.example`](.env.example) را ببین. مهم‌ترین‌ها:

| متغیر | توضیح |
| --- | --- |
| `NODE_ENV` | `development` / `test` / `production` |
| `PORT` | پورت سرور (پیش‌فرض توسعه ۴۰۰۰، پروداکشن ۸۰۸۰) |
| `DATABASE_URL` | اتصال PostgreSQL مدیریت‌شده (پیشنهادی برای پروداکشن). اگر خالی باشد از PGlite استفاده می‌شود |
| `PGLITE_DIR` | مسیر PGlite (پیش‌فرض `.data/pg`؛ روی Vercel خودکار `/tmp/rayvana-pg`) |
| `JWT_SECRET` | **در پروداکشن الزامی** — با `openssl rand -base64 48` بساز |
| `SESSION_TTL_HOURS` | مدت اعتبار نشست (۲۴ ساعت) |
| `SEED_DEMO_USER` / `SEED_DEMO_PASSWORD` | ساخت حساب‌های دمو |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `GOOGLE_API_KEY` / `OPENROUTER_API_KEY` | کلیدهای سرویس‌دهنده‌ها روی سرور (هیچ‌کدام لازم نیست؛ بدون کلید «رایوانا دمو» کار می‌کند) |
| `LOCAL_AI_URL` / `LOCAL_AI_KEY` / `LOCAL_AI_MODELS` | مدل محلی سازگار با OpenAI روی سرور خودت (Ollama/vLLM)؛ پیش‌فرض مدل `rayvana-1` |
| `COOKIE_SECURE` | `true`/`false` — برای استقرار HTTP داخل شبکه `false` بگذار |
| `CORS_ORIGINS` | مبدأهای مجاز (فقط توسعه، پیش‌فرض `http://localhost:4200`) |
| `LOG_LEVEL` | سطح لاگ Pino |

---

## ☁️ استقرار روی Vercel

**آدرس‌های زنده (یک پروژه‌ی Vercel، دو سایت با یک دامنه‌ی جدا):**

| دامنه | نقش | وضعیت |
| --- | --- | --- |
| `https://rayvana.vercel.app` | 🌐 **صفحه‌ی لندینگ کسب‌وکار** (بازاریابی، قیمت‌ها، سوالات متداول، فرم فروش سازمانی) | ✅ فعال |
| `https://rayvana-chat.vercel.app` | 💬 **اپلیکیشن چت** (ورود، گفت‌وگو، فضای کاری، پنل مدیریت) | ✅ فعال |
| `https://rayanai-chat.vercel.app` | ↩️ ریدایرکت به `rayvana-chat.vercel.app` | ✅ |
| `https://rayanchat.vercel.app` | ↩️ ریدایرکت به `rayvana-chat.vercel.app` | ✅ |
| `https://myrayan.vercel.app` | ↩️ ریدایرکت به `rayvana-chat.vercel.app` | ✅ |
| `https://raya-red.vercel.app` | ↩️ ریدایرکت به `rayvana-chat.vercel.app` | ✅ |

> **چرا `rayvana.chat.vercel.app` نه؟** Vercel زیردامنه‌های چندسطحی زیر `.vercel.app` را نمی‌پذیرد (فقط یک سطح مثل `rayvana-chat.vercel.app`). `rayvana.chat.vercel.app` با خطای دسترسی رد می‌شود؛ به‌جایش `rayvana-chat.vercel.app` ساخته شد که همان نقش «دامنه‌ی چت» را دارد.

### تفکیک لندینگ و چت بر اساس دامنه

هر دو دامنه به **همین یک پروژه‌ی Vercel** وصل‌اند و یک بیلد Angular مشترک را سرو می‌کنند. تشخیص سایت در `web/src/app/core/site.ts` بر اساس `window.location.hostname` انجام می‌شود:

- روی `rayvana.vercel.app` → مسیر ریشه‌ی `/` صفحه‌ی **لندینگ** را نشان می‌دهد (guard `canMatch` در `app.routes.ts`). مسیرهای اپ (`/login`, `/workspace`, `/pricing`, `/admin`) روی این دامنه به دامنه‌ی چت هدایت می‌شوند.
- روی `rayvana-chat.vercel.app` (و هر دامنه‌ی دیگر مثل پیش‌نمایش‌ها یا `localhost`) → مسیر ریشه اپ **چت** است؛ صفحه‌ی لندینگ هم در `/landing` در دسترس است و در نوار کناری لینک «صفحه‌ی اصلی رایوانا» دارد.
- دکمه‌های «ورود» و «شروع رایگان» لندینگ به `https://rayvana-chat.vercel.app/login` و `.../login?mode=register` لینک می‌دهند.

APIهای عمومی لندینگ (بدون احراز هویت): `GET /api/public/plans`، `GET /api/public/capabilities`، `POST /api/public/contact-sales` (با محدودیت نرخ و ثبت در لاگ حسابرسی).

پروژه برای Vercel آماده است: `vercel.json` فرانت‌اند Angular را می‌سازد و از CDN سرو می‌کند، و API را به‌صورت یک Vercel Function در `api/index.js` اجرا می‌کند (همان اپ Express).

1. **دیتابیس:** یک PostgreSQL مدیریت‌شده بساز (Neon، Supabase، Vercel Postgres و…). Vercel خودش Postgres ندارد؛ Neon رایگان گزینه‌ی ساده‌ای است.
2. **پروژه‌ی Vercel:** مخزن را وصل کن (Framework Preset: Other؛ تنظیمات از `vercel.json` خوانده می‌شود) یا با CLI دیپلوی کن.
3. **متغیرهای محیطی (Production):**

   ```
   NODE_ENV=production
   DATABASE_URL=postgresql://...        # الزامی برای ماندگاری داده
   JWT_SECRET=<خروجی openssl rand -base64 48>
   ```

   اختیاری: `SEED_DEMO_USER=true` برای نمایش، یا `ANTHROPIC_API_KEY` و… برای مدل‌های واقعی.

4. **دیتابیس را migrate کن:** اولین درخواست به API به‌صورت خودکار مایگریشن‌ها را اجرا می‌کند؛ یا محلی با `DATABASE_URL=... npm run migrate` این کار را انجام بده.

> **نکته‌ی مهم درباره‌ی PGlite روی Vercel:** Vercel فایل‌سیستم ماندگار ندارد و فقط `/tmp` قابل نوشتن است. اگر `DATABASE_URL` تنظیم نشده باشد، رایوانا روی Vercel با دیتابیس PGlite در `/tmp` کار می‌کند (برای نمایش کافی است) اما داده‌ها با بازیافت نمونه پاک می‌شوند. وقتی سرور `DATABASE_URL` را تنظیم‌شده نبیند و روی Vercel باشد، یک نشانگر زرد در بالای برنامه این حالت نمایشی را به کاربر اعلام می‌کند.

### ساختار `vercel.json`

- `buildCommand`: `npm run build -w web && npm run build -w server`
- `outputDirectory`: `web/dist/browser` (فایل‌های Angular روی CDN)
- rewrite: `/api/(.*)` → `/api` (همان Vercel Function؛ Express مسیر اصلی را می‌بیند)، `/health` → `/api/health`، و بقیه‌ی مسیرها → `/index.html` (SPA fallback)
- هدرهای امنیتی و کش طولانی برای `/assets` و `/fonts`

---

## 🏠 استقرار خودمیزبان (بدون اینترنت بیرونی / شبکه‌ی داخلی)

رایوانا طوری ساخته شده که نسخه‌ی کاملش روی سرور خودت (لپ‌تاپ، سرور محلی، VPS داخل کشور) با **یک دستور** بالا بیاید و هیچ وابستگی به سرویس‌های بیرونی نداشته باشد: Angular + Express + دیتابیس PGlite همه در یک سرویس Docker.

```bash
cp .env.selfhost.example .env
# JWT_SECRET را پر کن:  openssl rand -base64 48
# برای اولین راه‌اندازی: SEED_DEMO_USER=true و یک SEED_DEMO_PASSWORD بگذار
./scripts/selfhost-deploy.sh          # → http://آی‌پی-سرور:8080
```

| حالت | دستور | چه چیزی بالا می‌آید |
|---|---|---|
| ساده | `./scripts/selfhost-deploy.sh` | سایت + API + دیتابیس PGlite داخلی (بدون هیچ سرویس بیرونی) |
| + مدل محلی | `./scripts/selfhost-deploy.sh local-ai` | همان + کانتینر Ollama روی همان سرور؛ `LOCAL_AI_URL=http://ollama:11434/v1` |
| + Postgres پایدار | `./scripts/selfhost-deploy.sh pro` | همان + PostgreSQL ۱۷؛ `DATABASE_URL=postgresql://rayvana:rayvana@postgres:5432/rayvana` |

**ساخت مدل «رایوانا» روی Ollama:** فایل `docker/Modelfile` آماده است (پایه‌ی پیش‌فرض `qwen2.5:1.5b` — هر مدلی که روی سرور داری را بگذار):

```bash
docker compose --profile local-ai up -d
docker compose exec ollama ollama pull qwen2.5:1.5b
docker compose exec -T ollama ollama create rayvana-1 -f - < docker/Modelfile
```

بعد در پنل **«کنترل رایوانا»** (`/admin/control`) سرویس‌دهنده‌ی «رایوانا محلی» را انتخاب کن. از آن لحظه حتی با قطع کامل اینترنت بیرونی، چت و مدل روی سرور خودت کار می‌کند.

**کنترل کامل بدون دیپلوی:** پرامپت، فیلترها، مسدودسازی سرویس‌دهنده‌های بیرونی، بستن ثبت‌نام، حالت تعمیر و اعلان سراسری همه در `/admin/control` است و بلافاصله اعمال می‌شود. خروجی هر تغییر در لاگ حسابرسی (`audit_logs`) ثبت می‌شود.

**پشتیبان‌گیری:** `./scripts/selfhost-backup.sh` (برای PGlite آرشیو `/data/pg` و برای Postgres خروجی `pg_dump`).

**نکات شبکه‌ی داخلی:** `COOKIE_SECURE=false` (پیش‌فرض در `.env.selfhost.example`) تا ورود روی HTTP بدون TLS هم کار کند؛ SSL را می‌توانی جلوی nginx/Caddy بگذاری و آن موقع `COOKIE_SECURE=true` کنی.

### متغیرهای جدید مرتبط

| متغیر | توضیح |
|---|---|
| `LOCAL_AI_URL` | آدرس مدل محلی سازگار با OpenAI (مثلاً `http://ollama:11434/v1`) |
| `LOCAL_AI_KEY` | کلید اختیاری مدل محلی |
| `LOCAL_AI_MODELS` | فهرست مدل‌های محلی با کاما (پیش‌فرض `rayvana-1`) |
| `COOKIE_SECURE` | `true`/`false`؛ پیش‌فرض در پروداکشن `true` — برای HTTP داخلی `false` |

---

## 🧱 معماری

```
.
├── shared/catalog.ts          # کاتالوگ مشترک سرویس‌دهنده‌ها، مدل‌ها، پلن‌ها (سرور و وب)
├── Dockerfile / docker-compose.yml / docker/Modelfile   # استقرار خودمیزبان + مدل محلی
├── scripts/selfhost-*.sh      # استقرار و پشتیبان‌گیری خودمیزبان
├── server/                    # API (Express 5 + TS ESM)
│   ├── migrations/            # 0001_init.sql, 0002_workspaces.sql, 0003_session_workspace.sql
│   ├── src/
│   │   ├── app.ts             # ساخت اپ: helmet, cors, rate-limit, pino, routes, static, SPA fallback
│   │   ├── config.ts          # خواندن env + اعتبارسنجی راز پروداکشن
│   │   ├── index.ts           # اجرای سرور با graceful shutdown
│   │   ├── vercel.ts          # ورودی Vercel Function (اتصال/مایگریشن کش‌شده)
│   │   ├── db/                # DbClient مشترک PGlite/Postgres، مایگریشن‌ها، seed
│   │   ├── http/              # خطاها، اعتبارسنجی Zod، scrypt، context (auth/admin/workspace)
│   │   ├── routes/            # auth, chat, conversations, models, usage, workspace, admin, health, public (landing)
│   │   ├── services/          # auth (نشست JWT)، conversations، usage (متریک)، audit
│   │   └── ai/                # موتور نمایشی + کلاینت‌های استریم ۴ سرویس‌دهنده
│   └── tests/api.test.ts      # ۲۵ تست یکپارچه (supertest روی PGlite در حافظه)
├── web/                       # SPA (Angular 22)
│   ├── angular.json           # build → dist/, Vitest
│   ├── proxy.conf.json        # پروکسی dev برای /api و /health
│   └── src/app/
│       ├── core/              # api.service، auth.service، app.store، chat.service، toast، site (تشخیص دامنه‌ی لندینگ/چت)
│       ├── shared/            # icon.component (SVG inline)، markdown.pipe (marked + hljs + DOMPurify)
│       ├── layout/shell       # نوار کناری، سوییچر فضای کاری، نوار سهمیه، topbar
│       └── pages/             # landing-page، auth-page، chat-page، workspace-page، pricing-page، admin-page
├── api/index.js               # Vercel Function: re-export اپ Express بیلدشده
└── vercel.json                # تنظیمات استقرار
```

### API

| مسیر | توضیح |
| --- | --- |
| `POST /api/auth/register` · `/login` · `/logout` | ثبت‌نام، ورود (کوکی httpOnly)، خروج |
| `GET /api/auth/me` · `PATCH /api/auth/me` | پروفایل، نشست‌ها، تغییر نام/رمز |
| `POST /api/chat` | استریم SSE: رخدادهای `meta`, `thinking`, `text`, `error`, `done` |
| `GET/POST /api/conversations` · `GET/PATCH/DELETE /:id` · `POST /:id/messages` | مدیریت گفت‌وگوها |
| `GET /api/models` · `POST /api/models` | کاتالوگ سرویس‌دهنده‌ها/پلن‌ها و لیست زنده‌ی مدل‌ها |
| `GET /api/usage` | خلاصه‌ی مصرف ماه، به تفکیک سرویس‌دهنده و آخرین درخواست‌ها |
| `GET/PATCH /api/workspace` · `GET /list` · `POST /switch` · `POST /members` · `DELETE /members/:userId` · `POST /plan` · `POST /contact-sales` | فضای کاری، اعضا، سوییچ، پلن |
| `GET /api/admin/overview` · `GET /users` · `PATCH /users/:id` · `GET /audit` | پنل مدیریت (نقش `admin`) |
| `GET/PATCH /api/admin/settings` · `POST /api/admin/settings/reset` | پنل «کنترل رایوانا»: پرامپت، فیلترها، مدل، دسترسی (نقش `admin`) |
| `GET /api/health` · `/health` | بررسی سلامت |
| `GET /api/public/plans` · `/capabilities` · `/ui` · `POST /contact-sales` | داده‌های عمومی صفحه‌ی لندینگ و تنظیمات UI (بدون ورود) |

بدنه‌ی چت: `{ provider, model, messages:[{role, content, attachments?}], conversationId?, temperature?, maxTokens?, thinking? }`
رخداد `meta` شناسه‌ی گفت‌وگو و پیام کاربر را می‌دهد؛ `done` شامل `stopReason, inputTokens, outputTokens` است.

---

## 🛠️ اسکریپت‌ها

| دستور | کار |
| --- | --- |
| `npm run dev` | سرور (۴۰۰۰) + وب (۴۲۰۰) با hot reload |
| `npm run build` | بیلد وب (Angular) و سرور (tsc) |
| `npm start` | اجرای پروداکشن سرور (API + SPA) |
| `./scripts/selfhost-deploy.sh [simple\|local-ai\|pro]` | استقرار خودمیزبان با Docker Compose |
| `./scripts/selfhost-backup.sh` | پشتیبان‌گیری دیتابیس (PGlite یا Postgres) |
| `npm run typecheck` | بررسی تایپ در هر دو workspace |
| `npm test` | تست‌های سرور (Vitest + supertest) و وب (Angular unit-test / Vitest) |
| `npm run lint` | ESLint در سرور و وب |
| `npm run migrate` | اجرای مایگریشن‌ها روی دیتابیس پیکربندی‌شده |
| `npm run format` | قالب‌بندی با Prettier |

---

## 🧪 تست‌ها

- **سرور — ۴۳ تست یکپارچه** (`server/tests/api.test.ts` + `public.test.ts` + `settings.test.ts`): سلامت، ثبت‌نام/ورود/خروج، اعتبارسنجی، کاتالوگ مدل، استریم SSE کامل + ذخیره‌سازی + متریک مصرف، محدودیت دسترسی گفت‌وگوها، فضای کاری و اعضا و سوییچ، پلن‌بندی و سهمیه، پنل مدیریت و لاگ حسابرسی، **پنل کنترل (تنظیمات زمان‌اجرا)، فیلتر ورودی/خروجی با نرمال‌سازی فارسی، قطع سرویس‌دهنده‌های بیرونی، بستن ثبت‌نام، حالت تعمیر و اعلان سراسری**.
- **وب — ۲۷ تست** (`web/src/**/*.spec.ts`): پایپ مارک‌داون (رندر، بلوک کد، XSS، لینک‌ها)، خطای API، استور (کاتالوگ، تنظیمات پایدار، گفت‌وگوها)، رندر صفحه‌ی ورود و اعتبارسنجی فرم، تشخیص دامنه‌ی لندینگ/چت (`site.spec.ts`)، رندر و فرم صفحه‌ی لندینگ (`landing-page.component.spec.ts`) و **پنل «کنترل رایوانا» (`admin-settings-page.component.spec.ts`)**.

---

## 🔐 یادداشت‌های امنیتی

- کلیدهای سرویس‌دهنده‌ها فقط روی سرور نگه‌داری می‌شوند؛ هیچ کلیدی به مرورگر فرستاده نمی‌شود.
- نشست‌ها با JWT امضاشده (HS256) در کوکی `httpOnly` + `SameSite=Lax` (و `Secure` در پروداکشن) و رکورد نشست در دیتابیس (قابل ابطال) هستند.
- خروجی مارک‌داون قبل از نمایش با DOMPurify پاک‌سازی می‌شود.
- پاسخ‌های ورود ناموفق یکسان‌اند تا وجود ایمیل افشا نشود؛ حساب‌های غیرفعال بلافاصله رد می‌شوند.
- در پروداکشن بدون `JWT_SECRET` سرور بالا نمی‌آید.

---

## 📄 مجوز

این پروژه برای استفاده‌ی شخصی و تجاری شما ساخته شده است.
