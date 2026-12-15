import { Injectable, computed, inject, signal } from "@angular/core";
import { ApiService } from "./api.service";
import { AuthService } from "./auth.service";
import type { Conversation, ProviderInfo, PlanInfo, PublicUiSettings, RuntimeInfo } from "./models";

export interface ChatSettings {
  provider: string;
  model: string;
  temperature: number;
  maxTokens: number;
  thinking: boolean;
  systemPrompt: string;
}

const SETTINGS_KEY = "rayvana.chat.settings.v1";

const DEFAULT_SETTINGS: ChatSettings = {
  provider: "demo",
  model: "rayvana-demo-1",
  temperature: 0.7,
  maxTokens: 4096,
  thinking: false,
  systemPrompt: "",
};

export const DEFAULT_SYSTEM_PROMPT = `تو «رایوانا» هستی؛ یک دستیار هوشمند، دقیق، صمیمی و فارسی‌زبان که الهام‌گرفته از سبک گفت‌وگوی Claude است.

قواعد پاسخ‌دهی:
- به زبان کاربر پاسخ بده. اگر کاربر فارسی نوشت، فارسیِ روان و طبیعی بنویس.
- پاسخ‌ها را روشن، ساخت‌یافته و بدون حاشیه‌ی اضافه بنویس. برای توضیحات طولانی از تیتر، فهرست و نمونه‌کد استفاده کن.
- کدها را همیشه داخل بلوک کد (با ذکر زبان) قرار بده.
- اگر چیزی را نمی‌دانی یا مطمئن نیستی، صادقانه بگو؛ حدس را به‌عنوان واقعیت جا نزن.
- مودب، بی‌طرف و امن باش.`;

/** استور مرکزی اپ: گفت‌وگوها، تنظیمات چت، کاتالوگ سرویس‌دهنده‌ها */
@Injectable({ providedIn: "root" })
export class AppStore {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  readonly conversations = signal<Conversation[]>([]);
  readonly conversationsLoading = signal(false);
  readonly activeId = signal<string | null>(null);
  readonly providers = signal<ProviderInfo[]>([]);
  readonly plans = signal<PlanInfo[]>([]);
  readonly settings = signal<ChatSettings>(this.loadSettings());
  readonly sidebarOpen = signal(false);
  /** اطلاعات محیط اجرا (حالت دمو / ذخیره‌سازی موقت) از /api/health */
  readonly runtime = signal<RuntimeInfo | null>(null);
  /** تنظیمات عمومی UI از /api/public/ui (اعلان سراسری، برچسب مدل و …) */
  readonly ui = signal<PublicUiSettings | null>(null);

  readonly activeConversation = computed(
    () => this.conversations().find((c) => c.id === this.activeId()) ?? null,
  );

  constructor() {
    try {
      const savedActive = window.localStorage.getItem("rayvana.activeId");
      if (savedActive) this.activeId.set(savedActive);
    } catch {
      /* ignore */
    }
  }

  private loadSettings(): ChatSettings {
    try {
      const raw = window.localStorage.getItem(SETTINGS_KEY);
      return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<ChatSettings>) } : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  }

  updateSettings(patch: Partial<ChatSettings>): void {
    const next = { ...this.settings(), ...patch };
    this.settings.set(next);
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }

  setActiveId(id: string | null): void {
    this.activeId.set(id);
    try {
      if (id) window.localStorage.setItem("rayvana.activeId", id);
      else window.localStorage.removeItem("rayvana.activeId");
    } catch {
      /* ignore */
    }
  }

  async loadRuntime(): Promise<void> {
    try {
      const res = await this.api.get<RuntimeInfo>("/api/health");
      this.runtime.set(res);
    } catch {
      /* optional */
    }
  }

  async loadUi(): Promise<void> {
    try {
      const res = await this.api.get<PublicUiSettings>("/api/public/ui");
      this.ui.set(res);
    } catch {
      /* optional */
    }
  }

  async loadCatalog(): Promise<void> {
    try {
      const res = await this.api.get<{ providers: ProviderInfo[]; plans: PlanInfo[] }>("/api/models");
      this.providers.set(res.providers);
      this.plans.set(res.plans);
    } catch {
      /* catalog is optional for rendering */
    }
  }

  async loadConversations(query = ""): Promise<void> {
    this.conversationsLoading.set(true);
    try {
      const q = query ? `?q=${encodeURIComponent(query)}` : "";
      const res = await this.api.get<{ items: Conversation[]; total: number }>(`/api/conversations${q}`);
      this.conversations.set(res.items);
      const active = this.activeId();
      if (!active || !res.items.some((c) => c.id === active)) {
        this.setActiveId(res.items[0]?.id ?? null);
      }
    } finally {
      this.conversationsLoading.set(false);
    }
  }

  upsertConversation(conv: Conversation): void {
    this.conversations.update((list) => {
      const idx = list.findIndex((c) => c.id === conv.id);
      if (idx === -1) return [conv, ...list];
      const next = [...list];
      next[idx] = { ...next[idx], ...conv };
      return next;
    });
  }

  removeConversation(id: string): void {
    this.conversations.update((list) => list.filter((c) => c.id !== id));
    if (this.activeId() === id) {
      this.setActiveId(this.conversations()[0]?.id ?? null);
    }
  }

  currentProvider(): ProviderInfo | undefined {
    return this.providers().find((p) => p.id === this.settings().provider);
  }

  reset(): void {
    this.conversations.set([]);
    this.setActiveId(null);
  }
}
