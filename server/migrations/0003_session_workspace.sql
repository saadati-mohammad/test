-- 0003: فضای کاری فعال روی نشست (پشتیبانی از عضویت در چند فضای کاری)
-- هر نشست یک «فضای کاری فعال» دارد؛ کاربر می‌تواند بین فضاهای کاری خود جابه‌جا شود.

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS active_workspace_id UUID REFERENCES workspaces(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS sessions_active_workspace_idx ON sessions (active_workspace_id);
