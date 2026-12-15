-- 0004: تنظیمات زمان‌اجرا (قابل ویرایش از پنل مدیریت بدون دیپلوی مجدد)
-- لایه‌ی «مهندسی/فیلتر/پرامپت/مدل» را مالک سایت می‌تواند هر لحظه از پنل «کنترل رایوانا» تغییر دهد.

CREATE TABLE IF NOT EXISTS runtime_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO runtime_settings (id, settings)
VALUES (1, '{}'::jsonb)
ON CONFLICT (id) DO NOTHING;
