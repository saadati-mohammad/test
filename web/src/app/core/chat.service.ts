import { Injectable, computed, inject, signal } from "@angular/core";
import { Subscription } from "rxjs";
import { ApiService } from "./api.service";
import { AppStore } from "./app.store";
import { AuthService } from "./auth.service";
import { ToastService } from "./toast.service";
import type { Attachment, Conversation, Message, StreamEvent } from "./models";

@Injectable({ providedIn: "root" })
export class ChatService {
  private readonly api = inject(ApiService);
  private readonly store = inject(AppStore);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  readonly messages = signal<Message[]>([]);
  readonly loadingConversation = signal(false);
  readonly busy = signal(false);
  readonly streamingMessageId = signal<string | null>(null);
  readonly pendingUserMessageId = signal<string | null>(null);
  readonly thinking = signal("");

  private streamSub: Subscription | null = null;

  readonly isEmpty = computed(() => this.messages().length === 0 && !this.loadingConversation());

  /* ------------------------------ باز کردن گفت‌وگو ------------------------------ */

  async openConversation(id: string | null): Promise<void> {
    this.stop();
    this.store.setActiveId(id);
    this.thinking.set("");
    if (!id) {
      this.messages.set([]);
      return;
    }
    this.loadingConversation.set(true);
    try {
      const res = await this.api.get<{ conversation: Conversation; messages: Message[] }>(
        `/api/conversations/${id}`,
      );
      this.messages.set(res.messages);
      this.store.upsertConversation(res.conversation);
    } catch {
      this.messages.set([]);
      this.toast.error("بارگذاری گفت‌وگو ناموفق بود");
    } finally {
      this.loadingConversation.set(false);
    }
  }

  newConversation(): void {
    this.stop();
    this.store.setActiveId(null);
    this.messages.set([]);
    this.thinking.set("");
    this.store.sidebarOpen.set(false);
  }

  /* ------------------------------ ارسال پیام ------------------------------ */

  send(content: string, attachments: Attachment[] = []): void {
    if (this.busy()) return;
    const text = content.trim();
    if (!text && attachments.length === 0) return;

    const settings = this.store.settings();
    const optimisticUser: Message = {
      id: `local-${crypto.randomUUID()}`,
      conversationId: this.store.activeId() ?? "",
      role: "user",
      content: text,
      model: null,
      provider: null,
      stopReason: null,
      inputTokens: null,
      outputTokens: null,
      latencyMs: null,
      attachments,
      createdAt: new Date().toISOString(),
    };

    const history = [
      ...this.messages()
        .filter((m) => m.content.trim().length > 0 && m.role !== "system")
        .map((m) => ({ role: m.role as "user" | "assistant", content: m.content, attachments: m.attachments })),
      { role: "user" as const, content: text, attachments },
    ];

    this.messages.update((list) => [...list, optimisticUser]);
    this.thinking.set("");
    this.busy.set(true);

    const payload = {
      conversationId: this.store.activeId(),
      provider: settings.provider,
      model: settings.model,
      messages: history,
      temperature: settings.temperature,
      maxTokens: settings.maxTokens,
      thinking: settings.thinking,
    };

    this.streamChat(payload, optimisticUser.id);
  }

  private streamChat(payload: unknown, optimisticUserId: string): void {
    let assistantId: string | null = null;
    let accumulated = "";
    const settings = this.store.settings();

    // پیام دستیار موقت
    const ensureAssistant = (): string => {
      if (assistantId) return assistantId;
      assistantId = `local-${crypto.randomUUID()}`;
      const placeholder: Message = {
        id: assistantId,
        conversationId: this.store.activeId() ?? "",
        role: "assistant",
        content: "",
        model: settings.model,
        provider: settings.provider,
        stopReason: null,
        inputTokens: null,
        outputTokens: null,
        latencyMs: null,
        attachments: [],
        createdAt: new Date().toISOString(),
      };
      this.messages.update((list) => [...list, placeholder]);
      this.streamingMessageId.set(assistantId);
      return assistantId;
    };

    this.streamSub = this.api.streamChat(payload).subscribe({
      next: (ev: StreamEvent) => {
        if (ev.type === "meta") {
          if (ev.conversationId) {
            const firstTime = this.store.activeId() !== ev.conversationId;
            this.store.setActiveId(ev.conversationId);
            // پیام کاربر موقت را با id واقعی جایگزین کن
            this.messages.update((list) =>
              list.map((m) => (m.id === optimisticUserId ? { ...m, id: ev.userMessageId, conversationId: ev.conversationId! } : m)),
            );
            if (firstTime) void this.refreshConversations();
          }
          return;
        }
        if (ev.type === "text") {
          accumulated += ev.text;
          const id = ensureAssistant();
          this.messages.update((list) => list.map((m) => (m.id === id ? { ...m, content: accumulated } : m)));
          return;
        }
        if (ev.type === "thinking") {
          this.thinking.update((t) => (t + ev.text).slice(-1500));
          return;
        }
        if (ev.type === "error") {
          const id = ensureAssistant();
          this.messages.update((list) =>
            list.map((m) => (m.id === id ? { ...m, content: accumulated, stopReason: "error" } : m)),
          );
          this.toast.error(ev.message);
          return;
        }
        if (ev.type === "done") {
          const id = assistantId ?? ensureAssistant();
          this.messages.update((list) =>
            list.map((m) =>
              m.id === id
                ? {
                    ...m,
                    content: accumulated || m.content,
                    stopReason: ev.stopReason ?? "end_turn",
                    inputTokens: ev.inputTokens ?? null,
                    outputTokens: ev.outputTokens ?? null,
                  }
                : m,
            ),
          );
          const used = this.auth.user()?.usage.tokensUsed ?? 0;
          if (ev.inputTokens || ev.outputTokens) {
            this.auth.refreshUsage(used + (ev.inputTokens ?? 0) + (ev.outputTokens ?? 0));
          }
        }
      },
      complete: () => {
        this.busy.set(false);
        this.streamingMessageId.set(null);
        this.thinking.set("");
        this.streamSub = null;
        void this.refreshConversations();
      },
      error: () => {
        this.busy.set(false);
        this.streamingMessageId.set(null);
        this.streamSub = null;
      },
    });
  }

  stop(): void {
    if (this.streamSub) {
      this.streamSub.unsubscribe();
      this.streamSub = null;
    }
    if (this.busy()) {
      this.busy.set(false);
      this.streamingMessageId.set(null);
      this.thinking.set("");
    }
  }

  async regenerate(): Promise<void> {
    if (this.busy()) return;
    const msgs = this.messages();
    // آخرین پیام دستیار و پیام کاربرِ قبل از آن را حذف کن
    let lastAssistant = -1;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i]?.role === "assistant") {
        lastAssistant = i;
        break;
      }
    }
    if (lastAssistant === -1) return;
    let lastUser = -1;
    for (let i = lastAssistant - 1; i >= 0; i--) {
      if (msgs[i]?.role === "user") {
        lastUser = i;
        break;
      }
    }
    if (lastUser === -1) return;
    const userMsg = msgs[lastUser]!;
    const kept = msgs.slice(0, lastUser);
    this.messages.set(kept);
    const settings = this.store.settings();
    const history = [
      ...kept.map((m) => ({ role: m.role as "user" | "assistant", content: m.content, attachments: m.attachments })),
      { role: "user" as const, content: userMsg.content, attachments: userMsg.attachments },
    ];
    this.messages.update((list) => [...list, { ...userMsg }]);
    this.busy.set(true);
    this.streamChat(
      {
        conversationId: this.store.activeId(),
        provider: settings.provider,
        model: settings.model,
        messages: history,
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
        thinking: settings.thinking,
      },
      userMsg.id,
    );
  }

  async deleteMessage(id: string): Promise<void> {
    this.messages.update((list) => list.filter((m) => m.id !== id));
  }

  private async refreshConversations(): Promise<void> {
    try {
      const res = await this.api.get<{ items: Conversation[]; total: number }>("/api/conversations");
      this.store.conversations.set(res.items);
    } catch {
      /* ignore */
    }
  }
}
