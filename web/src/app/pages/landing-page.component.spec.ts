import { TestBed } from "@angular/core/testing";
import { describe, expect, it, vi } from "vitest";
import { LandingPageComponent } from "./landing-page.component";
import { ApiService } from "../core/api.service";

const apiStub = {
  get: vi.fn(async (path: string) => {
    if (path === "/api/public/plans") {
      return {
        plans: [
          { id: "free", nameFa: "رایگان", priceMonthlyTomans: 0, tokenQuota: 100_000, features: ["۱۰۰ هزار توکن در ماه"] },
          { id: "enterprise", nameFa: "سازمانی", priceMonthlyTomans: -1, tokenQuota: 100_000_000, features: ["SLA"] },
        ],
      };
    }
    if (path === "/api/public/capabilities") {
      return { providers: [{ id: "demo", name: "Rayvana Demo", nameFa: "رایوانا (نسخه نمایشی)", description: "دمو", models: [] }] };
    }
    return {};
  }),
  post: vi.fn(async () => ({ ok: true, message: "ثبت شد" })),
};

async function create() {
  await TestBed.configureTestingModule({
    imports: [LandingPageComponent],
    providers: [{ provide: ApiService, useValue: apiStub }],
  }).compileComponents();
  const fixture = TestBed.createComponent(LandingPageComponent);
  fixture.detectChanges();
  return fixture;
}

describe("LandingPageComponent", () => {
  it("renders the Rayvana brand, hero, features and pricing", async () => {
    const fixture = await create();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? "";
    expect(text).toContain("رایوانا");
    expect(text).toContain("هوش مصنوعی فارسی‌زبان");
    expect(text).toContain("امکانات");
    expect(text).toContain("قیمت‌گذاری");
    expect(text).toContain("سوالات متداول");
  });

  it("links calls to action to the chat domain", async () => {
    const fixture = await create();
    const links = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll("a")) as HTMLAnchorElement[];
    const hrefs = links.map((a) => a.getAttribute("href") ?? "");
    expect(hrefs.some((h) => h === "https://rayvana-chat.vercel.app/login")).toBe(true);
    expect(hrefs.some((h) => h === "https://rayvana-chat.vercel.app/login?mode=register")).toBe(true);
  });

  it("loads plans from the public API", async () => {
    const fixture = await create();
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? "";
    expect(text).toContain("تماس بگیرید");
    // پلن‌های پشتیبان (pro/team) با پاسخ API جایگزین می‌شوند
    expect(text).not.toContain("۲.۵ میلیون توکن در ماه");
  });

  it("submits the sales lead form and shows a success state", async () => {
    const fixture = await create();
    const cmp = fixture.componentInstance as unknown as { lead: Record<string, string>; submitLead: () => Promise<void> };
    cmp.lead = { name: "سارا محمدی", email: "sara@example.com", company: "شرکت نمونه", phone: "09121234567", message: "" };
    await cmp.submitLead();
    fixture.detectChanges();
    expect(apiStub.post).toHaveBeenCalledWith(
      "/api/public/contact-sales",
      expect.objectContaining({ name: "سارا محمدی", email: "sara@example.com", company: "شرکت نمونه", phone: "09121234567" }),
    );
    expect((fixture.nativeElement as HTMLElement).textContent).toContain("درخواستت ثبت شد");
  });
});
