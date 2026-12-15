import { TestBed } from "@angular/core/testing";
import { describe, expect, it, vi } from "vitest";
import { AdminSettingsPageComponent } from "./admin-settings-page.component";
import { ApiService } from "../core/api.service";

const defaults = {
  prompts: { systemPrompt: "" },
  generation: { temperature: null, maxTokens: null, thinking: null, disableExternalProviders: false },
  filters: {
    input: { enabled: false, blockedWords: [], blockMessage: "پیام مسدود شد", rules: [] },
    output: { enabled: false, blockedWords: [], blockMessage: "", rules: [] },
  },
  model: { provider: "demo", model: "rayvana-demo-1", label: "رایوانا" },
  access: { registrationOpen: true, maintenance: { enabled: false, message: "در حال به‌روزرسانی" } },
  announcement: { enabled: false, text: "" },
};

const apiStub = {
  get: vi.fn(async (path: string) => {
    if (path === "/api/admin/settings") {
      return { settings: structuredClone(defaults), defaults: structuredClone(defaults), updatedAt: null, updatedByEmail: null };
    }
    if (path === "/api/models") {
      return { providers: [{ id: "demo", nameFa: "رایوانا (نسخه نمایشی)" }, { id: "local", nameFa: "رایوانا محلی" }] };
    }
    return {};
  }),
  patch: vi.fn(async (_path: string, body: unknown) => ({ settings: body, saved: true })),
  post: vi.fn(async () => ({ settings: structuredClone(defaults) })),
};

async function create() {
  await TestBed.configureTestingModule({
    imports: [AdminSettingsPageComponent],
    providers: [{ provide: ApiService, useValue: apiStub }],
  }).compileComponents();
  const fixture = TestBed.createComponent(AdminSettingsPageComponent);
  fixture.detectChanges();
  // reload در ngOnInit به‌صورت async اجرا می‌شود؛ چند چرخه‌ی ریزکارهای Promise را تخلیه می‌کنیم
  for (let i = 0; i < 4; i++) {
    await Promise.resolve();
    fixture.detectChanges();
  }
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

describe("AdminSettingsPageComponent (کنترل رایوانا)", () => {
  it("renders the control panel sections after loading settings", async () => {
    const fixture = await create();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? "";
    expect(text).toContain("کنترل رایوانا");
    expect(text).toContain("پرامپت سیستم");
    expect(text).toContain("فیلتر ورودی");
    expect(text).toContain("فیلتر خروجی");
    expect(text).toContain("حالت تعمیر");
    expect(text).toContain("اعلان سراسری");
  });

  it("adds and removes filter rules and validates regex live", async () => {
    const fixture = await create();
    const cmp = fixture.componentInstance as unknown as {
      scope: (k: "input" | "output") => { rules: Array<Record<string, unknown>> };
      addRule: (k: "input" | "output") => void;
      removeRule: (k: "input" | "output", i: number) => void;
      ruleError: (r: Record<string, unknown>) => string;
      save: () => Promise<void>;
    };
    cmp.addRule("input");
    cmp.addRule("input");
    expect(cmp.scope("input").rules.length).toBe(2);

    const rule = cmp.scope("input").rules[0]!;
    rule["pattern"] = "([a-z";
    expect(cmp.ruleError(rule)).not.toBe("");
    rule["pattern"] = "[a-z]+@[a-z]+";
    rule["flags"] = "gi";
    expect(cmp.ruleError(rule)).toBe("");

    cmp.removeRule("input", 1);
    expect(cmp.scope("input").rules.length).toBe(1);
  });

  it("saves settings via PATCH /api/admin/settings and forces output rules to replace", async () => {
    const fixture = await create();
    interface RuleDraft {
      pattern: string;
      replacement: string;
      action: string;
      flags: string;
    }
    const cmp = fixture.componentInstance as unknown as {
      settings: () => typeof defaults;
      scope: (k: "input" | "output") => { rules: RuleDraft[]; blockedWords: string[] };
      addRule: (k: "input" | "output") => void;
      save: () => Promise<void>;
    };
    const s = cmp.settings();
    s.prompts.systemPrompt = "تو یک دستیار تستی هستی";
    s.filters.input.enabled = true;
    cmp.scope("input").blockedWords = ["بد"];
    cmp.addRule("output");
    const outRule = cmp.scope("output").rules[0]!;
    outRule.pattern = "\\d+";
    outRule.replacement = "#";
    outRule.action = "block"; // باید هنگام ذخیره به replace تبدیل شود (فیلتر خروجی فقط جایگزینی دارد)
    fixture.detectChanges();

    await cmp.save();
    expect(apiStub.patch).toHaveBeenCalled();
    const [path, body] = apiStub.patch.mock.calls.at(-1) as [string, { filters: { output: { rules: Array<{ action: string }> } }; prompts: { systemPrompt: string } }];
    expect(path).toBe("/api/admin/settings");
    expect(body.prompts.systemPrompt).toBe("تو یک دستیار تستی هستی");
    expect(body.filters.output.rules[0]!.action).toBe("replace");
  });

  it("resets settings through POST /api/admin/settings/reset", async () => {
    const fixture = await create();
    const cmp = fixture.componentInstance as unknown as { reset: () => Promise<void> };
    await cmp.reset();
    expect(apiStub.post).toHaveBeenCalledWith("/api/admin/settings/reset");
  });
});
