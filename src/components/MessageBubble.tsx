"use client";

import { useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  FileText,
  Pencil,
  RefreshCw,
  Sparkles,
  Trash2,
  User,
} from "lucide-react";
import { Markdown } from "./Markdown";
import type { Message } from "@/lib/types";

interface MessageBubbleProps {
  message: Message;
  isStreaming?: boolean;
  isLast?: boolean;
  onRegenerate?: () => void;
  onEdit?: (content: string) => void;
  onDelete?: () => void;
}

export function MessageBubble({
  message,
  isStreaming,
  isLast,
  onRegenerate,
  onEdit,
  onDelete,
}: MessageBubbleProps) {
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  const isUser = message.role === "user";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* ignore */
    }
  };

  if (isUser) {
    return (
      <div className="group flex animate-fade-up items-start gap-3">
        <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ink-800 text-cream-50 shadow-sm">
          <User size={15} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-start">
          {editing ? (
            <div className="w-full rounded-2xl rounded-tr-md border border-clay-400 bg-cream-50 p-3 shadow-sm">
              <textarea
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={Math.min(8, Math.max(2, draft.split("\n").length))}
                className="w-full resize-none bg-transparent text-[0.95rem] leading-8 text-ink-900"
              />
              <div className="mt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setDraft(message.content);
                  }}
                  className="rounded-lg px-3 py-1.5 text-xs font-medium text-ink-500 hover:bg-cream-200"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const v = draft.trim();
                    setEditing(false);
                    if (v && v !== message.content) onEdit?.(v);
                  }}
                  className="rounded-lg bg-clay-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-clay-600"
                >
                  ارسال دوباره
                </button>
              </div>
            </div>
          ) : (
            <div className="max-w-[92%] rounded-2xl rounded-tr-md bg-cream-200/80 px-4 py-3 text-[0.95rem] leading-8 text-ink-900 ring-1 ring-cream-300/70">
              {message.attachments && message.attachments.length > 0 && (
                <div className="mb-2.5 flex flex-wrap gap-2">
                  {message.attachments.map((a, i) =>
                    a.isImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={i}
                        src={a.content}
                        alt={a.name}
                        className="max-h-44 max-w-[220px] rounded-xl border border-cream-300 object-cover"
                      />
                    ) : (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-cream-300 bg-cream-50 px-2.5 py-1.5 text-xs font-medium text-ink-700"
                      >
                        <FileText size={13} className="text-clay-600" />
                        {a.name}
                      </span>
                    ),
                  )}
                </div>
              )}
              <p className="whitespace-pre-wrap break-words">{message.content}</p>
            </div>
          )}

          {!editing && (
            <div className="mt-1 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
              <button
                type="button"
                onClick={copy}
                title="کپی"
                className="rounded-md p-1.5 text-ink-400 hover:bg-cream-200 hover:text-ink-700"
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </button>
              {onEdit && (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  title="ویرایش"
                  className="rounded-md p-1.5 text-ink-400 hover:bg-cream-200 hover:text-ink-700"
                >
                  <Pencil size={14} />
                </button>
              )}
              {onDelete && (
                <button
                  type="button"
                  onClick={onDelete}
                  title="حذف"
                  className="rounded-md p-1.5 text-ink-400 hover:bg-cream-200 hover:text-red-600"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // پیام دستیار
  return (
    <div className="group flex animate-fade-up items-start gap-3">
      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-clay-400 to-clay-600 text-white shadow-sm shadow-clay-600/25">
        <Sparkles size={15} />
      </div>
      <div className="min-w-0 flex-1">
        {message.error ? (
          <div className="flex items-start gap-2.5 rounded-2xl rounded-tl-md border border-red-200 bg-red-50 px-4 py-3 text-sm leading-7 text-red-700">
            <AlertCircle size={17} className="mt-1 shrink-0" />
            <div>
              <div className="font-bold">خطا در دریافت پاسخ</div>
              <div className="text-red-600">{message.error}</div>
            </div>
          </div>
        ) : message.content ? (
          <div className={`text-ink-800 ${isStreaming ? "streaming-caret" : ""}`}>
            <Markdown content={message.content} />
          </div>
        ) : isStreaming ? (
          <div className="typing-dots flex h-8 items-center px-1">
            <span />
            <span />
            <span />
          </div>
        ) : null}

        {!isStreaming && message.content && !message.error && (
          <div className="mt-2 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              onClick={copy}
              title="کپی پاسخ"
              className="rounded-md p-1.5 text-ink-400 hover:bg-cream-200 hover:text-ink-700"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
            </button>
            {isLast && onRegenerate && (
              <button
                type="button"
                onClick={onRegenerate}
                title="تولید دوباره"
                className="rounded-md p-1.5 text-ink-400 hover:bg-cream-200 hover:text-ink-700"
              >
                <RefreshCw size={14} />
              </button>
            )}
            {message.model && (
              <span className="ltr mr-1 text-[11px] font-medium text-ink-300">{message.model}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
