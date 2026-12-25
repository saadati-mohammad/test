# وضعیت جاری پروژه — منبع حقیقت

**آخرین بازبینی:** 2026-12-26  
**مخزن:** saadati-mohammad/test  
**شاخه:** main  
**آخرین commit کد:** [d3faf887](https://github.com/saadati-mohammad/test/commit/d3faf8872cf830d96aec14b13c2b1848e3da302c)

## خلاصه

- مرحله فعال: تکمیل فازهای ۱ و ۲.
- فاز ۲ هنوز **BLOCKED / در انتظار تأیید CI** است.
- دو ایراد اولیه در کد اصلاح و commit شده‌اند.
- اجرای CI جدید برای commit بالا ایجاد شده اما در آخرین بررسی هنوز در وضعیت QUEUED بود؛ بنابراین هیچ تستی را سبز اعلام نمی‌کنیم.
- Paper Trading و Live Trading پیاده‌سازی یا فعال نشده‌اند.
- توسعه Free-First و محلی است؛ هیچ هزینه پولی بدون تأیید صریح مالک مجاز نیست.

## وضعیت فازها

| فاز | عنوان | وضعیت | توضیح |
|---:|---|---|---|
| 0 | تثبیت نیازمندی‌ها و معماری | IN_PROGRESS | اسناد پایه موجودند؛ چند تصمیم مالک پروژه باز است. |
| 1 | تکمیل ساختار Monorepo | IN_PROGRESS | اسکلت اولیه وجود دارد؛ تکمیل ساختار و مرزهای Build باقی است. |
| 2 | محیط توسعه و CI | BLOCKED | اصلاحات lint/format ثبت شده؛ CI جدید هنوز نتیجه نهایی ندارد. |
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

## اصلاحات ثبت‌شده

در commit [d3faf887](https://github.com/saadati-mohammad/test/commit/d3faf8872cf830d96aec14b13c2b1848e3da302c):

- Python: کلاس `RejectReason` از `str, Enum` به `StrEnum` (موجود در Python 3.11 موردنیاز پروژه) تغییر کرد تا قانون Ruff UP042 رعایت شود.
- Rust: قالب‌بندی `crates/risk-engine/src/lib.rs` مطابق rustfmt اصلاح شد؛ منطق اعتبارسنجی عمداً تغییر نکرد.

## شواهد CI

- CI قبلی Python/Rust ناموفق بود: [run 51853052648](https://github.com/saadati-mohammad/test/actions/runs/51853052648).
- CI جدید برای commit بالا: [run 51854733092](https://github.com/saadati-mohammad/test/actions/runs/51854733092).
- آخرین وضعیت مشاهده‌شده: **QUEUED**؛ هنوز نتیجه Python و Rust در دسترس نبود.
- تست محلی در این محیط اجرا نشده است.

## قدم بعدی — بدون شروع فاز پیاده‌سازی بعدی

1. بررسی مجدد run شماره 51854733092 تا پایان اجرا.
2. اگر شکست خورد، لاگ همان job را بررسی و فقط علت واقعی را اصلاح کن.
3. اگر موفق شد، جزئیات اجرای Ruff، mypy، pytest، cargo fmt، clippy و cargo test را تأیید کن.
4. پس از تأیید شواهد، وضعیت فاز ۲ را به‌روزرسانی کن و برای شروع فاز بعد منتظر دستور مالک پروژه بمان.

## قانون ثبت وضعیت

فاز فقط با معیار پذیرش و شواهد قابل بررسی DONE می‌شود. در پایان هر جلسه، این فایل به‌روزرسانی و تاریخچه به PROGRESS_LOG افزوده شود. وضعیت حدس زده نشود.
