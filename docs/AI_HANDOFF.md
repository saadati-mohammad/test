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
- هیچ فازی بدون شواهد تست و معیار خروج ثبت‌شده کامل نیست. تست‌های اجراشده، شکست‌خورده، لغوشده یا اجرا‌نشده باید جدا گزارش شوند.
- هیچ هزینه، ارتقای پولی، اتصال کیف پول یا Live Trading بدون تأیید صریح مالک پروژه انجام نمی‌شود.

## قرارداد پایان هر جلسه

دستیار باید در پایان هر جلسه اعلام کند:
- چه فایل‌ها/قابلیت‌هایی تغییر کرده‌اند و در کدام commit ثبت شده‌اند.
- چه تست‌هایی اجرا شده و نتیجه دقیق هرکدام چه بوده است.
- وضعیت فازها و موانع چه تغییری کرده است.
- قدم بعدی دقیق چیست.

اگر کاری فقط پیشنهاد شده یا تست نشده است، نباید به‌عنوان کار انجام‌شده گزارش شود.

## Current repository and review state — 2026-12-26

- `main` is the canonical deployment source. The last confirmed main SHA was `d818c6e10dbfdef9532bde503e5d6a9429e21cf9`; refresh the live main SHA and CI before doing work.
- The work described below is confined to Draft PR #12 on `hardening/live-safety-and-backtest-drawdown`. It is not merged and not deployed. Refresh the live PR head SHA and latest CI/CodeQL runs; older green runs do not validate newer commits.
- The review branch contains the Vercel dashboard/API proxy, Render API plus independent Background Worker topology, Paper ledger export/restore, Base finality reconciliation, dependency/security scanning and a fixed-parameter Range Mean-Reversion prototype for historical Backtest/Walk-forward.
- **Paper remains Baseline Momentum only.** RuntimeSettings and the Paper Worker reject experimental strategies. Range Mean-Reversion is not eligible for Paper until Phase 15 and later per-strategy OOS/Paper gates pass.
- No Vercel project or Render resource has been created. The Render Background Worker plan `0.5c-512mb` is billable (currently listed at $7/month); Free Postgres is 1 GB and expires after 30 days. Do not sync the Blueprint or incur charges without explicit owner approval.
- Phase 15 (at least 30 days of hosted Paper observations) is not done. Phase 13 deployment, full backup/recovery, identity-aware rate limiting, independent security review and 24/7 operations remain open.
- Keep `LIVE_TRADING_FEATURE_ENABLED=false`. Do not enter a private key, fund a wallet, send transactions or activate the feature without separate approval and independent review.
- Next Action: inspect the latest PR #12 CI and CodeQL result on its current head; finish the security/dependency audit; reconcile remaining documentation mismatches. Keep the PR Draft until the owner explicitly approves its scope, any paid Render Worker and deployment. After staging approval, verify API/Worker startup, Paper heartbeat, PostgreSQL persistence, restart recovery and Paper ledger export/restore before beginning the 30-day evaluation.
