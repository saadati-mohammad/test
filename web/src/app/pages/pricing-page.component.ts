import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ApiService } from "../core/api.service";
import { AuthService } from "../core/auth.service";
import { AppStore } from "../core/app.store";
import { ToastService } from "../core/toast.service";
import { IconComponent } from "../shared/icon.component";
import type { PlanInfo } from "../core/models";

@Component({
  selector: "app-pricing-page",
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <header class="hero">
        <h1>پلن مناسب کسب‌وکارت را انتخاب کن</h1>
        <p>هر پلن شامل سهمیه‌ی ماهانه‌ی توکن، دسترسی به مدل‌های پیشرفته و امکانات تیمی است. هر زمان می‌توانی ارتقا دهی.</p>
      </header>

      <div class="plans">
        @for (p of store.plans(); track p.id) {
          <article class="plan card card-pad" [class.featured]="p.id === 'pro'" [class.current]="currentPlan() === p.id">
            @if (p.id === "pro") {
              <span class="ribbon">پیشنهاد ما</span>
            }
            @if (currentPlan() === p.id) {
              <span class="current-tag">پلن فعلی تو</span>
            }
            <h2>{{ p.nameFa }}</h2>
            <div class="price">
              @if (p.priceMonthlyTomans < 0) {
                <strong>تماس بگیرید</strong>
              } @else if (p.priceMonthlyTomans === 0) {
                <strong>رایگان</strong>
              } @else {
                <strong class="ltr">{{ fmt(p.priceMonthlyTomans) }}</strong>
                <small>تومان / ماه</small>
              }
            </div>
            <div class="quota-line">
              <app-icon name="zap" [size]="14" />
              {{ fmt(p.tokenQuota) }} توکن در ماه
            </div>
            <ul class="features">
              @for (f of p.features; track f) {
                <li><app-icon name="check" [size]="14" /> {{ f }}</li>
              }
            </ul>
            @if (p.id === "enterprise") {
              <button type="button" class="btn btn-secondary plan-btn" (click)="salesOpen.set(true)">
                <app-icon name="mail" [size]="16" /> درخواست فروش سازمانی
              </button>
            } @else if (currentPlan() === p.id) {
              <button type="button" class="btn btn-secondary plan-btn" disabled>
                <app-icon name="check" [size]="16" /> فعال است
              </button>
            } @else {
              <button type="button" class="btn plan-btn" [class.btn-primary]="p.id === 'pro'" [class.btn-secondary]="p.id !== 'pro'" [disabled]="upgrading() === p.id || !isOwner()" (click)="upgrade(p)">
                @if (upgrading() === p.id) { <span class="spinner"></span> } @else { <app-icon name="rocket" [size]="16" /> }
                {{ p.priceMonthlyTomans === 0 ? "انتخاب پلن رایگان" : "ارتقا به این پلن" }}
              </button>
              @if (!isOwner()) {
                <small class="owner-note">فقط مالک فضای کاری می‌تواند پلن را تغییر دهد.</small>
              }
            }
          </article>
        }
      </div>

      <section class="trust card card-pad">
        <div class="trust-item"><app-icon name="shield" [size]="20" /><div><strong>امنیت سازمانی</strong><small>کلیدها روی سرور، نشست‌های قابل ابطال، لاگ حسابرسی</small></div></div>
        <div class="trust-item"><app-icon name="globe" [size]="20" /><div><strong>چندمدلی</strong><small>Claude، GPT، Gemini و OpenRouter با یک حساب</small></div></div>
        <div class="trust-item"><app-icon name="chart" [size]="20" /><div><strong>شفافیت مصرف</strong><small>گزارش دقیق توکن به تفکیک سرویس و عضو</small></div></div>
      </section>
    </div>

    @if (salesOpen()) {
      <div class="modal-overlay" (click)="salesOpen.set(false)" aria-hidden="true"></div>
      <div class="modal card card-pad" role="dialog" aria-label="درخواست فروش سازمانی">
        <header class="modal-head">
          <h3>درخواست فروش سازمانی</h3>
          <button type="button" class="close-btn" (click)="salesOpen.set(false)" aria-label="بستن"><app-icon name="x" [size]="17" /></button>
        </header>
        <form (ngSubmit)="submitSales()">
          <div class="field"><label class="label" for="company">نام شرکت</label><input id="company" name="company" class="input" [(ngModel)]="company" required /></div>
          <div class="field"><label class="label" for="phone">شماره تماس</label><input id="phone" name="phone" class="input ltr" [(ngModel)]="phone" dir="ltr" required /></div>
          <div class="field"><label class="label" for="msg">نیاز شما</label><textarea id="msg" name="msg" class="textarea" rows="4" [(ngModel)]="message" placeholder="تعداد کاربران، حجم مصرف، نیازهای خاص…"></textarea></div>
          <button type="submit" class="btn btn-primary btn-lg" style="width: 100%" [disabled]="sending() || !company.trim() || !phone.trim()">
            @if (sending()) { <span class="spinner"></span> } @else { <app-icon name="send" [size]="16" /> }
            ارسال درخواست
          </button>
        </form>
      </div>
    }
  `,
  styles: `
    .page {
      flex: 1;
      overflow-y: auto;
      padding: 28px 24px 40px;
      max-width: 1120px;
      width: 100%;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 28px;
    }
    .hero {
      text-align: center;
      max-width: 640px;
      margin: 0 auto;
    }
    .hero h1 {
      font-size: clamp(22px, 3vw, 30px);
      font-weight: 800;
      color: var(--ink-900);
    }
    .hero p {
      margin-top: 10px;
      font-size: 13.5px;
      color: var(--ink-500);
      line-height: 1.9;
    }
    .plans {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 16px;
      align-items: stretch;
    }
    .plan {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .plan.featured {
      border-color: var(--clay-400);
      box-shadow: 0 12px 36px rgb(194 95 64 / 0.16);
    }
    .plan.current {
      border-color: var(--green-500);
    }
    .ribbon {
      position: absolute;
      top: -11px;
      right: 18px;
      background: var(--clay-500);
      color: white;
      font-size: 10.5px;
      font-weight: 700;
      padding: 3px 11px;
      border-radius: 999px;
      box-shadow: 0 4px 12px rgb(194 95 64 / 0.35);
    }
    .current-tag {
      position: absolute;
      top: -11px;
      left: 18px;
      background: var(--green-500);
      color: white;
      font-size: 10.5px;
      font-weight: 700;
      padding: 3px 11px;
      border-radius: 999px;
    }
    .plan h2 {
      font-size: 16px;
      font-weight: 800;
      color: var(--ink-900);
    }
    .price {
      display: flex;
      align-items: baseline;
      gap: 6px;
    }
    .price strong {
      font-size: 24px;
      font-weight: 800;
      color: var(--clay-700);
    }
    .price small {
      font-size: 12px;
      color: var(--ink-400);
    }
    .quota-line {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12.5px;
      font-weight: 700;
      color: var(--clay-700);
      background: var(--clay-50);
      border-radius: 10px;
      padding: 8px 10px;
    }
    .features {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 8px;
      flex: 1;
    }
    .features li {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12.5px;
      color: var(--ink-600);
    }
    .features app-icon {
      color: var(--green-600);
    }
    .plan-btn {
      width: 100%;
    }
    .owner-note {
      text-align: center;
      font-size: 11px;
      color: var(--ink-400);
    }
    .trust {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 18px;
    }
    .trust-item {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      color: var(--clay-600);
    }
    .trust-item strong {
      display: block;
      font-size: 13px;
      font-weight: 700;
      color: var(--ink-900);
    }
    .trust-item small {
      display: block;
      font-size: 11.5px;
      color: var(--ink-500);
      line-height: 1.8;
      margin-top: 2px;
    }
    .modal-overlay {
      position: fixed;
      inset: 0;
      background: rgb(27 26 23 / 0.45);
      backdrop-filter: blur(3px);
      z-index: 100;
    }
    .modal {
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: min(460px, 94vw);
      z-index: 110;
      animation: fade-up 0.25s ease-out both;
    }
    .modal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 16px;
    }
    .modal-head h3 {
      font-size: 16px;
      font-weight: 800;
    }
    .close-btn {
      width: 32px;
      height: 32px;
      border-radius: 9px;
      border: none;
      background: transparent;
      color: var(--ink-400);
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .close-btn:hover {
      background: var(--cream-200);
    }
    .field {
      margin-bottom: 12px;
    }
  `,
})
export class PricingPageComponent implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly store = inject(AppStore);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  protected readonly upgrading = signal<string | null>(null);
  protected readonly salesOpen = signal(false);
  protected readonly sending = signal(false);

  company = "";
  phone = "";
  message = "";

  ngOnInit(): void {
    if (this.store.plans().length === 0) void this.store.loadCatalog();
  }

  currentPlan(): string {
    return this.auth.user()?.plan ?? "free";
  }

  isOwner(): boolean {
    return this.auth.user()?.workspace.role === "owner";
  }

  async upgrade(plan: PlanInfo): Promise<void> {
    if (this.upgrading()) return;
    this.upgrading.set(plan.id);
    try {
      await this.api.post("/api/workspace/plan", { plan: plan.id });
      this.toast.success(`پلن به «${plan.nameFa}» تغییر کرد 🎉`);
      await this.auth.restore();
      await this.store.loadCatalog();
    } catch (err) {
      this.toast.error(AuthService.errorMessage(err));
    } finally {
      this.upgrading.set(null);
    }
  }

  async submitSales(): Promise<void> {
    if (this.sending()) return;
    this.sending.set(true);
    try {
      const res = await this.api.post<{ message: string }>("/api/workspace/contact-sales", {
        company: this.company,
        phone: this.phone,
        message: this.message,
      });
      this.toast.success(res.message);
      this.salesOpen.set(false);
      this.company = "";
      this.phone = "";
      this.message = "";
    } catch (err) {
      this.toast.error(AuthService.errorMessage(err));
    } finally {
      this.sending.set(false);
    }
  }

  fmt(n: number): string {
    return n.toLocaleString("fa-IR");
  }
}
