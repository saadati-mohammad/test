import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ApiService } from "../core/api.service";
import { AuthService } from "../core/auth.service";
import { ToastService } from "../core/toast.service";
import { IconComponent } from "../shared/icon.component";
import type { FilterRuleModel, FilterScopeModel, RuntimeSettings, RuntimeSettingsResponse } from "../core/models";

type FilterKey = "input" | "output";

/**
 * «کنترل رایوانا» — پنل مالک سایت برای تغییر همه‌چیز بدون دیپلوی مجدد:
 * پرامپت سیستم، فیلترهای محتوا (واژه‌های ممنوع + قواعد regex)، مدل پیش‌فرض،
 * قطع سرویس‌دهنده‌های بیرونی، حالت تعمیر، بستن ثبت‌نام و اعلان سراسری.
 */
@Component({
  selector: "app-admin-settings-page",
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>کنترل رایوانا</h1>
          <p>همه‌ی لایه‌های سایت از همین‌جا قابل تغییر است — بدون نیاز به دیپلوی مجدد.</p>
        </div>
        <div class="head-actions">
          <button type="button" class="btn btn-secondary btn-sm" (click)="reload()" [disabled]="loading()">
            <app-icon name="refresh" [size]="14" /> بازخوانی
          </button>
          <button type="button" class="btn btn-danger btn-sm" (click)="reset()" [disabled]="saving()">
            <app-icon name="refresh-cw" [size]="14" /> بازگردانی پیش‌فرض
          </button>
          <button type="button" class="btn btn-primary btn-sm" (click)="save()" [disabled]="saving() || loading()">
            @if (saving()) { <span class="spinner"></span> } @else { <app-icon name="check" [size]="14" /> }
            ذخیره‌ی تغییرات
          </button>
        </div>
      </div>

      @if (loading() && !settings()) {
        <div class="loading"><span class="spinner" style="color: var(--clay-500)"></span> در حال بارگذاری…</div>
      } @else if (error()) {
        <div class="error-box"><app-icon name="alert" [size]="17" /> {{ error() }}</div>
      }

      @if (settings(); as s) {
        @if (meta(); as m) {
          <p class="meta-line">
            @if (m.updatedAt) {
              آخرین تغییر: <span class="ltr">{{ m.updatedAt }}</span> توسط <span class="ltr">{{ m.updatedByEmail ?? "—" }}</span>
            } @else {
              هنوز تغییری ذخیره نشده — مقادیر پیش‌فرض فعال است.
            }
          </p>
        }

        <!-- اعلان سراسری -->
        <section class="card card-pad">
          <div class="section-head">
            <h2><app-icon name="zap" [size]="17" /> اعلان سراسری</h2>
            <label class="switch">
              <input type="checkbox" [(ngModel)]="s.announcement.enabled" />
              <span>فعال</span>
            </label>
          </div>
          <input class="input" placeholder="متن اعلانی که بالای سایت نمایش داده می‌شود…" [(ngModel)]="s.announcement.text" maxlength="500" />
        </section>

        <!-- پرامپت سیستم -->
        <section class="card card-pad">
          <div class="section-head">
            <h2><app-icon name="pen" [size]="17" /> پرامپت سیستم (شخصیت مدل)</h2>
            <span class="hint">خالی = پرامپت پیش‌فرض رایوانا</span>
          </div>
          <textarea class="textarea" rows="7" [(ngModel)]="s.prompts.systemPrompt" placeholder="مثلاً: تو «رایوانا» هستی؛ دستیاری فارسی‌زبان، دقیق و مودب…"></textarea>
        </section>

        <!-- مدل و پارامترها -->
        <div class="two-col">
          <section class="card card-pad">
            <div class="section-head"><h2><app-icon name="sparkles" [size]="17" /> مدل پیش‌فرض و نام نمایشی</h2></div>
            <div class="row">
              <div class="field">
                <label class="label">سرویس‌دهنده</label>
                <select class="select" [(ngModel)]="s.model.provider">
                  @for (p of providers(); track p.id) {
                    <option [value]="p.id">{{ p.nameFa }}</option>
                  }
                  @if (providers().length === 0) {
                    <option value="demo">رایوانا (نسخه نمایشی)</option>
                    <option value="local">رایوانا محلی (مدل روی سرور خودت)</option>
                  }
                </select>
              </div>
              <div class="field">
                <label class="label">نام مدل</label>
                <input class="input ltr" [(ngModel)]="s.model.model" placeholder="rayvana-1" dir="ltr" />
              </div>
              <div class="field">
                <label class="label">نام نمایشی</label>
                <input class="input" [(ngModel)]="s.model.label" placeholder="رایوانا" maxlength="80" />
              </div>
            </div>
            <label class="check-line">
              <input type="checkbox" [(ngModel)]="s.generation.disableExternalProviders" />
              <span>قطع سرویس‌دهنده‌های بیرونی (Claude / GPT / Gemini / OpenRouter) — فقط مدل داخلی و محلی فعال بماند</span>
            </label>
          </section>

          <section class="card card-pad">
            <div class="section-head"><h2><app-icon name="settings" [size]="17" /> پارامترهای تولید (اجباری از سرور)</h2></div>
            <div class="row">
              <div class="field">
                <label class="label">دما (temperature)</label>
                <div class="param-line">
                  <input type="checkbox" [ngModel]="s.generation.temperature !== null" (ngModelChange)="toggleParam('temperature', $event)" />
                  <input type="range" class="range" min="0" max="1" step="0.05" [disabled]="s.generation.temperature === null" [ngModel]="s.generation.temperature ?? 0.7" (ngModelChange)="s.generation.temperature = +$event" />
                  <span class="value-chip ltr">{{ (s.generation.temperature ?? 0.7).toFixed(2) }}</span>
                </div>
              </div>
              <div class="field">
                <label class="label">حداکثر توکن پاسخ</label>
                <div class="param-line">
                  <input type="checkbox" [ngModel]="s.generation.maxTokens !== null" (ngModelChange)="toggleParam('maxTokens', $event)" />
                  <input type="number" class="input ltr" min="64" max="32000" step="256" dir="ltr" [disabled]="s.generation.maxTokens === null" [ngModel]="s.generation.maxTokens ?? 4096" (ngModelChange)="s.generation.maxTokens = $event ? +$event : null" />
                </div>
              </div>
            </div>
            <p class="hint">وقتی تیک بخورد، مقدارِ تعیین‌شده روی همه‌ی گفت‌وگوها اعمال می‌شود و انتخاب کاربر نادیده گرفته می‌شود.</p>
          </section>
        </div>

        <!-- فیلترهای ورودی و خروجی -->
        @for (key of filterKeys; track key) {
          <section class="card card-pad">
            <div class="section-head between">
              <h2>
                <app-icon [name]="key === 'input' ? 'message' : 'send'" [size]="17" />
                {{ key === "input" ? "فیلتر ورودی (پیام کاربر)" : "فیلتر خروجی (پاسخ مدل)" }}
              </h2>
              <label class="switch">
                <input type="checkbox" [(ngModel)]="scope(key).enabled" />
                <span>فعال</span>
              </label>
            </div>

            <div class="field">
              <label class="label">واژه‌های ممنوع (با کاما یا خط جدید جدا کن)</label>
              <textarea
                class="textarea"
                rows="3"
                [ngModel]="wordsText(key)"
                (ngModelChange)="setWords(key, $event)"
                placeholder="مثلاً: واژه۱، واژه۲"
              ></textarea>
            </div>

            @if (key === "input") {
              <div class="field">
                <label class="label">پیام هنگام مسدودسازی ورودی</label>
                <input class="input" [(ngModel)]="scope(key).blockMessage" maxlength="500" />
              </div>
            }

            <div class="rules-head">
              <span class="label">قواعد {{ key === "input" ? "ورودی" : "خروجی" }} ({{ key === "input" ? "جایگزینی/مسدودسازی regex" : "جایگزینی regex" }})</span>
              <button type="button" class="btn btn-secondary btn-sm" (click)="addRule(key)">
                <app-icon name="plus" [size]="13" /> افزودن قاعده
              </button>
            </div>

            @if (scope(key).rules.length === 0) {
              <p class="hint">قاعده‌ای تعریف نشده است.</p>
            } @else {
              <div class="rules">
                @for (rule of scope(key).rules; track rule.id; let i = $index) {
                  <div class="rule" [class.rule-off]="!rule.enabled">
                    <div class="rule-row">
                      <input type="checkbox" [(ngModel)]="rule.enabled" title="فعال" />
                      <input class="input rule-label" [(ngModel)]="rule.label" placeholder="برچسب (مثلاً پوشاندن ایمیل)" />
                      <select class="select rule-action" [(ngModel)]="rule.action" [disabled]="key === 'output'">
                        <option value="replace">جایگزینی</option>
                        <option value="block">مسدودسازی</option>
                      </select>
                      <button type="button" class="icon-btn" (click)="removeRule(key, i)" title="حذف قاعده">
                        <app-icon name="trash" [size]="15" />
                      </button>
                    </div>
                    <div class="rule-row">
                      <input class="input ltr mono" dir="ltr" [(ngModel)]="rule.pattern" placeholder="الگوی regex" />
                      <input class="input ltr flags" dir="ltr" [(ngModel)]="rule.flags" placeholder="gi" maxlength="6" title="پرچم‌ها: g i m s u" />
                      <input class="input rule-repl" [(ngModel)]="rule.replacement" placeholder="متن جایگزین" [disabled]="rule.action === 'block'" />
                    </div>
                    @if (ruleError(rule); as err) {
                      <p class="rule-error"><app-icon name="alert" [size]="13" /> {{ err }}</p>
                    }
                  </div>
                }
              </div>
            }
          </section>
        }

        <!-- دسترسی -->
        <div class="two-col">
          <section class="card card-pad">
            <div class="section-head"><h2><app-icon name="users" [size]="17" /> ثبت‌نام کاربران جدید</h2></div>
            <label class="check-line">
              <input type="checkbox" [(ngModel)]="s.access.registrationOpen" />
              <span>ثبت‌نام باز است (اگر ببندی، فقط کاربران موجود می‌توانند وارد شوند)</span>
            </label>
          </section>

          <section class="card card-pad">
            <div class="section-head">
              <h2><app-icon name="shield" [size]="17" /> حالت تعمیر</h2>
              <label class="switch">
                <input type="checkbox" [(ngModel)]="s.access.maintenance.enabled" />
                <span>فعال</span>
              </label>
            </div>
            <input class="input" [(ngModel)]="s.access.maintenance.message" placeholder="پیام حالت تعمیر" maxlength="500" />
            <p class="hint">در حالت تعمیر همه‌ی APIها برای کاربران عادی با ۵۰۳ پاسخ می‌دهند؛ مدیر سیستم همچنان دسترسی دارد.</p>
          </section>
        </div>
      }
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; flex: 1; min-height: 0; }
    .page { flex: 1; overflow-y: auto; padding: 24px; max-width: 1100px; width: 100%; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
    .page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .page-head h1 { font-size: 20px; font-weight: 800; color: var(--ink-900); }
    .page-head p { font-size: 13px; color: var(--ink-500); margin-top: 4px; }
    .head-actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .loading { display: flex; align-items: center; gap: 10px; padding: 30px; color: var(--ink-400); font-size: 13px; }
    .error-box { display: flex; align-items: center; gap: 8px; background: #fef2f2; border: 1px solid #fecaca; color: var(--red-600); border-radius: 12px; padding: 12px 14px; font-size: 13px; }
    .meta-line { font-size: 12px; color: var(--ink-400); }
    .section-head { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; flex-wrap: wrap; }
    .section-head.between { justify-content: space-between; }
    .section-head h2 { display: flex; align-items: center; gap: 8px; font-size: 14.5px; font-weight: 800; color: var(--ink-900); }
    .hint { font-size: 12px; color: var(--ink-400); }
    .switch { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ink-600); font-weight: 600; cursor: pointer; margin-inline-start: auto; }
    .check-line { display: flex; align-items: flex-start; gap: 8px; font-size: 12.5px; color: var(--ink-700); line-height: 1.6; margin-top: 10px; cursor: pointer; }
    .row { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
    .field { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
    .param-line { display: flex; align-items: center; gap: 10px; }
    .value-chip { font-size: 12px; font-weight: 700; background: var(--cream-200); color: var(--ink-700); padding: 3px 9px; border-radius: 8px; min-width: 44px; text-align: center; }
    .two-col { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; align-items: start; }
    .rules-head { display: flex; align-items: center; justify-content: space-between; margin: 14px 0 8px; gap: 8px; }
    .rules { display: flex; flex-direction: column; gap: 10px; }
    .rule { border: 1px solid var(--cream-300); border-radius: 12px; padding: 10px; background: var(--cream-50); display: flex; flex-direction: column; gap: 8px; }
    .rule-off { opacity: 0.6; }
    .rule-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .rule-row .input, .rule-row .select { flex: 1 1 120px; min-width: 0; }
    .rule-label { flex: 1.4 1 150px !important; }
    .rule-action { flex: 0 0 130px !important; }
    .rule-repl { flex: 1.2 1 140px !important; }
    .flags { flex: 0 0 70px !important; text-align: center; }
    .mono { font-family: var(--font-mono); font-size: 12px; }
    .icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 8px; border: none; background: transparent; color: var(--ink-400); flex-shrink: 0; }
    .icon-btn:hover { background: var(--cream-200); color: var(--red-600); }
    .rule-error { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--red-600); margin: 0; }
    @media (max-width: 640px) { .page { padding: 16px; } }
  `,
})
export class AdminSettingsPageComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal("");
  protected readonly settings = signal<RuntimeSettings | null>(null);
  protected readonly meta = signal<RuntimeSettingsResponse | null>(null);
  protected readonly providers = signal<Array<{ id: string; nameFa: string }>>([]);

  protected readonly filterKeys: FilterKey[] = ["input", "output"];
  protected readonly providersReady = computed(() => this.providers().length > 0);

  /** نمایش رشته‌ای واژه‌های ممنوع برای هر محدوده (متن آزاد با کاما/خط جدید) */
  private readonly wordsDraft = signal<Record<FilterKey, string>>({ input: "", output: "" });

  ngOnInit(): void {
    void this.reload();
  }

  protected scope(key: FilterKey): FilterScopeModel {
    const s = this.settings();
    if (!s) throw new Error("settings not loaded");
    return s.filters[key];
  }

  protected wordsText(key: FilterKey): string {
    return this.wordsDraft()[key];
  }

  protected setWords(key: FilterKey, text: string): void {
    const words = text
      .split(/[,\n،؛;]+/)
      .map((w) => w.trim())
      .filter(Boolean);
    this.scope(key).blockedWords = words;
    this.wordsDraft.update((d) => ({ ...d, [key]: text }));
  }

  protected addRule(key: FilterKey): void {
    const rules = this.scope(key).rules;
    rules.push({
      id: `rule-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4)}`,
      label: "",
      pattern: "",
      flags: "gi",
      replacement: "",
      action: "replace",
      scope: key,
      enabled: true,
    });
    this.settings.update((s) => (s ? { ...s } : s));
  }

  protected removeRule(key: FilterKey, index: number): void {
    this.scope(key).rules.splice(index, 1);
    this.settings.update((s) => (s ? { ...s } : s));
  }

  /** اعتبارسنجی زنده‌ی الگوی regex در فرم */
  protected ruleError(rule: FilterRuleModel): string {
    if (!rule.pattern) return "الگوی regex خالی است";
    try {
      new RegExp(rule.pattern, (rule.flags || "gi").replace(/[^gimsuy]/g, ""));
      return "";
    } catch (err) {
      return err instanceof Error ? err.message : "الگوی regex نامعتبر است";
    }
  }

  protected toggleParam(param: "temperature" | "maxTokens", on: boolean): void {
    const s = this.settings();
    if (!s) return;
    if (param === "temperature") {
      s.generation.temperature = on ? 0.7 : null;
    } else {
      s.generation.maxTokens = on ? 4096 : null;
    }
    this.settings.update((cur) => (cur ? { ...cur } : cur));
  }

  async reload(): Promise<void> {
    this.loading.set(true);
    this.error.set("");
    try {
      const [res, catalog] = await Promise.all([
        this.api.get<RuntimeSettingsResponse>("/api/admin/settings"),
        this.api.get<{ providers: Array<{ id: string; nameFa: string }> }>("/api/models"),
      ]);
      this.meta.set(res);
      this.settings.set(res.settings);
      this.providers.set(catalog.providers.map((p) => ({ id: p.id, nameFa: p.nameFa })));
      this.wordsDraft.set({
        input: res.settings.filters.input.blockedWords.join("، "),
        output: res.settings.filters.output.blockedWords.join("، "),
      });
    } catch (err) {
      this.error.set(AuthService.errorMessage(err));
    } finally {
      this.loading.set(false);
    }
  }

  async save(): Promise<void> {
    const s = this.settings();
    if (!s) return;

    // اعتبارسنجی قواعد regex قبل از ارسال
    for (const key of this.filterKeys) {
      for (const rule of s.filters[key].rules) {
        const err = this.ruleError(rule);
        if (err) {
          this.toast.error(`${rule.label || "قاعده"}: ${err}`);
          return;
        }
      }
    }

    this.saving.set(true);
    try {
      const payload: RuntimeSettings = {
        ...s,
        filters: {
          input: { ...s.filters.input, rules: s.filters.input.rules.map((r) => ({ ...r, scope: r.scope ?? "input" })) },
          output: { ...s.filters.output, rules: s.filters.output.rules.map((r) => ({ ...r, action: "replace" as const, scope: r.scope ?? "output" })) },
        },
      };
      const res = await this.api.patch<{ settings: RuntimeSettings; saved: boolean }>("/api/admin/settings", payload);
      this.settings.set(res.settings);
      this.meta.update((m) => (m ? { ...m, settings: res.settings, updatedAt: new Date().toISOString() } : m));
      this.toast.success("تغییرات ذخیره شد — بلافاصله روی سایت اعمال می‌شود");
    } catch (err) {
      this.toast.error(AuthService.errorMessage(err));
    } finally {
      this.saving.set(false);
    }
  }

  async reset(): Promise<void> {
    this.saving.set(true);
    try {
      const res = await this.api.post<{ settings: RuntimeSettings }>("/api/admin/settings/reset");
      this.settings.set(res.settings);
      this.wordsDraft.set({ input: "", output: "" });
      this.toast.success("تنظیمات به حالت پیش‌فرض بازگشت");
    } catch (err) {
      this.toast.error(AuthService.errorMessage(err));
    } finally {
      this.saving.set(false);
    }
  }
}
