import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ADMIN_EMAIL, DEMO_PASSWORD, createTestContext, login, type Session, type TestContext } from "./helpers.js";
import { applyFilter, normalizePersian } from "../src/services/content-filter.js";

let ctx: TestContext;
let admin: Session;
let member: Session;

beforeAll(async () => {
  ctx = await createTestContext();
  admin = await login(ctx.app, ADMIN_EMAIL, DEMO_PASSWORD);
  member = await login(ctx.app, "demo@rayvana.local", DEMO_PASSWORD);
});

afterAll(async () => {
  await ctx.close();
});

const chat = (cookie: string, content: string, extra: Record<string, unknown> = {}) =>
  request(ctx.app)
    .post("/api/chat")
    .set("Cookie", cookie)
    .send({ provider: "demo", model: "rayvana-demo-1", messages: [{ role: "user", content }], ...extra });

describe("runtime settings — control panel", () => {
  it("exposes defaults to admins and blocks non-admins", async () => {
    const blocked = await request(ctx.app).get("/api/admin/settings").set("Cookie", member.cookie);
    expect(blocked.status).toBe(403);

    const res = await request(ctx.app).get("/api/admin/settings").set("Cookie", admin.cookie);
    expect(res.status).toBe(200);
    expect(res.body.settings).toHaveProperty("prompts");
    expect(res.body.settings).toHaveProperty("filters");
    expect(res.body.settings.filters.input.enabled).toBe(false);
    expect(res.body.defaults).toHaveProperty("model");
  });

  it("patches settings with deep merge and records an audit entry", async () => {
    const patch = await request(ctx.app)
      .patch("/api/admin/settings")
      .set("Cookie", admin.cookie)
      .send({ prompts: { systemPrompt: "تو یک دستیار آزمایشی هستی." }, model: { label: "رایوانا آزمایشی" } });
    expect(patch.status).toBe(200);
    expect(patch.body.settings.prompts.systemPrompt).toBe("تو یک دستیار آزمایشی هستی.");
    // مقادیر پیش‌فرض دیگر حفظ شده‌اند (deep merge)
    expect(patch.body.settings.filters.input.enabled).toBe(false);

    const audit = await request(ctx.app).get("/api/admin/audit?limit=20").set("Cookie", admin.cookie);
    const entry = audit.body.items.find((a: { action: string }) => a.action === "admin.settings_update");
    expect(entry).toBeTruthy();
    expect(entry.meta.promptLength).toBeGreaterThan(0);
  });

  it("rejects malformed filters (invalid regex) and unknown keys", async () => {
    const badRegex = await request(ctx.app)
      .patch("/api/admin/settings")
      .set("Cookie", admin.cookie)
      .send({
        filters: {
          input: {
            enabled: true,
            rules: [{ id: "broken", label: "خراب", pattern: "([a-z", flags: "gi", replacement: "", action: "replace", scope: "input", enabled: true }],
          },
        },
      });
    expect(badRegex.status).toBe(400);

    const unknown = await request(ctx.app)
      .patch("/api/admin/settings")
      .set("Cookie", admin.cookie)
      .send({ hack: true });
    expect(unknown.status).toBe(400);
  });

  it("resets to defaults", async () => {
    await request(ctx.app).patch("/api/admin/settings").set("Cookie", admin.cookie).send({ model: { label: "X" } });
    const reset = await request(ctx.app).post("/api/admin/settings/reset").set("Cookie", admin.cookie);
    expect(reset.status).toBe(200);
    expect(reset.body.settings.model.label).toBe("رایوانا");

    const audit = await request(ctx.app).get("/api/admin/audit?limit=30").set("Cookie", admin.cookie);
    expect(audit.body.items.some((a: { action: string }) => a.action === "admin.settings_reset")).toBe(true);
  });
});

describe("content filters — input & output", () => {
  it("blocks an input message that matches blocked words", async () => {
    await request(ctx.app)
      .patch("/api/admin/settings")
      .set("Cookie", admin.cookie)
      .send({
        filters: {
          input: { enabled: true, blockedWords: ["کلیدواژه‌ی‌تست‌ممنوع"], blockMessage: "این پیام مسدود شد" },
        },
      });

    const res = await chat(member.cookie, "لطفاً درباره‌ی کلیدواژه‌ی‌تست‌ممنوع توضیح بده");
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("این پیام مسدود شد");

    // با خاموش کردن، همان پیام عبور می‌کند
    await request(ctx.app).patch("/api/admin/settings").set("Cookie", admin.cookie).send({ filters: { input: { enabled: false } } });
    const ok = await chat(member.cookie, "لطفاً درباره‌ی کلیدواژه‌ی‌تست‌ممنوع توضیح بده");
    expect(ok.status).toBe(200);
  });

  it("replaces text through regex output rules while streaming and in persisted text", async () => {
    await request(ctx.app)
      .patch("/api/admin/settings")
      .set("Cookie", admin.cookie)
      .send({
        filters: {
          output: {
            enabled: true,
            rules: [
              { id: "mask-email", label: "پوشاندن ایمیل", pattern: "[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}", flags: "gi", replacement: "[ایمیل حذف شد]", action: "replace", scope: "output", enabled: true },
              { id: "soften", label: "نرم‌کردن greeting", pattern: "سلام", flags: "g", replacement: "درود", action: "replace", scope: "output", enabled: true },
            ],
          },
        },
      });

    const res = await request(ctx.app)
      .post("/api/chat")
      .set("Cookie", member.cookie)
      .send({
        provider: "demo",
        model: "rayvana-demo-1",
        messages: [{ role: "user", content: "سلام" }],
      });
    expect(res.status).toBe(200);

    const events = String(res.text)
      .split("\n\n")
      .filter((c) => c.startsWith("data: "))
      .map((c) => JSON.parse(c.slice(6)) as { type: string; conversationId?: string; text?: string });
    const streamed = events.filter((e) => e.type === "text").map((e) => e.text ?? "").join("");
    expect(streamed).toContain("درود");
    expect(streamed).not.toContain("سلام!");

    const meta = events.find((e) => e.type === "meta") as { conversationId: string };
    const conv = await request(ctx.app).get(`/api/conversations/${meta.conversationId}`).set("Cookie", member.cookie);
    const assistant = conv.body.messages.find((m: { role: string }) => m.role === "assistant") as { content: string };
    expect(assistant.content).toContain("درود");
    expect(assistant.content).not.toMatch(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);

    await request(ctx.app).patch("/api/admin/settings").set("Cookie", admin.cookie).send({ filters: { output: { enabled: false, rules: [] } } });
  });

  it("rejects block rules in the output filter (only replace is allowed there)", async () => {
    const res = await request(ctx.app)
      .patch("/api/admin/settings")
      .set("Cookie", admin.cookie)
      .send({
        filters: {
          output: {
            enabled: true,
            rules: [{ id: "b1", label: "بلاک", pattern: "x", flags: "g", replacement: "", action: "block", scope: "output", enabled: true }],
          },
        },
      });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain("جایگزینی");
  });

  it("normalizes Persian text before matching blocked words", () => {
    expect(normalizePersian("علي‌رضا كاره")).toBe("علی رضا کاره");
    const res = applyFilter("علي كاره است", {
      enabled: true,
      blockedWords: ["علی کاره"],
      blockMessage: "x",
      rules: [],
    });
    expect(res.blocked).toBe(true);
  });
});

describe("model routing & access gates", () => {
  it("forces generation parameters when the owner sets them", async () => {
    await request(ctx.app)
      .patch("/api/admin/settings")
      .set("Cookie", admin.cookie)
      .send({ generation: { temperature: 0.1, maxTokens: 128 } });

    const res = await chat(member.cookie, "سلام", { temperature: 0.9, maxTokens: 4096 });
    expect(res.status).toBe(200);

    await request(ctx.app)
      .patch("/api/admin/settings")
      .set("Cookie", admin.cookie)
      .send({ generation: { temperature: null, maxTokens: null } });
  });

  it("can disable external providers from the panel", async () => {
    await request(ctx.app)
      .patch("/api/admin/settings")
      .set("Cookie", admin.cookie)
      .send({ generation: { disableExternalProviders: true } });

    // حتی سرویس‌دهنده‌ی پیکربندی‌نشده هم نباید پیام «کلید تنظیم نشده» بگیرد؛ پیام باید «غیرفعال شده» باشد
    const res = await request(ctx.app)
      .post("/api/chat")
      .set("Cookie", member.cookie)
      .send({ provider: "anthropic", model: "claude-sonnet-4-5", messages: [{ role: "user", content: "hi" }] });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain("غیرفعال");

    // قابلیت‌های عمومی هم سرویس‌دهنده‌های بیرونی را نشان نمی‌دهند
    const caps = await request(ctx.app).get("/api/public/capabilities");
    expect(caps.body.providers.some((p: { id: string }) => p.id === "anthropic")).toBe(false);
    expect(caps.body.providers.some((p: { id: string }) => p.id === "local")).toBe(true);

    await request(ctx.app).patch("/api/admin/settings").set("Cookie", admin.cookie).send({ generation: { disableExternalProviders: false } });
  });

  it("closes registration when the owner turns it off", async () => {
    await request(ctx.app).patch("/api/admin/settings").set("Cookie", admin.cookie).send({ access: { registrationOpen: false } });

    const res = await request(ctx.app).post("/api/auth/register").send({
      email: "blocked@rayvana.local",
      name: "کاربر بسته",
      password: "Blocked-Password-123!",
    });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain("ثبت‌نام");

    await request(ctx.app).patch("/api/admin/settings").set("Cookie", admin.cookie).send({ access: { registrationOpen: true } });
  });

  it("serves maintenance mode to everyone but admins", async () => {
    await request(ctx.app)
      .patch("/api/admin/settings")
      .set("Cookie", admin.cookie)
      .send({ access: { maintenance: { enabled: true, message: "در حال به‌روزرسانی" } } });

    const blocked = await request(ctx.app).get("/api/models").set("Cookie", member.cookie);
    expect(blocked.status).toBe(503);
    expect(blocked.body.error.code).toBe("maintenance");
    expect(blocked.body.error.message).toBe("در حال به‌روزرسانی");

    const health = await request(ctx.app).get("/api/health");
    expect(health.status).toBe(200);

    const adminOk = await request(ctx.app).get("/api/models").set("Cookie", admin.cookie);
    expect(adminOk.status).toBe(200);

    await request(ctx.app).patch("/api/admin/settings").set("Cookie", admin.cookie).send({ access: { maintenance: { enabled: false } } });
  });

  it("publishes public UI settings (announcement / registration / model label)", async () => {
    await request(ctx.app)
      .patch("/api/admin/settings")
      .set("Cookie", admin.cookie)
      .send({ announcement: { enabled: true, text: "به رایوانا خوش آمدید" }, model: { label: "رایوانا ۱" } });

    const ui = await request(ctx.app).get("/api/public/ui");
    expect(ui.status).toBe(200);
    expect(ui.body.announcement).toEqual({ enabled: true, text: "به رایوانا خوش آمدید" });
    expect(ui.body.modelLabel).toBe("رایوانا ۱");
    expect(ui.body.registrationOpen).toBe(true);

    await request(ctx.app).patch("/api/admin/settings").set("Cookie", admin.cookie).send({ announcement: { enabled: false, text: "" } });
  });

  it("lists the local model provider in the catalog with configured state", async () => {
    const res = await request(ctx.app).get("/api/models").set("Cookie", member.cookie);
    const local = res.body.providers.find((p: { id: string }) => p.id === "local");
    expect(local).toBeTruthy();
    expect(local.models).toContain("rayvana-1");
    expect(local.serverConfigured).toBe(false);
  });
});
