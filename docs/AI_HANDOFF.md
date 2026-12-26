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


## Current verified state — 2026-12-26

- PR #11 is merged into `main`.
- Current main merge SHA: `cb42788912f6d3dc69bf323b5623b53bc211c183`.
- Verified CI: [run 51907254636](https://github.com/saadati-mohammad/test/actions/runs/51907254636), all jobs success; Pytest + Playwright 106 passed, 1 non-failing deprecation warning; Ruff, test-source line-length check, Mypy 32 files, Rust fmt/clippy/tests/release build, Docker image all passed.
- Responsive E2E screenshots: [artifact 17896590308](https://github.com/saadati-mohammad/test/actions/runs/51907095461/artifacts/17896590308), expires 2027-01-02.
- Render Blueprint exists in root `render.yaml`; no Render resources have been provisioned. One workspace is visible in the account but has not been explicitly selected by the owner. Ask the owner to confirm the workspace before any Render action.
- Render Free is a temporary validation environment, not production: idle spin-down after 15 minutes, shared 750 instance hours/month, Free Postgres 1 GB and 30-day expiration, no managed backups. Do not create an automatic keep-warm monitor by default.
- Keep `LIVE_TRADING_FEATURE_ENABLED=false`. Do not add wallet keys, fund a wallet, send transactions or purchase any service without separate approval.
- Next Action: obtain confirmation to use the available Render workspace; create/plan the Blueprint; review only Free resources; then obtain approval to apply it if the plan matches the Free-only scope. After deployment, verify health/readiness, admin bootstrap, PostgreSQL persistence, Paper worker heartbeat and restart recovery. Start the 30-day Paper evaluation only after valid data is flowing.
- Advanced ML, multi-chain, 30-day evidence and 24/7 production operations are not complete and must not be marked DONE yet.
