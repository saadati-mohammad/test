import { TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { describe, expect, it } from "vitest";
import { AuthPageComponent } from "./auth-page.component";

describe("AuthPageComponent", () => {
  it("renders brand, tabs and login form", async () => {
    await TestBed.configureTestingModule({
      imports: [AuthPageComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    const fixture = TestBed.createComponent(AuthPageComponent);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? "";
    expect(text).toContain("رایان‌ای‌آی");
    expect(text).toContain("ورود");
    expect(text).toContain("ثبت‌نام");
    const inputs = (fixture.nativeElement as HTMLElement).querySelectorAll("input");
    expect(inputs.length).toBeGreaterThanOrEqual(2);

    // سوییچ به تب ثبت‌نام فیلد نام را اضافه می‌کند
    const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll("button[role='tab']")) as HTMLButtonElement[];
    const registerTab = buttons.find((b) => b.textContent?.includes("ثبت‌نام"));
    expect(registerTab).toBeTruthy();
    registerTab!.click();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector("#name")).toBeTruthy();
  });

  it("shows a validation error when submitting empty credentials", async () => {
    await TestBed.configureTestingModule({
      imports: [AuthPageComponent],
      providers: [provideRouter([])],
    }).compileComponents();
    const fixture = TestBed.createComponent(AuthPageComponent);
    fixture.detectChanges();
    const form = (fixture.nativeElement as HTMLElement).querySelector("form") as HTMLFormElement;
    form.dispatchEvent(new Event("submit"));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? "";
    expect(text).toMatch(/ایمیل|رمز/);
  });
});
