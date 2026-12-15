import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppStore } from "./app.store";
import { ApiService } from "./api.service";

const apiStub = {
  get: vi.fn(async (path: string) => {
    if (path.startsWith("/api/models")) {
      return { providers: [{ id: "demo", name: "دمو", nameFa: "رایان‌ای‌آی دمو", serverConfigured: true }], plans: [{ id: "free", nameFa: "رایگان", tokenQuota: 100_000, priceMonthlyTomans: 0, features: [] }] };
    }
    if (path.startsWith("/api/conversations")) return { items: [], total: 0 };
    return {};
  }),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
};

describe("AppStore", () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: apiStub }] });
  });
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("loads provider catalog and plans", async () => {
    const store = TestBed.inject(AppStore);
    await store.loadCatalog();
    expect(store.providers().length).toBe(1);
    expect(store.plans().length).toBe(1);
    expect(store.plans()[0]!.id).toBe("free");
  });

  it("persists chat settings in localStorage", () => {
    const store = TestBed.inject(AppStore);
    store.updateSettings({ temperature: 0.2, thinking: true, provider: "openai", model: "gpt-4o" });
    const raw = localStorage.getItem("rayanai.chat.settings.v1");
    expect(raw).toBeTruthy();
    const saved = JSON.parse(raw!) as { temperature: number; thinking: boolean; provider: string };
    expect(saved.temperature).toBe(0.2);
    expect(saved.thinking).toBe(true);
    expect(saved.provider).toBe("openai");
  });

  it("upserts and removes conversations in the reactive list", () => {
    const store = TestBed.inject(AppStore);
    store.upsertConversation({
      id: "c1",
      title: "اولین گفتگو",
      provider: "demo",
      model: "rayanai-demo-1",
      pinned: false,
      archived: false,
      messageCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    expect(store.conversations().length).toBe(1);
    store.upsertConversation({ ...store.conversations()[0]!, title: "عنوان تازه" });
    expect(store.conversations().length).toBe(1);
    expect(store.conversations()[0]!.title).toBe("عنوان تازه");
    store.removeConversation("c1");
    expect(store.conversations().length).toBe(0);
  });

  it("resolves the active conversation from activeId", () => {
    const store = TestBed.inject(AppStore);
    store.upsertConversation({
      id: "c2",
      title: "دوم",
      provider: "demo",
      model: "rayanai-demo-1",
      pinned: false,
      archived: false,
      messageCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    store.activeId.set("c2");
    expect(store.activeConversation()?.title).toBe("دوم");
  });
});
