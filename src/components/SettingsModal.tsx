"use client";

import { useEffect, useState } from "react";
import {
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Settings as SettingsIcon,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { DEFAULT_SYSTEM_PROMPT, PROVIDERS, PROVIDER_ORDER } from "@/lib/providers";
import { DEFAULT_SETTINGS } from "@/lib/storage";
import type { ProviderId, Settings } from "@/lib/types";

interface SettingsModalProps {
  open: boolean;
  settings: Settings;
  onClose: () => void;
  onSave: (s: Settings) => void;
}

interface ModelOption {
  id: string;
  label?: string;
}

export function SettingsModal({ open, settings, onClose, onSave }: SettingsModalProps) {
  const [draft, setDraft] = useState<Settings>(settings);
  const [tab, setTab] = useState<"provider" | "behavior">("provider");
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelWarning, setModelWarning] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setTestResult(null);
      setModelWarning(null);
      setModels([]);
    }
  }, [open, settings]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const provider = PROVIDERS[draft.provider];
  const apiKey = (draft.apiKeys[draft.provider] ?? "").trim();

  const patch = (p: Partial<Settings>) => {
    setDraft((d) => ({ ...d, ...p }));
    setTestResult(null);
  };

  const patchKey = (v: string) => {
    setDraft((d) => ({ ...d, apiKeys: { ...d.apiKeys, [d.provider]: v } }));
    setTestResult(null);
  };

  const selectProvider = (id: ProviderId) => {
    setDraft((d) => ({ ...d, provider: id, model: PROVIDERS[id].models[0] }));
    setModels([]);
    setModelWarning(null);
    setTestResult(null);
  };

  const fetchModels = async () => {
    setLoadingModels(true);
    setModelWarning(null);
    try {
      const res = await fetch("/api/models", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider: draft.provider, apiKey }),
      });
      const json = await res.json();
      const list: ModelOption[] = Array.isArray(json.models) ? json.models : [];
      setModels(list);
      if (json.warning) setModelWarning(`لیست زنده دریافت نشد؛ مدل‌های پیش‌فرض نمایش داده می‌شود. (${json.warning})`);
      if (list.length && !list.some((m) => m.id === draft.model)) {
        patch({ model: list[0].id });
      }
    } catch {
      setModelWarning("خطا در دریافت لیست مدل‌ها؛ مدل‌های پیش‌فرض نمایش داده می‌شود.");
    } finally {
      setLoadingModels(false);
    }
  };

  const testConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider: draft.provider,
          model: draft.model,
          apiKey,
          systemPrompt: "پاسخ کوتاه بده.",
          temperature: 0,
          maxTokens: 64,
          streaming: true,
          messages: [{ role: "user", content: "سلام! فقط بنویس: اتصال برقرار شد" }],
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setTestResult({ ok: false, message: j.error || `خطای HTTP ${res.status}` });
        return;
      }
      const reader = res.body?.getReader();
      if (!reader) {
        setTestResult({ ok: false, message: "پاسخ نامعتبر از سرور" });
        return;
      }
      const decoder = new TextDecoder();
      let buf = "";
      let errMsg = "";
      let gotText = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        for (const line of buf.split("\n")) {
          if (!line.startsWith("data:")) continue;
          try {
            const ev = JSON.parse(line.slice(5));
            if (ev.type === "text") gotText = true;
            if (ev.type === "error") errMsg = ev.message;
          } catch {
            /* ignore */
          }
        }
        buf = buf.slice(buf.lastIndexOf("\n") + 1);
      }
      if (errMsg) setTestResult({ ok: false, message: errMsg });
      else if (gotText) setTestResult({ ok: true, message: "اتصال با موفقیت برقرار شد ✅" });
      else setTestResult({ ok: false, message: "پاسخی دریافت نشد" });
    } catch (e) {
      setTestResult({ ok: false, message: e instanceof Error ? e.message : "خطای شبکه" });
    } finally {
      setTesting(false);
    }
  };

  const save = () => {
    onSave({ ...draft, apiKeys: { ...draft.apiKeys } });
    onClose();
  };

  const modelList: ModelOption[] = models.length ? models : provider.models.map((id) => ({ id }));

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-6" dir="rtl">
      <div className="absolute inset-0 bg-ink-950/45 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-cream-300 bg-cream-50 shadow-2xl shadow-ink-950/25">
        {/* سربرگ */}
        <div className="flex items-center justify-between border-b border-cream-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-clay-100 text-clay-600">
              <SettingsIcon size={18} />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-ink-900">تنظیمات رایان</h2>
              <p className="text-xs text-ink-400">سرویس هوش مصنوعی، کلید API و رفتار مدل</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-ink-400 transition-colors hover:bg-cream-200 hover:text-ink-800"
            aria-label="بستن"
          >
            <X size={18} />
          </button>
        </div>

        {/* تب‌ها */}
        <div className="flex gap-1 border-b border-cream-200 px-4 pt-2">
          <button
            type="button"
            onClick={() => setTab("provider")}
            className={`flex items-center gap-1.5 rounded-t-lg px-4 py-2.5 text-sm font-bold transition-colors ${
              tab === "provider"
                ? "border-b-2 border-clay-500 text-clay-700"
                : "text-ink-500 hover:text-ink-800"
            }`}
          >
            <KeyRound size={15} /> سرویس و کلید API
          </button>
          <button
            type="button"
            onClick={() => setTab("behavior")}
            className={`flex items-center gap-1.5 rounded-t-lg px-4 py-2.5 text-sm font-bold transition-colors ${
              tab === "behavior"
                ? "border-b-2 border-clay-500 text-clay-700"
                : "text-ink-500 hover:text-ink-800"
            }`}
          >
            <SlidersHorizontal size={15} /> رفتار مدل
          </button>
        </div>

        {/* محتوا */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {tab === "provider" && (
            <div className="space-y-5">
              {/* انتخاب سرویس */}
              <div>
                <label className="mb-2 block text-xs font-bold text-ink-600">سرویس هوش مصنوعی</label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {PROVIDER_ORDER.map((id) => {
                    const p = PROVIDERS[id];
                    const selected = draft.provider === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => selectProvider(id)}
                        className={`flex items-start gap-3 rounded-xl border p-3 text-start transition-all ${
                          selected
                            ? "border-clay-500 bg-clay-50 ring-2 ring-clay-500/20"
                            : "border-cream-300 bg-cream-50 hover:border-clay-300 hover:bg-cream-100"
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                            selected ? "border-clay-500" : "border-cream-400"
                          }`}
                        >
                          {selected && <span className="h-2 w-2 rounded-full bg-clay-500" />}
                        </span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5 text-sm font-bold text-ink-900">
                            {p.nameFa}
                            {id === "demo" && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
                                رایگان
                              </span>
                            )}
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-5 text-ink-500">{p.description}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* کلید API */}
              {provider.requiresKey ? (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="text-xs font-bold text-ink-600">کلید API {provider.nameFa}</label>
                    <a
                      href={provider.docsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-clay-600 hover:text-clay-700"
                    >
                      دریافت کلید <ExternalLink size={11} />
                    </a>
                  </div>
                  <div className="relative">
                    <input
                      type={showKey ? "text" : "password"}
                      value={draft.apiKeys[draft.provider] ?? ""}
                      onChange={(e) => patchKey(e.target.value)}
                      placeholder={provider.keyPlaceholder}
                      dir="ltr"
                      autoComplete="off"
                      spellCheck={false}
                      className="ltr w-full rounded-xl border border-cream-300 bg-cream-50 py-2.5 pr-10 pl-10 font-mono text-xs text-ink-900 placeholder:text-ink-300 focus:border-clay-400 focus:ring-2 focus:ring-clay-500/15"
                    />
                    <KeyRound size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-400" />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-700"
                      aria-label={showKey ? "پنهان کردن کلید" : "نمایش کلید"}
                    >
                      {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-5 text-ink-400">
                    کلید فقط در مرورگر خودت (localStorage) ذخیره می‌شود و از طریق سرور محلی همین برنامه به سرویس ارسال می‌شود.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-6 text-amber-800">
                  <strong>حالت نمایشی:</strong> بدون نیاز به کلید API کار می‌کند و برای تست رابط کاربری، استریم، مارک‌داون و
                  کد مناسب است. برای گفت‌وگوی واقعی با کلاد، سرویس <strong>Anthropic</strong> را انتخاب کن.
                </div>
              )}

              {/* مدل */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-bold text-ink-600">مدل</label>
                  <button
                    type="button"
                    onClick={fetchModels}
                    disabled={loadingModels}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-clay-600 hover:text-clay-700 disabled:opacity-50"
                  >
                    {loadingModels ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                    دریافت لیست زنده مدل‌ها
                  </button>
                </div>
                <select
                  value={draft.model}
                  onChange={(e) => patch({ model: e.target.value })}
                  dir="ltr"
                  className="ltr w-full rounded-xl border border-cream-300 bg-cream-50 px-3 py-2.5 font-mono text-xs text-ink-900 focus:border-clay-400 focus:ring-2 focus:ring-clay-500/15"
                >
                  {modelList.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id}
                      {m.label ? ` — ${m.label}` : ""}
                    </option>
                  ))}
                </select>
                {modelWarning && <p className="mt-1.5 text-[11px] leading-5 text-amber-700">{modelWarning}</p>}
              </div>

              {/* تست اتصال */}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={testConnection}
                  disabled={testing || (provider.requiresKey && !apiKey)}
                  className="inline-flex items-center gap-2 rounded-xl border border-clay-300 bg-clay-50 px-4 py-2 text-xs font-bold text-clay-700 transition-colors hover:bg-clay-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {testing ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                  تست اتصال
                </button>
                {testResult && (
                  <span
                    className={`text-xs font-semibold ${
                      testResult.ok ? "text-emerald-600" : "text-red-600"
                    }`}
                  >
                    {testResult.message}
                  </span>
                )}
              </div>
            </div>
          )}

          {tab === "behavior" && (
            <div className="space-y-5">
              {/* دستور سیستم */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-bold text-ink-600">دستور سیستم (System Prompt)</label>
                  <button
                    type="button"
                    onClick={() => patch({ systemPrompt: DEFAULT_SYSTEM_PROMPT })}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-clay-600 hover:text-clay-700"
                  >
                    <RotateCcw size={12} /> بازگردانی پیش‌فرض
                  </button>
                </div>
                <textarea
                  value={draft.systemPrompt}
                  onChange={(e) => patch({ systemPrompt: e.target.value })}
                  rows={7}
                  className="w-full resize-y rounded-xl border border-cream-300 bg-cream-50 px-3.5 py-3 text-[13px] leading-7 text-ink-900 focus:border-clay-400 focus:ring-2 focus:ring-clay-500/15"
                />
                <p className="mt-1.5 text-[11px] leading-5 text-ink-400">
                  شخصیت و قواعد پاسخ‌دهی مدل را اینجا تعیین کن؛ مثلاً «همیشه کوتاه و رسمی جواب بده».
                </p>
              </div>

              {/* دما */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-bold text-ink-600">خلاقیت (Temperature)</label>
                  <span className="ltr rounded-md bg-cream-200 px-2 py-0.5 font-mono text-xs font-bold text-clay-700">
                    {draft.temperature.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={draft.temperature}
                  onChange={(e) => patch({ temperature: Number(e.target.value) })}
                  className="w-full accent-clay-500"
                />
                <div className="flex justify-between text-[10px] text-ink-400">
                  <span>دقیق و قطعی</span>
                  <span>متعادل</span>
                  <span>خلاق</span>
                </div>
              </div>

              {/* حداکثر توکن */}
              <div>
                <label className="mb-2 block text-xs font-bold text-ink-600">
                  حداکثر طول پاسخ (Max Tokens)
                </label>
                <input
                  type="number"
                  min={256}
                  max={32000}
                  step={256}
                  value={draft.maxTokens}
                  onChange={(e) => patch({ maxTokens: Math.max(256, Math.min(32000, Number(e.target.value) || 4096)) })}
                  dir="ltr"
                  className="ltr w-full rounded-xl border border-cream-300 bg-cream-50 px-3 py-2.5 font-mono text-xs text-ink-900 focus:border-clay-400 focus:ring-2 focus:ring-clay-500/15"
                />
              </div>

              {/* سوییچ‌ها */}
              <div className="space-y-2.5">
                <Toggle
                  label="حالت فکر کردن (Extended Thinking)"
                  description="برای مدل‌های Claude 4 به بالا — خلاصه‌ی فرایند استدلال مدل قبل از پاسخ نمایش داده می‌شود"
                  checked={draft.thinking}
                  onChange={(v) => patch({ thinking: v })}
                />
              </div>
            </div>
          )}
        </div>

        {/* پانوشت */}
        <div className="flex items-center justify-between gap-3 border-t border-cream-200 bg-cream-100/60 px-5 py-3.5">
          <button
            type="button"
            onClick={() => setDraft({ ...DEFAULT_SETTINGS })}
            className="text-xs font-semibold text-ink-500 hover:text-ink-800"
          >
            بازنشانی همه تنظیمات
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2.5 text-sm font-semibold text-ink-600 transition-colors hover:bg-cream-200"
            >
              انصراف
            </button>
            <button
              type="button"
              onClick={save}
              className="inline-flex items-center gap-2 rounded-xl bg-clay-500 px-5 py-2.5 text-sm font-bold text-white shadow-sm shadow-clay-600/30 transition-all hover:bg-clay-600 active:scale-[0.98]"
            >
              <Save size={15} /> ذخیره تنظیمات
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Toggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-cream-300 bg-cream-50 px-4 py-3">
      <span>
        <span className="block text-sm font-semibold text-ink-800">{label}</span>
        {description && <span className="mt-0.5 block text-[11px] leading-5 text-ink-400">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
          checked ? "bg-clay-500" : "bg-cream-400"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
            checked ? "left-0.5" : "right-0.5"
          }`}
        />
      </button>
    </label>
  );
}
