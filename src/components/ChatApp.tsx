"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Menu,
  MessageSquarePlus,
  PanelRightOpen,
  Sparkles,
  SquarePen,
  BookOpen,
  Code2,
  PenLine,
  Lightbulb,
  ArrowDown,
} from "lucide-react";
import { Sidebar } from "./Sidebar";
import { Composer } from "./Composer";
import { MessageBubble } from "./MessageBubble";
import { SettingsModal } from "./SettingsModal";
import { PROVIDERS } from "@/lib/providers";
import {
  DEFAULT_SETTINGS,
  deriveTitle,
  loadActiveId,
  loadConversations,
  loadSettings,
  newConversation,
  saveActiveId,
  saveConversations,
  saveSettings,
  uid,
} from "@/lib/storage";
import type { Attachment, Conversation, Message, Settings, StreamEvent } from "@/lib/types";

const EMPTY_CONV = newConversation();

export function ChatApp() {
  const [hydrated, setHydrated] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [thinkingText, setThinkingText] = useState("");
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const toastTimer = useRef<number | null>(null);
  const conversationsRef = useRef<Conversation[]>([]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  /* ------------------------------ بارگذاری اولیه ------------------------------ */
  useEffect(() => {
    const convs = loadConversations();
    const s = loadSettings();
    const savedActive = loadActiveId();
    setSettings(s);
    if (convs.length === 0) {
      const c = newConversation();
      setConversations([c]);
      setActiveId(c.id);
    } else {
      setConversations(convs);
      setActiveId(convs.some((c) => c.id === savedActive) ? savedActive : [...convs].sort((a, b) => b.updatedAt - a.updatedAt)[0].id);
    }
    setHydrated(true);
  }, []);

  /* ------------------------------ ذخیره‌سازی ------------------------------ */
  // نوشتن در localStorage با تأخیر کوتاه تا در زمان استریم، هر تکه باعث ذخیره‌ی سنگین نشود
  useEffect(() => {
    if (!hydrated) return;
    const t = window.setTimeout(() => saveConversations(conversations), 350);
    return () => window.clearTimeout(t);
  }, [conversations, hydrated]);

  useEffect(() => {
    if (hydrated) saveSettings(settings);
  }, [settings, hydrated]);

  useEffect(() => {
    if (hydrated) saveActiveId(activeId);
  }, [activeId, hydrated]);

  useEffect(() => {
    const onUnload = () => saveConversations(conversationsRef.current);
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  const activeConversation = useMemo(() => {
    if (!hydrated || !activeId) return null;
    return conversations.find((c) => c.id === activeId) ?? null;
  }, [conversations, activeId, hydrated]);

  const messages = activeConversation?.messages ?? EMPTY_CONV.messages;

  /* ------------------------------ اسکرول ------------------------------ */
  const scrollToBottom = useCallback((smooth = true) => {
    bottomRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "end" });
  }, []);

  useEffect(() => {
    if (stickToBottomRef.current) scrollToBottom(false);
  }, [messages, thinkingText, scrollToBottom]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distance < 120;
    setShowScrollDown(distance > 260);
  };

  /* ------------------------------ اعلان کوچک ------------------------------ */
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  /* ------------------------------ عملیات گفت‌وگو ------------------------------ */
  const updateConversation = useCallback((id: string, fn: (c: Conversation) => Conversation) => {
    setConversations((prev) => prev.map((c) => (c.id === id ? fn(c) : c)));
  }, []);

  const updateMessage = useCallback(
    (convId: string, msgId: string, fn: (m: Message) => Message) => {
      updateConversation(convId, (c) => ({
        ...c,
        messages: c.messages.map((m) => (m.id === msgId ? fn(m) : m)),
      }));
    },
    [updateConversation],
  );

  const handleNew = () => {
    if (busy) abortRef.current?.abort();
    const current = conversations.find((c) => c.id === activeId);
    if (current && current.messages.length === 0) {
      setSidebarOpen(false);
      return;
    }
    const fresh = newConversation();
    setConversations((prev) => [fresh, ...prev]);
    setActiveId(fresh.id);
    setInput("");
    setAttachments([]);
    setThinkingText("");
    setSidebarOpen(false);
    stickToBottomRef.current = true;
  };

  const handleSelect = (id: string) => {
    if (busy) abortRef.current?.abort();
    setActiveId(id);
    setThinkingText("");
    stickToBottomRef.current = true;
  };

  const handleDelete = (id: string) => {
    setConversations((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (id === activeId) {
        if (next.length > 0) setActiveId(next[0].id);
        else {
          const fresh = newConversation();
          setActiveId(fresh.id);
          return [fresh];
        }
      }
      return next;
    });
  };

  const handleRename = (id: string, title: string) => {
    updateConversation(id, (c) => ({ ...c, title }));
  };

  const handleTogglePin = (id: string) => {
    updateConversation(id, (c) => ({ ...c, pinned: !c.pinned }));
  };

  /* ------------------------------ ارسال و استریم ------------------------------ */

  const runCompletion = useCallback(
    async (convId: string, history: { role: "user" | "assistant"; content: string; attachments?: Attachment[] }[], assistantId: string) => {
      const provider = PROVIDERS[settings.provider];
      const apiKey = (settings.apiKeys[settings.provider] ?? "").trim();
      const controller = new AbortController();
      abortRef.current = controller;

      const finish = (patch: Partial<Message>) => {
        updateMessage(convId, assistantId, (m) => ({ ...m, ...patch }));
      };

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            provider: settings.provider,
            model: settings.model,
            apiKey,
            systemPrompt: settings.systemPrompt,
            temperature: settings.temperature,
            maxTokens: settings.maxTokens,
            thinking: settings.thinking,
            streaming: settings.streaming,
            messages: history.map((m) => ({
              role: m.role,
              content: m.content,
              attachments: m.attachments?.map((a) => ({
                name: a.name,
                mime: a.mime,
                size: a.size,
                content: a.content,
                isImage: a.isImage,
              })),
            })),
          }),
        });

        if (!res.ok) {
          let msg = `خطای سرور (${res.status})`;
          try {
            const j = await res.json();
            if (j?.error) msg = j.error;
          } catch {
            /* ignore */
          }
          finish({ error: msg });
          return;
        }

        const reader = res.body?.getReader();
        if (!reader) {
          finish({ error: "پاسخ سرور قابل خواندن نبود." });
          return;
        }

        const decoder = new TextDecoder();
        let buffer = "";
        let accumulated = "";
        let stopReason: string | undefined;
        let streamError: string | undefined;
        let frame = 0;

        const flushBuffer = () => {
          // پردازش خطوط SSE
          let idx: number;
          while ((idx = buffer.indexOf("\n")) !== -1) {
            const line = buffer.slice(0, idx).trim();
            buffer = buffer.slice(idx + 1);
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === "[DONE]") continue;
            try {
              const ev = JSON.parse(payload) as StreamEvent;
              if (ev.type === "text") {
                accumulated += ev.text;
                updateMessage(convId, assistantId, (m) => ({ ...m, content: accumulated }));
              } else if (ev.type === "thinking") {
                setThinkingText((t) => (t + ev.text).slice(-1500));
              } else if (ev.type === "error") {
                streamError = ev.message;
              } else if (ev.type === "done") {
                stopReason = ev.stopReason;
              }
            } catch {
              /* خط ناقص */
            }
          }
        };

        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          flushBuffer();
          frame++;
        }
        buffer += decoder.decode();
        flushBuffer();

        if (streamError) {
          finish({ content: accumulated, stopReason, error: streamError, model: settings.model });
        } else {
          finish({ content: accumulated, stopReason, model: settings.model });
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          updateMessage(convId, assistantId, (m) => ({
            ...m,
            stopReason: "aborted",
            content: m.content || "_(توقف توسط کاربر)_",
          }));
        } else {
          const msg =
            err instanceof Error && /fetch|network/i.test(err.message)
              ? "ارتباط با سرور برقرار نشد. مطمئن شو سرور در حال اجراست."
              : err instanceof Error
                ? err.message
                : "خطای ناشناخته";
          finish({ error: msg });
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setBusy(false);
        setThinkingText("");
        stickToBottomRef.current = true;
        window.setTimeout(() => scrollToBottom(true), 30);
      }
    },
    [settings, updateMessage, scrollToBottom],
  );

  const sendMessage = useCallback(
    async (text?: string, opts?: { replaceAssistantId?: string }) => {
      const content = (text ?? input).trim();
      const atts = text ? [] : attachments;
      if ((!content && atts.length === 0) || busy) return;

      let convId = activeId;
      let baseConv = activeConversation;

      // اگر گفت‌وگوی فعال خالی است همان را استفاده کن، در غیر این صورت مطمئن شو وجود دارد
      if (!convId || !baseConv) {
        const fresh = newConversation();
        setConversations((prev) => [fresh, ...prev]);
        setActiveId(fresh.id);
        convId = fresh.id;
        baseConv = fresh;
      }

      const userMsg: Message = {
        id: uid(),
        role: "user",
        content,
        attachments: atts.length ? atts : undefined,
        createdAt: Date.now(),
      };

      const assistantId = opts?.replaceAssistantId ?? uid();
      const assistantMsg: Message = {
        id: assistantId,
        role: "assistant",
        content: "",
        createdAt: Date.now(),
      };

      // تاریخچه‌ی ارسالی به مدل از روی وضعیت فعلی ساخته می‌شود
      const priorMsgs = baseConv.messages.filter(
        (m) => m.id !== opts?.replaceAssistantId && m.content.trim(),
      );
      const historyForApi: { role: "user" | "assistant"; content: string; attachments?: Attachment[] }[] =
        [
          ...priorMsgs.map((m) => ({ role: m.role, content: m.content, attachments: m.attachments })),
          { role: "user" as const, content, attachments: atts.length ? atts : undefined },
        ];

      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== convId) return c;
          let msgs = c.messages;
          if (opts?.replaceAssistantId) {
            msgs = msgs.filter((m) => m.id !== opts.replaceAssistantId);
          }
          msgs = [...msgs, userMsg, assistantMsg];
          return {
            ...c,
            title: c.messages.length === 0 ? deriveTitle(content || atts[0]?.name || "گفت‌وگو") : c.title,
            messages: msgs,
            updatedAt: Date.now(),
          };
        }),
      );

      setInput("");
      setAttachments([]);
      setThinkingText("");
      setBusy(true);
      stickToBottomRef.current = true;
      window.setTimeout(() => scrollToBottom(false), 20);

      // صبر کوتاه تا state به‌روز شود؛ سپس با history ساخته‌شده درخواست بزن
      await new Promise((r) => window.setTimeout(r, 0));
      await runCompletion(convId, historyForApi, assistantId);
    },
    [input, attachments, busy, activeId, activeConversation, runCompletion, scrollToBottom],
  );

  const stopGeneration = () => {
    abortRef.current?.abort();
  };

  const regenerate = () => {
    if (!activeConversation || busy) return;
    const msgs = activeConversation.messages;
    const lastAssistantIdx = [...msgs].reverse().findIndex((m) => m.role === "assistant");
    if (lastAssistantIdx === -1) return;
    const idx = msgs.length - 1 - lastAssistantIdx;
    const lastAssistant = msgs[idx];
    // پیام کاربر قبلی را پیدا کن
    let userIdx = idx - 1;
    while (userIdx >= 0 && msgs[userIdx].role !== "user") userIdx--;
    if (userIdx < 0) return;
    const userMsg = msgs[userIdx];

    setBusy(true);
    const history = msgs
      .slice(0, userIdx + 1)
      .filter((m) => m.content.trim())
      .map((m) => ({ role: m.role, content: m.content, attachments: m.attachments }));

    // پیام‌های قبلی (تا خود پیام کاربر) حفظ می‌شوند و دستیار جدید جایگزین پاسخ قبلی می‌شود
    const convId = activeConversation.id;
    const assistantId = uid();
    setConversations((prev) =>
      prev.map((c) =>
        c.id === convId
          ? {
              ...c,
              messages: [
                ...c.messages.slice(0, userIdx + 1),
                { id: assistantId, role: "assistant", content: "", createdAt: Date.now(), model: settings.model },
              ],
              updatedAt: Date.now(),
            }
          : c,
      ),
    );
    setThinkingText("");
    stickToBottomRef.current = true;
    void userMsg;
    window.setTimeout(() => void runCompletion(convId, history, assistantId), 0);
  };

  const editAndResend = (msgId: string, newContent: string) => {
    if (!activeConversation || busy) return;
    const msgs = activeConversation.messages;
    const idx = msgs.findIndex((m) => m.id === msgId);
    if (idx === -1) return;
    const target = msgs[idx];
    const history = msgs
      .slice(0, idx)
      .filter((m) => m.content.trim())
      .map((m) => ({ role: m.role, content: m.content, attachments: m.attachments }));
    history.push({ role: "user", content: newContent, attachments: target.attachments });

    const convId = activeConversation.id;
    const assistantId = uid();
    const updatedUser: Message = { ...target, content: newContent, createdAt: Date.now() };
    const assistantMsg: Message = { id: assistantId, role: "assistant", content: "", createdAt: Date.now() };

    setConversations((prev) =>
      prev.map((c) =>
        c.id === convId
          ? { ...c, messages: [...c.messages.slice(0, idx), updatedUser, assistantMsg], updatedAt: Date.now() }
          : c,
      ),
    );
    setBusy(true);
    setThinkingText("");
    stickToBottomRef.current = true;
    window.setTimeout(() => void runCompletion(convId, history, assistantId), 0);
  };

  const deleteMessage = (msgId: string) => {
    if (!activeConversation) return;
    updateConversation(activeConversation.id, (c) => ({
      ...c,
      messages: c.messages.filter((m) => m.id !== msgId),
    }));
  };

  const handleSuggestion = (text: string) => {
    setInput(text);
    if (text.trim()) void sendMessage(text);
  };

  /* ------------------------------ میانبرهای صفحه‌کلید ------------------------------ */
  const handleNewRef = useRef(handleNew);
  handleNewRef.current = handleNew;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        handleNewRef.current();
      }
      if (mod && e.key === ",") {
        e.preventDefault();
        setSettingsOpen(true);
      }
      if (e.key === "Escape") {
        abortRef.current?.abort();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!hydrated) {
    return (
      <div className="bg-paper flex h-dvh items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-ink-400">
          <div className="flex h-12 w-12 animate-pulse items-center justify-center rounded-2xl bg-gradient-to-br from-clay-400 to-clay-600 text-white shadow-lg">
            <Sparkles size={22} />
          </div>
          <span className="text-sm font-medium">در حال آماده‌سازی رایان…</span>
        </div>
      </div>
    );
  }

  const provider = PROVIDERS[settings.provider];
  const isEmpty = messages.length === 0;
  const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id;

  return (
    <div className="bg-paper flex h-dvh overflow-hidden" dir="rtl">
      <Sidebar
        conversations={conversations}
        activeId={activeId}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onSelect={handleSelect}
        onNew={handleNew}
        onDelete={handleDelete}
        onRename={handleRename}
        onTogglePin={handleTogglePin}
        onOpenSettings={() => setSettingsOpen(true)}
        providerLabel={`${provider.nameFa} · ${settings.model}`}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        {/* نوار بالا */}
        <header className="flex items-center justify-between gap-2 border-b border-cream-300/70 bg-cream-50/80 px-3 py-2.5 backdrop-blur-md sm:px-5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg p-2 text-ink-500 transition-colors hover:bg-cream-200 hover:text-ink-800 lg:hidden"
              aria-label="باز کردن نوار کناری"
            >
              <Menu size={19} />
            </button>
            <button
              type="button"
              onClick={handleNew}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-semibold text-ink-700 transition-colors hover:bg-cream-200"
              title="گفت‌وگوی جدید (Ctrl+K)"
            >
              <SquarePen size={17} className="hidden text-clay-600 sm:block" />
              <span className="hidden sm:inline">گفت‌وگوی جدید</span>
              <MessageSquarePlus size={17} className="text-clay-600 sm:hidden" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex max-w-[55%] items-center gap-2 rounded-full border border-cream-300 bg-cream-50 px-3 py-1.5 shadow-sm transition-colors hover:border-clay-300 hover:bg-clay-50"
            title="تغییر مدل و سرویس"
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                settings.provider === "demo"
                  ? "bg-amber-400"
                  : (settings.apiKeys[settings.provider] ?? "").trim()
                    ? "bg-emerald-500"
                    : "bg-red-400"
              }`}
            />
            <span className="ltr truncate text-xs font-semibold text-ink-700">{settings.model}</span>
            <ChevronDown size={14} className="shrink-0 text-ink-400" />
          </button>

          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="hidden items-center gap-1.5 rounded-lg p-2 text-ink-500 transition-colors hover:bg-cream-200 hover:text-ink-800"
            aria-label="نوار کناری"
            title="نوار کناری"
          >
            <PanelRightOpen size={19} />
          </button>
        </header>

        {/* ناحیه پیام‌ها */}
        <div ref={scrollRef} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-y-auto">
          {isEmpty ? (
            <EmptyState
              providerName={provider.nameFa}
              isDemo={settings.provider === "demo"}
              onSuggestion={handleSuggestion}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          ) : (
            <div className="mx-auto w-full max-w-3xl space-y-7 px-3 py-6 sm:px-4">
              {messages.map((m, i) => {
                const streaming = busy && m.role === "assistant" && m.id === lastAssistantId && i === messages.length - 1;
                return (
                  <MessageBubble
                    key={m.id}
                    message={m}
                    isStreaming={streaming}
                    isLast={m.role === "assistant" && m.id === lastAssistantId && !busy}
                    onRegenerate={regenerate}
                    onEdit={m.role === "user" ? (c) => editAndResend(m.id, c) : undefined}
                    onDelete={() => deleteMessage(m.id)}
                  />
                );
              })}

              {busy && thinkingText && (
                <div className="flex items-start gap-3">
                  <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ink-200 text-ink-600">
                    <Sparkles size={15} />
                  </div>
                  <div className="max-h-40 min-w-0 flex-1 overflow-y-auto rounded-2xl rounded-tl-md border border-cream-300 bg-cream-100/70 px-4 py-3 text-xs leading-6 text-ink-500">
                    <div className="mb-1 font-bold text-ink-600">در حال فکر کردن…</div>
                    <p className="whitespace-pre-wrap">{thinkingText}</p>
                  </div>
                </div>
              )}

              {busy && messages[messages.length - 1]?.role === "user" && (
                <div className="flex items-start gap-3">
                  <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-clay-400 to-clay-600 text-white shadow-sm">
                    <Sparkles size={15} />
                  </div>
                  <div className="typing-dots flex h-8 items-center px-1">
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
              )}

              <div ref={bottomRef} className="h-1" />
            </div>
          )}

          {showScrollDown && (
            <button
              type="button"
              onClick={() => {
                stickToBottomRef.current = true;
                scrollToBottom(true);
              }}
              className="sticky bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center justify-center rounded-full border border-cream-300 bg-cream-50 p-2 text-ink-600 shadow-lg transition-transform hover:scale-105"
              aria-label="رفتن به پایین"
            >
              <ArrowDown size={17} />
            </button>
          )}
        </div>

        {/* ورودی */}
        <Composer
          value={input}
          onChange={setInput}
          attachments={attachments}
          onAttachmentsChange={setAttachments}
          onSend={() => void sendMessage()}
          onStop={stopGeneration}
          busy={busy}
          settings={settings}
          onSettingsChange={(p) => setSettings((s) => ({ ...s, ...p }))}
          onOpenSettings={() => setSettingsOpen(true)}
          onSuggestion={(t) => void sendMessage(t)}
          showSuggestions={isEmpty}
        />
      </main>

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={(s) => {
          setSettings(s);
          showToast("تنظیمات ذخیره شد ✅");
        }}
      />

      {toast && (
        <div className="fixed bottom-6 left-1/2 z-[80] -translate-x-1/2 animate-fade-up rounded-full bg-ink-900 px-5 py-2.5 text-sm font-semibold text-cream-50 shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}

/* ------------------------------ صفحه خالی ------------------------------ */

function EmptyState({
  providerName,
  isDemo,
  onSuggestion,
  onOpenSettings,
}: {
  providerName: string;
  isDemo: boolean;
  onSuggestion: (t: string) => void;
  onOpenSettings: () => void;
}) {
  const cards = [
    { icon: <Code2 size={19} />, title: "نوشتن کد", desc: "تابع، اسکریپت یا کامپوننت کامل بنویس", prompt: "یک تابع پایتون برای محاسبه اعداد اول بنویس" },
    { icon: <PenLine size={19} />, title: "نویسندگی", desc: "متن، ایمیل، کپشن و مقاله‌ی روان", prompt: "یک متن معرفی کوتاه برای یک کافه بنویس" },
    { icon: <Lightbulb size={19} />, title: "ایده‌پردازی", desc: "طوفان فکری برای پروژه و کسب‌وکار", prompt: "چند ایده برای اسم یک استارتاپ هوش مصنوعی بده" },
    { icon: <BookOpen size={19} />, title: "توضیح مفاهیم", desc: "ساده و قدم‌به‌قدم یاد بگیر", prompt: "هوش مصنوعی را خیلی ساده توضیح بده" },
  ];

  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col items-center justify-center px-4 py-10">
      <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-clay-400 to-clay-600 text-white shadow-xl shadow-clay-600/30">
        <Sparkles size={30} strokeWidth={2} />
      </div>
      <h1 className="text-center text-2xl font-extrabold text-ink-900 sm:text-3xl">
        سلام! من <span className="text-clay-600">رایان</span> هستم
      </h1>
      <p className="mt-2 text-center text-sm leading-7 text-ink-500">
        دستیار هوشمند فارسی‌زبان — بپرس، بنویس، کد بزن و ایده بساز.
      </p>

      {isDemo && (
        <button
          type="button"
          onClick={onOpenSettings}
          className="mt-4 flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-4 py-1.5 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100"
        >
          <span className="h-2 w-2 rounded-full bg-amber-400" />
          حالت نمایشی فعال است — برای گفت‌وگوی واقعی کلید API کلاد را وصل کن
        </button>
      )}

      <div className="mt-7 grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
        {cards.map((c) => (
          <button
            key={c.title}
            type="button"
            onClick={() => onSuggestion(c.prompt)}
            className="group flex items-start gap-3 rounded-2xl border border-cream-300 bg-cream-50 p-4 text-start shadow-sm transition-all hover:-translate-y-0.5 hover:border-clay-300 hover:bg-clay-50 hover:shadow-md"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-clay-100 text-clay-600 transition-colors group-hover:bg-clay-500 group-hover:text-white">
              {c.icon}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-bold text-ink-900">{c.title}</span>
              <span className="mt-0.5 block text-xs leading-6 text-ink-500">{c.desc}</span>
            </span>
          </button>
        ))}
      </div>

      <p className="mt-6 text-[11px] text-ink-400">سرویس فعال: {providerName}</p>
    </div>
  );
}
