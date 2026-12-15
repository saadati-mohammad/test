"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import {
  ArrowUp,
  ChevronDown,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Square,
  X,
  Zap,
} from "lucide-react";
import { fileToAttachment, formatBytes, uid } from "@/lib/storage";
import { PROVIDERS, PROVIDER_ORDER } from "@/lib/providers";
import type { Attachment, ProviderId, Settings } from "@/lib/types";

interface ComposerProps {
  value: string;
  onChange: (v: string) => void;
  attachments: Attachment[];
  onAttachmentsChange: (a: Attachment[]) => void;
  onSend: () => void;
  onStop: () => void;
  busy: boolean;
  settings: Settings;
  onSettingsChange: (s: Partial<Settings>) => void;
  onOpenSettings: () => void;
  onSuggestion?: (text: string) => void;
  showSuggestions?: boolean;
}

const SUGGESTIONS = [
  { icon: "💻", text: "یک تابع پایتون برای محاسبه اعداد اول بنویس" },
  { icon: "🧮", text: "(120 * 0.2) + 45 را حساب کن" },
  { icon: "✍️", text: "یک متن معرفی کوتاه برای یک کافه بنویس" },
  { icon: "💡", text: "چند ایده برای اسم یک استارتاپ هوش مصنوعی بده" },
];

export function Composer({
  value,
  onChange,
  attachments,
  onAttachmentsChange,
  onSend,
  onStop,
  busy,
  settings,
  onSettingsChange,
  onOpenSettings,
  onSuggestion,
  showSuggestions,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [modelMenu, setModelMenu] = useState(false);
  const [providerMenu, setProviderMenu] = useState(false);

  const provider = PROVIDERS[settings.provider];

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [value]);

  const addFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    const next: Attachment[] = [];
    for (const file of list) {
      if (file.size > 8 * 1024 * 1024) continue;
      try {
        const a = await fileToAttachment(file);
        next.push(a);
      } catch {
        /* ignore unreadable file */
      }
    }
    if (next.length) onAttachmentsChange([...attachments, ...next]);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!busy && (value.trim() || attachments.length)) onSend();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = e.clipboardData?.files;
    if (files && files.length > 0) {
      const imageFiles = Array.from(files).filter((f) => f.type.startsWith("image/"));
      if (imageFiles.length) {
        e.preventDefault();
        void addFiles(imageFiles);
      }
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer?.files?.length) void addFiles(e.dataTransfer.files);
  };

  const providerKeyReady =
    !provider.requiresKey || Boolean((settings.apiKeys[settings.provider] ?? "").trim());

  const switchProvider = (id: ProviderId) => {
    const p = PROVIDERS[id];
    onSettingsChange({ provider: id, model: p.models[0] });
    setProviderMenu(false);
    setModelMenu(false);
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-3 pb-4 sm:px-4">
      {showSuggestions && (
        <div className="no-scrollbar mb-3 flex gap-2 overflow-x-auto pb-1">
          {SUGGESTIONS.map((s) => (
            <button
              key={s.text}
              type="button"
              onClick={() => onSuggestion?.(s.text)}
              className="flex shrink-0 items-center gap-2 rounded-xl border border-cream-300 bg-cream-50 px-3.5 py-2 text-[13px] font-medium text-ink-700 shadow-sm transition-all hover:-translate-y-0.5 hover:border-clay-300 hover:bg-clay-50 hover:text-clay-800"
            >
              <span>{s.icon}</span>
              <span>{s.text}</span>
            </button>
          ))}
        </div>
      )}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`relative rounded-2xl border bg-cream-50 shadow-lg shadow-ink-950/[0.06] transition-all ${
          dragging
            ? "border-clay-500 ring-4 ring-clay-500/15"
            : "border-cream-300 focus-within:border-clay-400 focus-within:ring-4 focus-within:ring-clay-500/10"
        }`}
      >
        {dragging && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-clay-50/90 text-sm font-bold text-clay-700">
            فایل را رها کن تا پیوست شود 📎
          </div>
        )}

        {/* پیوست‌ها */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 border-b border-cream-200 px-4 pt-3.5 pb-3">
            {attachments.map((a) => (
              <div
                key={a.name + a.size + uid().slice(0, 0)}
                className="group relative flex items-center gap-2 rounded-xl border border-cream-300 bg-cream-100 p-1.5 pr-2.5"
              >
                {a.isImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.content} alt={a.name} className="h-10 w-10 rounded-lg object-cover" />
                ) : (
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-clay-100 text-clay-600">
                    <FileText size={18} />
                  </span>
                )}
                <div className="max-w-[140px]">
                  <div className="truncate text-xs font-semibold text-ink-800">{a.name}</div>
                  <div className="text-[10px] text-ink-400">{formatBytes(a.size)}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onAttachmentsChange(attachments.filter((x) => x !== a))}
                  className="rounded-full bg-cream-50 p-1 text-ink-400 shadow-sm transition-colors hover:bg-red-50 hover:text-red-600"
                  aria-label={`حذف ${a.name}`}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* ورودی متن */}
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          rows={1}
          placeholder="پیامت را اینجا بنویس… (Enter برای ارسال، Shift+Enter برای خط جدید)"
          className="max-h-[220px] w-full resize-none bg-transparent px-4 pt-4 pb-2 text-[0.95rem] leading-8 text-ink-900 placeholder:text-ink-300"
        />

        {/* نوار ابزار */}
        <div className="flex items-center justify-between gap-2 px-3 pb-3">
          <div className="flex items-center gap-1">
            {/* پیوست */}
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              title="پیوست فایل یا تصویر"
              className="rounded-lg p-2 text-ink-400 transition-colors hover:bg-cream-200 hover:text-ink-700"
            >
              <Paperclip size={18} />
            </button>
            <input
              ref={fileRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void addFiles(e.target.files);
                e.target.value = "";
              }}
            />

            {/* انتخاب سرویس */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProviderMenu((v) => !v);
                  setModelMenu(false);
                }}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  providerKeyReady
                    ? "text-ink-600 hover:bg-cream-200"
                    : "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                }`}
                title={providerKeyReady ? "تغییر سرویس هوش مصنوعی" : "کلید API وارد نشده — تنظیمات را باز کن"}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    settings.provider === "demo"
                      ? "bg-amber-400"
                      : providerKeyReady
                        ? "bg-emerald-500"
                        : "bg-red-400"
                  }`}
                />
                {provider.nameFa}
                <ChevronDown size={13} />
              </button>
              {providerMenu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setProviderMenu(false)} aria-hidden />
                  <div className="absolute bottom-full right-0 z-50 mb-2 w-64 overflow-hidden rounded-xl border border-cream-300 bg-cream-50 py-1.5 shadow-xl shadow-ink-950/10">
                    {PROVIDER_ORDER.map((id) => {
                      const p = PROVIDERS[id];
                      const ready = !p.requiresKey || Boolean((settings.apiKeys[id] ?? "").trim());
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => switchProvider(id)}
                          className={`flex w-full items-center gap-2.5 px-3 py-2 text-start text-[13px] transition-colors hover:bg-cream-200 ${
                            settings.provider === id ? "bg-clay-50 font-bold text-clay-800" : "text-ink-700"
                          }`}
                        >
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              id === "demo" ? "bg-amber-400" : ready ? "bg-emerald-500" : "bg-ink-300"
                            }`}
                          />
                          <span className="flex-1">{p.nameFa}</span>
                          {id === "demo" && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">رایگان</span>}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* انتخاب مدل */}
            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => {
                  setModelMenu((v) => !v);
                  setProviderMenu(false);
                }}
                className="flex max-w-[200px] items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-500 transition-colors hover:bg-cream-200 hover:text-ink-800"
                title="انتخاب مدل"
              >
                <Zap size={13} className="shrink-0 text-clay-500" />
                <span className="ltr truncate">{settings.model}</span>
                <ChevronDown size={13} className="shrink-0" />
              </button>
              {modelMenu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setModelMenu(false)} aria-hidden />
                  <div className="absolute bottom-full left-0 z-50 mb-2 max-h-72 w-64 overflow-y-auto rounded-xl border border-cream-300 bg-cream-50 py-1.5 shadow-xl shadow-ink-950/10">
                    {provider.models.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          onSettingsChange({ model: m });
                          setModelMenu(false);
                          if (!providerKeyReady) onOpenSettings();
                        }}
                        className={`ltr flex w-full items-center justify-between px-3 py-2 text-start font-mono text-xs transition-colors hover:bg-cream-200 ${
                          settings.model === m ? "bg-clay-50 font-bold text-clay-800" : "text-ink-700"
                        }`}
                      >
                        <span className="truncate">{m}</span>
                        {settings.model === m && <span className="text-clay-600">✓</span>}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setModelMenu(false);
                        onOpenSettings();
                      }}
                      className="mt-1 flex w-full items-center gap-2 border-t border-cream-200 px-3 py-2 text-start text-xs font-semibold text-clay-700 hover:bg-cream-200"
                    >
                      مدل‌های بیشتر / کلید API…
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* ارسال / توقف */}
          {busy ? (
            <button
              type="button"
              onClick={onStop}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-ink-800 text-white transition-all hover:bg-ink-900 active:scale-95"
              aria-label="توقف تولید"
              title="توقف"
            >
              <Square size={14} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onSend}
              disabled={!value.trim() && attachments.length === 0}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-clay-500 text-white shadow-sm shadow-clay-600/30 transition-all hover:bg-clay-600 disabled:cursor-not-allowed disabled:bg-cream-300 disabled:text-ink-300 disabled:shadow-none active:scale-95"
              aria-label="ارسال پیام"
              title="ارسال (Enter)"
            >
              <ArrowUp size={18} strokeWidth={2.5} />
            </button>
          )}
        </div>
      </div>

      <p className="mt-2 text-center text-[11px] leading-5 text-ink-400">
        رایان ممکن است اشتباه کند — پاسخ‌های مهم را بررسی کن.
        {!providerKeyReady && (
          <>
            {" "}
            <button
              type="button"
              onClick={onOpenSettings}
              className="font-bold text-clay-600 underline underline-offset-2 hover:text-clay-700"
            >
              کلید API را وارد کن
            </button>
          </>
        )}
      </p>
    </div>
  );
}
