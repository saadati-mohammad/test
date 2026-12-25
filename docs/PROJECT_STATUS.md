# وضعیت جاری پروژه — منبع حقیقت

**آخرین بازبینی:** 2026-12-26  
**مخزن:** saadati-mohammad/test  
**شاخه:** main  
**آخرین commit کد:** [8d616057](https://github.com/saadati-mohammad/test/commit/8d61605721109d354d3817634b418c9b70ba4270)

## خلاصه
- مرحله فعال: تکمیل فازهای ۱ و ۲.
- CI فاز ۲ روی آخرین commit کاملاً موفق است؛ هر دو job مربوط به Python و Rust PASS شده‌اند.
- فاز ۲ هنوز **IN_PROGRESS** است، چون معیار clean checkout محلی در این محیط اجرا و تأیید نشده است.
- Paper Trading و Live Trading پیاده‌سازی یا فعال نشده‌اند.
- توسعه Free-First است؛ هیچ هزینه پولی بدون تأیید صریح مالک مجاز نیست.

## وضعیت فازها

| فاز | عنوان | وضعیت | توضیح |
|---:|---|---|---|
| 0 | تثبیت نیازمندی‌ها و معماری | IN_PROGRESS | اسناد پایه موجودند؛ چند تصمیم مالک پروژه باز است. |
| 1 | تکمیل ساختار Monorepo | IN_PROGRESS | اسکلت اولیه وجود دارد؛ تکمیل ساختار و مرزهای Build باقی است. |
| 2 | محیط توسعه و CI | IN_PROGRESS | تمام jobهای CI موفق‌اند؛ clean checkout محلی هنوز تأیید نشده است. |
| 3 | مدل‌های دامنه و قراردادهای مشترک | NOT_STARTED | — |
| 4 | دریافت داده بازار Base | NOT_STARTED | — |
| 5 | کیفیت داده و ذخیره‌سازی | NOT_STARTED | — |
| 6 | Featureها و استراتژی پایه | NOT_STARTED | — |
| 7 | موتور مستقل ریسک Rust | NOT_STARTED | نمونه اولیه وجود دارد؛ موتور کامل و آزموده‌شده نیست. |
| 8 | Backtesting تاریخی | NOT_STARTED | — |
| 9 | پرتفوی مجازی و دفتر سفارش | NOT_STARTED | — |
| 10 | حلقه Paper Trading زنده | NOT_STARTED | — |
| 11 | Backend API | NOT_STARTED | — |
| 12 | داشبورد اپراتور | NOT_STARTED | — |
| 13 | Deploy مستقل Vercel و Render | NOT_STARTED | — |
| 14 | پایداری، امنیت و Observability | NOT_STARTED | — |
| 15 | ارزیابی Paper Trading | NOT_STARTED | — |
| 16 | توسعه استراتژی و ML | NOT_STARTED | — |
| 17 | توسعه DEX و Multi-chain | NOT_STARTED | — |
| 18 | Live Pilot اختیاری | DEFERRED | نیازمند تأیید جداگانه و بررسی امنیتی است. |
| 19 | عملیات Production | NOT_STARTED | — |

## شواهد CI

- [run 51854854903](https://github.com/saadati-mohammad/test/actions/runs/51854854903) روی commit [8d616057](https://github.com/saadati-mohammad/test/commit/8d61605721109d354d3817634b418c9b70ba4270): نتیجه کلی **success**.
- Python job: نصب وابستگی‌ها، `ruff check .`، `mypy core` و `pytest` همگی موفق.
- Rust job: `cargo fmt --all -- --check`، `cargo clippy --workspace --all-targets -- -D warnings` و `cargo test --workspace` همگی موفق.
- تست محلی و clean checkout در این محیط اجرا نشده است؛ بنابراین فاز ۲ هنوز DONE اعلام نمی‌شود.

## قدم بعدی — بدون شروع فاز پیاده‌سازی بعدی

1. در یک محیط محلی، مخزن را از ابتدا clone یا clean checkout کن و دستورهای توسعه/تست مستندشده را اجرا کن.
2. نتیجه clean checkout را ثبت کن؛ در صورت موفقیت، معیار خروج فاز ۲ را تکمیل و وضعیت را DONE کن.
3. پس از تأیید فاز ۲، برای شروع پیاده‌سازی فاز بعد منتظر دستور صریح مالک پروژه بمان.

فاز فقط با معیار پذیرش و شواهد قابل بررسی DONE می‌شود. در پایان هر جلسه، این فایل به‌روزرسانی و تاریخچه به PROGRESS_LOG افزوده شود.
