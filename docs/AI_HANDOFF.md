# ادامه پروژه در یک گفت‌وگوی جدید با ChatGPT

## روش شروع

در گفت‌وگوی جدید همین درخواست کوتاه را بفرستید:

«ادامه پروژه Crypto Trading Agent را از روی مخزن GitHub زیر انجام بده: https://github.com/saadati-mohammad/test . قبل از هر اقدامی فایل AGENTS.md و docs/PROJECT_STATUS.md را بخوان، Roadmap و نیازمندی‌ها و تصمیم‌ها را بررسی کن، آخرین commit شاخه main و آخرین GitHub Actions را از خود مخزن تأیید کن. مخزن منبع حقیقت پروژه است؛ از تاریخچه چت حدس نزن. بعد از گزارش وضعیت واقعی، دقیقاً از Next Action ثبت‌شده ادامه بده و در پایان وضعیت و دفترچه پیشرفت را به‌روزرسانی کن.»

## ترتیب اجباری بارگذاری context

1. AGENTS.md
2. docs/PROJECT_STATUS.md
3. docs/roadmap/ROADMAP.md
4. docs/product/REQUIREMENTS.md
5. docs/architecture/OVERVIEW.md
6. docs/DECISIONS.md
7. docs/PROGRESS_LOG.md
8. آخرین commit شاخه main و آخرین نتایج GitHub Actions

## قواعد مهم

- GitHub مرجع وضعیت، تصمیم‌ها، کد و پیشرفت است؛ حافظه یا تاریخچه چت جایگزین آن نیست.
- دستیار باید قبل از ادامه، آخرین وضعیت زنده مخزن و CI را بخواند؛ صرفاً به این فایل‌های قدیمی اکتفا نکند.
- اگر GitHub در گفت‌وگوی جدید قابل دسترسی نیست، دستیار باید صریحاً اعلام کند و درخواست اتصال GitHub یا ارائه اسناد را بدهد؛ نباید وضعیت را حدس بزند.
- هر تصمیم جدید مهم باید در docs/DECISIONS.md ثبت شود.
- هر جلسه کاری باید docs/PROJECT_STATUS.md را به‌روز و یک ورودی به docs/PROGRESS_LOG.md اضافه کند.
- هیچ فازی بدون شواهد تست و معیار خروج ثبت‌شده کامل نیست.
- هیچ هزینه، ارتقای پولی، اتصال کیف پول یا Live Trading بدون تأیید صریح مالک پروژه انجام نمی‌شود.

## قرارداد پایان هر جلسه

دستیار باید در پایان هر جلسه اعلام کند:
- چه فایل‌ها/قابلیت‌هایی تغییر کرده‌اند و در کدام commit ثبت شده‌اند.
- چه تست‌هایی اجرا شده و نتیجه دقیق هرکدام چه بوده است.
- وضعیت فازها و موانع چه تغییری کرده است.
- قدم بعدی دقیق چیست.

اگر کاری فقط پیشنهاد شده یا تست نشده است، نباید به‌عنوان کار انجام‌شده گزارش شود.


## Production-ready branch handoff (2026-12-26)

Use branch `production-ready` for the release candidate and merge only after Python/Playwright, Rust and Docker CI all pass. `main` is the deployment source. The Render Blueprint is in the repository root. Read `docs/PROJECT_STATUS.md`, `docs/OPERATIONS.md` and `docs/SECURITY.md` before making changes. Live remains disabled (`LIVE_TRADING_FEATURE_ENABLED=false)); do not change this without explicit owner approval.
