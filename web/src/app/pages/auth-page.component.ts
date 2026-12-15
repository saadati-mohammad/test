import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, Router } from "@angular/router";
import { ApiService } from "../core/api.service";
import { AuthService } from "../core/auth.service";
import { ToastService } from "../core/toast.service";
import { IconComponent } from "../shared/icon.component";

@Component({
  selector: "app-auth-page",
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="auth-shell bg-paper">
      <div class="auth-card card card-pad fade-up">
        <div class="auth-brand">
          <div class="auth-logo"><app-icon name="sparkles" [size]="24" /></div>
          <div>
            <h1>رایوانا</h1>
            <p>دستیار هوشمند فارسی‌زبان برای تیم‌ها و کسب‌وکارها</p>
          </div>
        </div>

        <div class="auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            [attr.aria-selected]="mode() === 'login'"
            [class.active]="mode() === 'login'"
            (click)="mode.set('login'); error.set('')"
          >
            ورود
          </button>
          <button
            type="button"
            role="tab"
            [attr.aria-selected]="mode() === 'register'"
            [class.active]="mode() === 'register'"
            [disabled]="!registrationOpen()"
            [title]="registrationOpen() ? '' : 'ثبت‌نام توسط مدیر سایت بسته شده است'"
            (click)="mode.set('register'); error.set('')"
          >
            ثبت‌نام
          </button>
        </div>

        <form (ngSubmit)="submit()" novalidate>
          @if (mode() === "register") {
            <div class="field">
              <label class="label" for="name">نام و نام خانوادگی</label>
              <input id="name" name="name" class="input" [(ngModel)]="name" placeholder="مثلاً سارا محمدی" autocomplete="name" required />
            </div>
          }
          <div class="field">
            <label class="label" for="email">ایمیل</label>
            <input id="email" name="email" type="email" class="input ltr" [(ngModel)]="email" placeholder="you@company.com" autocomplete="email" required dir="ltr" />
          </div>
          <div class="field">
            <label class="label" for="password">رمز عبور</label>
            <div class="pw-wrap">
              <input
                id="password"
                name="password"
                [type]="showPassword() ? 'text' : 'password'"
                class="input ltr"
                [(ngModel)]="password"
                placeholder="حداقل ۸ کاراکتر"
                [attr.autocomplete]="mode() === 'login' ? 'current-password' : 'new-password'"
                required
                dir="ltr"
              />
              <button type="button" class="pw-toggle" (click)="showPassword.set(!showPassword())" [attr.aria-label]="showPassword() ? 'پنهان کردن رمز' : 'نمایش رمز'">
                <app-icon [name]="showPassword() ? 'eye-off' : 'eye'" [size]="16" />
              </button>
            </div>
          </div>

          @if (error()) {
            <div class="auth-error" role="alert">
              <app-icon name="alert" [size]="16" />
              <span>{{ error() }}</span>
            </div>
          }

          <button type="submit" class="btn btn-primary btn-lg submit-btn" [disabled]="loading()">
            @if (loading()) {
              <span class="spinner"></span>
            } @else {
              <app-icon name="arrow-left" [size]="18" />
            }
            {{ mode() === "login" ? "ورود به حساب" : "ساخت حساب رایگان" }}
          </button>
        </form>

        @if (mode() === "register") {
          <p class="auth-hint">با ثبت‌نام، پلن رایگان با ۱۰۰ هزار توکن در ماه فعال می‌شود.</p>
        }

        @if (demoMode()) {
          <div class="auth-demo">
            <app-icon name="info" [size]="14" />
            <span>حساب دمو: <code class="ltr">demo@rayvana.local</code> / <code class="ltr">rayvana-demo-1234</code></span>
          </div>
        }
      </div>

      <div class="auth-features">
        <div class="feat"><app-icon name="zap" [size]="18" /><span>پاسخ استریمی سریع</span></div>
        <div class="feat"><app-icon name="shield" [size]="18" /><span>فضای کاری تیمی و امن</span></div>
        <div class="feat"><app-icon name="globe" [size]="18" /><span>Claude، GPT، Gemini در یک جا</span></div>
      </div>
    </div>
  `,
  styles: `
    .auth-shell {
      min-height: 100dvh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
      gap: 20px;
    }
    .auth-card {
      width: 100%;
      max-width: 430px;
      padding: 28px;
    }
    .auth-brand {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 22px;
    }
    .auth-logo {
      width: 46px;
      height: 46px;
      border-radius: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: white;
      background: linear-gradient(135deg, var(--clay-400), var(--clay-600));
      box-shadow: 0 6px 18px rgb(194 95 64 / 0.3);
    }
    .auth-brand h1 {
      font-size: 20px;
      font-weight: 800;
      color: var(--ink-900);
      line-height: 1.3;
    }
    .auth-brand p {
      font-size: 12px;
      color: var(--ink-400);
      margin-top: 2px;
    }
    .auth-tabs {
      display: flex;
      gap: 4px;
      background: var(--cream-200);
      border-radius: 12px;
      padding: 4px;
      margin-bottom: 20px;
    }
    .auth-tabs button {
      flex: 1;
      padding: 8px;
      border: none;
      background: transparent;
      border-radius: 9px;
      font-weight: 700;
      font-size: 13.5px;
      color: var(--ink-500);
      transition: all 0.15s;
    }
    .auth-tabs button.active {
      background: white;
      color: var(--clay-700);
      box-shadow: var(--shadow-sm);
    }
    .field {
      margin-bottom: 14px;
    }
    .pw-wrap {
      position: relative;
    }
    .pw-toggle {
      position: absolute;
      left: 10px;
      top: 50%;
      transform: translateY(-50%);
      background: transparent;
      border: none;
      color: var(--ink-400);
      display: inline-flex;
      padding: 4px;
    }
    .auth-error {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: var(--red-600);
      border-radius: 12px;
      padding: 10px 12px;
      font-size: 13px;
      margin-bottom: 14px;
      line-height: 1.7;
    }
    .submit-btn {
      width: 100%;
      margin-top: 4px;
    }
    .auth-hint {
      text-align: center;
      font-size: 11.5px;
      color: var(--ink-400);
      margin-top: 14px;
    }
    .auth-demo {
      display: flex;
      align-items: center;
      gap: 6px;
      justify-content: center;
      margin-top: 16px;
      padding-top: 16px;
      border-top: 1px dashed var(--cream-300);
      font-size: 11.5px;
      color: var(--ink-500);
      flex-wrap: wrap;
    }
    .auth-demo code {
      font-family: var(--font-mono);
      font-size: 11px;
      background: var(--cream-200);
      padding: 1px 5px;
      border-radius: 5px;
    }
    .auth-features {
      display: flex;
      gap: 20px;
      flex-wrap: wrap;
      justify-content: center;
    }
    .feat {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 600;
      color: var(--ink-500);
    }
    @media (max-width: 480px) {
      .auth-card {
        padding: 20px;
      }
    }
  `,
})
export class AuthPageComponent {
  private readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);

  /** با ?mode=register (لینک «شروع رایگان» از صفحه‌ی لندینگ) مستقیم روی تب ثبت‌نام باز می‌شود */
  readonly mode = signal<"login" | "register">(this.route.snapshot.queryParamMap.get("mode") === "register" ? "register" : "login");
  /** فقط وقتی سرور حساب‌های دمو را seed می‌کند، راهنمای ورود دمو نمایش داده می‌شود */
  readonly demoMode = signal(false);
  /** اگر مالک سایت ثبت‌نام را ببندد، تب ثبت‌نام غیرفعال می‌شود */
  readonly registrationOpen = signal(true);
  readonly loading = signal(false);
  readonly error = signal("");
  readonly showPassword = signal(false);

  name = "";
  email = "";
  password = "";

  constructor() {
    void this.api
      .get<{ demoMode?: boolean }>("/api/health")
      .then((h) => this.demoMode.set(Boolean(h.demoMode)))
      .catch(() => undefined);
    void this.api
      .get<{ registrationOpen?: boolean }>("/api/public/ui")
      .then((ui) => {
        const open = ui.registrationOpen !== false;
        this.registrationOpen.set(open);
        if (!open && this.mode() === "register") this.mode.set("login");
      })
      .catch(() => undefined);
  }

  async submit(): Promise<void> {
    if (this.loading()) return;
    this.error.set("");
    const email = this.email.trim().toLowerCase();
    const password = this.password;
    const name = this.name.trim();

    if (!email || !password) {
      this.error.set("ایمیل و رمز عبور را وارد کن");
      return;
    }
    if (this.mode() === "register" && name.length < 2) {
      this.error.set("نام را کامل وارد کن");
      return;
    }

    this.loading.set(true);
    try {
      if (this.mode() === "login") {
        await this.auth.login(email, password);
      } else {
        await this.auth.register(name, email, password);
      }
      this.toast.success(this.mode() === "login" ? "خوش برگشتی! 👋" : "حسابت ساخته شد؛ خوش اومدی 🎉");
      await this.router.navigateByUrl("/");
    } catch (err) {
      this.error.set(AuthService.errorMessage(err));
    } finally {
      this.loading.set(false);
    }
  }
}
