import { ChangeDetectionStrategy, Component, OnInit, afterNextRender, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ApiService } from "../core/api.service";
import { AuthService } from "../core/auth.service";
import { IconComponent } from "../shared/icon.component";
import { CHAT_URL } from "../core/site";
import type { PlanInfo } from "../core/models";

interface Capability {
  id: string;
  name: string;
  nameFa: string;
  description: string;
  models: string[];
}

/** پلن‌های پشتیبان؛ اگر API در دسترس نبود صفحه‌ی لندینگ باز هم کامل نمایش داده می‌شود */
const FALLBACK_PLANS: PlanInfo[] = [
  {
    id: "free",
    nameFa: "رایگان",
    priceMonthlyTomans: 0,
    tokenQuota: 100_000,
    features: ["۱۰۰ هزار توکن در ماه", "دسترسی به مدل نمایشی", "تاریخچه‌ی گفت‌وگو", "۱ فضای کاری"],
  },
  {
    id: "pro",
    nameFa: "حرفه‌ای",
    priceMonthlyTomans: 290_000,
    tokenQuota: 2_500_000,
    features: ["۲.۵ میلیون توکن در ماه", "همه‌ی مدل‌ها (Claude, GPT, Gemini)", "پیوست تصویر و فایل", "حالت فکر کردن", "پشتیبانی اولویت‌دار"],
  },
  {
    id: "team",
    nameFa: "تیمی",
    priceMonthlyTomans: 990_000,
    tokenQuota: 10_000_000,
    features: ["۱۰ میلیون توکن در ماه", "تا ۱۰ عضو تیم", "مدیریت متمرکز مصرف", "گزارش‌های استفاده", "SSO آماده"],
  },
  {
    id: "enterprise",
    nameFa: "سازمانی",
    priceMonthlyTomans: -1,
    tokenQuota: 100_000_000,
    features: ["سهمیه‌ی اختصاصی", "استقرار اختصاصی / On-Premise", "SLA و پشتیبانی ۲۴/۷", "آموزش تیم"],
  },
];

const FALLBACK_PROVIDERS: Capability[] = [
  { id: "demo", name: "Rayvana Demo", nameFa: "رایوانا (نسخه نمایشی)", description: "مدل نمایشی داخلی — بدون کلید API", models: ["rayvana-demo-1"] },
  { id: "local", name: "Rayvana Local", nameFa: "رایوانا محلی", description: "مدل رایوانا روی سرور خودت — بدون اینترنت بیرونی", models: ["rayvana-1"] },
  { id: "anthropic", name: "Anthropic Claude", nameFa: "Anthropic (کلاد)", description: "مدل‌های Claude", models: ["claude-sonnet-4-5"] },
  { id: "openai", name: "OpenAI", nameFa: "OpenAI (GPT)", description: "مدل‌های GPT", models: ["gpt-4.1"] },
  { id: "google", name: "Google Gemini", nameFa: "Google Gemini", description: "مدل‌های Gemini", models: ["gemini-2.5-pro"] },
  { id: "openrouter", name: "OpenRouter", nameFa: "OpenRouter", description: "ده‌ها مدل با یک کلید", models: ["anthropic/claude-sonnet-4.5"] },
];

const FEATURES = [
  { icon: "message", title: "گفت‌وگوی استریمی", text: "پاسخ‌ها کلمه‌به‌کلمه و بی‌درنگ تولید می‌شوند؛ بدون انتظارهای طولانی و قطع‌ووصل." },
  { icon: "globe", title: "چندمدلی، یک حساب", text: "Claude، GPT، Gemini و OpenRouter را از یک فضای کاری انتخاب کن و مدل را هر لحظه عوض کن." },
  { icon: "code", title: "مارک‌داون و کد", text: "بلوک‌های کد با هایلایت، دکمه‌ی کپی و رندر امن؛ مناسب کار روزمره‌ی فنی و محتوایی." },
  { icon: "building", title: "فضای کاری تیمی", text: "اعضا را با نقش مالک، مدیر و عضو اضافه کن و سهمیه‌ی مصرف را متمرکز مدیریت کن." },
  { icon: "chart", title: "شفافیت مصرف", text: "گزارش دقیق توکن ورودی و خروجی به تفکیک مدل، عضو و روز؛ بدون هزینه‌ی پنهان." },
  { icon: "shield", title: "امنیت سازمانی", text: "کلیدها فقط روی سرور، نشست‌های قابل ابطال، لاگ حسابرسی و پاک‌سازی کامل ورودی‌ها." },
];

const STEPS = [
  { n: "۱", title: "حساب رایگان بساز", text: "فقط با ایمیل ثبت‌نام کن؛ پلن رایگان با ۱۰۰ هزار توکن در ماه همان لحظه فعال می‌شود." },
  { n: "۲", title: "سؤال بپرس یا فایل بفرست", text: "در محیط چت فارسی بنویس، کد بزن، خلاصه کن یا تصویر و فایل پیوست کن." },
  { n: "۳", title: "تیمت را اضافه کن", text: "اعضای تیم را به فضای کاری دعوت کن و مصرف و پلن را از یک داشبورد ببین." },
];

const FAQS = [
  { q: "رایوانا چیست؟", a: "رایوانا یک پلتفرم هوش مصنوعی فارسی‌زبان برای گفت‌وگو، نوشتن و کدنویسی است که با حساب کاربری واقعی، فضای کاری تیمی و مدیریت مصرف توکن ارائه می‌شود." },
  { q: "آیا رایگان است؟", a: "بله. پلن رایگان با ۱۰۰ هزار توکن در ماه بدون نیاز به کارت بانکی فعال است. برای مصرف بیشتر می‌توانی به پلن‌های حرفه‌ای، تیمی یا سازمانی ارتقا دهی." },
  { q: "از چه مدل‌هایی استفاده می‌کند؟", a: "Claude از Anthropic، GPT از OpenAI، Gemini از Google و مدل‌های OpenRouter. کلیدهای API فقط روی سرور نگه‌داری می‌شوند و هیچ‌وقت به مرورگر فرستاده نمی‌شوند." },
  { q: "داده‌ها و گفت‌وگوهایم امن است؟", a: "گفت‌وگوها به حساب خودت تعلق دارند و فقط اعضای فضای کاری‌ات به آن‌ها دسترسی دارند. نشست‌ها با کوکی امن و قابل ابطال مدیریت می‌شوند و همه‌ی ورودی‌ها اعتبارسنجی می‌شوند." },
  { q: "برای تیم‌های بزرگ چه گزینه‌ای دارید؟", a: "پلن سازمانی شامل سهمیه‌ی اختصاصی، استقرار اختصاصی یا On-Premise، SLA و آموزش تیم است. فرم پایین صفحه را پر کن تا تیم فروش با تو تماس بگیرد." },
];

@Component({
  selector: "app-landing-page",
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="landing bg-paper" dir="rtl">
      @if (announcement(); as ann) {
        <div class="announce" role="status">
          <app-icon name="zap" [size]="14" />
          <span>{{ ann.text }}</span>
        </div>
      }

      <!-- ناوبری -->
      <header class="nav">
        <div class="nav-inner">
          <a class="brand" href="#top">
            <span class="brand-logo"><app-icon name="sparkles" [size]="18" /></span>
            <span class="brand-text">
              <strong>رایوانا</strong>
              <small class="ltr">Rayvana</small>
            </span>
          </a>
          <nav class="nav-links" aria-label="مسیرهای صفحه">
            <a href="#features">امکانات</a>
            <a href="#pricing">قیمت‌ها</a>
            <a href="#faq">سوالات متداول</a>
            <a href="#contact">فروش سازمانی</a>
          </nav>
          <div class="nav-cta">
            <a class="btn btn-ghost btn-sm" [href]="loginUrl">ورود</a>
            <a class="btn btn-primary btn-sm" [href]="signupUrl"><app-icon name="arrow-left" [size]="15" /> شروع رایگان</a>
          </div>
        </div>
      </header>

      <main id="top">
        <!-- هیرو -->
        <section class="hero">
          <div class="hero-copy fade-up">
            <span class="badge badge-clay eyebrow"><app-icon name="spark" [size]="12" /> ساخته‌شده برای زبان فارسی</span>
            <h1>هوش مصنوعی فارسی‌زبان برای <span class="accent">تیم‌ها و کسب‌وکارها</span></h1>
            <p class="lead">
              رایوانا دستیار هوشمند فارسی‌زبانِ شماست: پاسخ‌های روان و استریمی، مدل‌های پیشرو (Claude، GPT، Gemini)، فضای کاری
              تیمی، و کنترل کامل روی مصرف و هزینه — همه در یک رابط ساده و راست‌به‌چپ.
            </p>
            <div class="hero-cta">
              <a class="btn btn-primary btn-lg" [href]="signupUrl"><app-icon name="rocket" [size]="17" /> شروع رایگان</a>
              <a class="btn btn-secondary btn-lg" href="#pricing"><app-icon name="credit" [size]="17" /> مشاهده‌ی قیمت‌ها</a>
            </div>
            <ul class="trust-list">
              <li><app-icon name="check" [size]="14" /> ۱۰۰ هزار توکن رایگان در ماه</li>
              <li><app-icon name="check" [size]="14" /> بدون نیاز به کارت بانکی</li>
              <li><app-icon name="check" [size]="14" /> ارتقا یا لغو در هر زمان</li>
            </ul>
          </div>

          <div class="hero-visual fade-up" aria-hidden="true">
            <div class="mock card">
              <div class="mock-head">
                <span class="mock-dot"></span>
                <span class="mock-title">گفت‌وگو — رایوانا</span>
                <span class="mock-model ltr">claude-sonnet-4-5</span>
              </div>
              <div class="mock-body">
                <div class="bubble user">یه متن معرفی کوتاه برای محصولمون بنویس</div>
                <div class="bubble bot">
                  <div class="typing-dots"><span></span><span></span><span></span></div>
                </div>
                <div class="bubble bot">
                  <strong>رایوانا</strong> دستیار هوشمند فارسی‌زبان کسب‌وکار شماست؛ سریع، دقیق و همیشه در دسترس. با یک حساب، به
                  مدل‌های پیشرو وصل شوید و گفت‌وگوهای تیم را یک‌جا مدیریت کنید.
                </div>
              </div>
              <div class="mock-input"><span>پیامت را بنویس…</span><span class="mock-send"><app-icon name="arrow-up" [size]="14" /></span></div>
            </div>
          </div>
        </section>

        <!-- مدل‌ها -->
        <section class="strip" aria-label="مدل‌های پشتیبانی‌شده">
          <span class="strip-label">متصل به مدل‌های:</span>
          <div class="strip-items">
            @for (p of providers(); track p.id) {
              <span class="provider-chip"><app-icon name="globe" [size]="13" /> {{ p.nameFa }}</span>
            }
          </div>
        </section>

        <!-- امکانات -->
        <section class="section" id="features">
          <div class="section-head">
            <span class="badge badge-gray">امکانات</span>
            <h2>هر چیزی که برای کار روزمره با هوش مصنوعی لازم داری</h2>
            <p>از یک گفت‌وگوی ساده تا مدیریت مصرف یک تیم، همه‌چیز از روز اول آماده است.</p>
          </div>
          <div class="feature-grid">
            @for (f of features; track f.title) {
              <article class="card card-pad feature">
                <span class="feature-icon"><app-icon [name]="f.icon" [size]="20" /></span>
                <h3>{{ f.title }}</h3>
                <p>{{ f.text }}</p>
              </article>
            }
          </div>
        </section>

        <!-- مراحل -->
        <section class="section">
          <div class="section-head">
            <span class="badge badge-gray">شروع در سه قدم</span>
            <h2>در کمتر از یک دقیقه آماده‌ی کار کن</h2>
          </div>
          <div class="steps">
            @for (s of steps; track s.n) {
              <article class="card card-pad step">
                <span class="step-n">{{ s.n }}</span>
                <h3>{{ s.title }}</h3>
                <p>{{ s.text }}</p>
              </article>
            }
          </div>
        </section>

        <!-- قیمت‌ها -->
        <section class="section" id="pricing">
          <div class="section-head">
            <span class="badge badge-gray">قیمت‌گذاری</span>
            <h2>پلن مناسب کسب‌وکارت را انتخاب کن</h2>
            <p>همه‌ی پلن‌ها شامل فضای کاری، تاریخچه‌ی گفت‌وگو و مدیریت مصرف هستند. هر زمان می‌توانی ارتقا دهی.</p>
          </div>
          <div class="plans">
            @for (p of plans(); track p.id) {
              <article class="card card-pad plan" [class.featured]="p.id === 'pro'">
                @if (p.id === "pro") {
                  <span class="ribbon">پیشنهاد ما</span>
                }
                <h3>{{ p.nameFa }}</h3>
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
                  <a class="btn btn-secondary plan-btn" href="#contact"><app-icon name="mail" [size]="16" /> درخواست فروش سازمانی</a>
                } @else {
                  <a
                    class="btn plan-btn"
                    [class.btn-primary]="p.id === 'pro'"
                    [class.btn-secondary]="p.id !== 'pro'"
                    [href]="p.priceMonthlyTomans === 0 ? signupUrl : loginUrl"
                  >
                    <app-icon [name]="p.priceMonthlyTomans === 0 ? 'rocket' : 'arrow-left'" [size]="16" />
                    {{ p.priceMonthlyTomans === 0 ? "شروع رایگان" : "شروع کن" }}
                  </a>
                }
              </article>
            }
          </div>
        </section>

        <!-- سوالات متداول -->
        <section class="section" id="faq">
          <div class="section-head">
            <span class="badge badge-gray">سوالات متداول</span>
            <h2>چیزهایی که ممکن است بپرسی</h2>
          </div>
          <div class="faq-list">
            @for (f of faqs; track f.q) {
              <details class="faq card card-pad">
                <summary>
                  <span>{{ f.q }}</span>
                  <app-icon name="chevron-down" [size]="17" />
                </summary>
                <p>{{ f.a }}</p>
              </details>
            }
          </div>
        </section>

        <!-- تماس فروش -->
        <section class="section" id="contact">
          <div class="contact card card-pad">
            <div class="contact-copy">
              <span class="badge badge-clay">فروش سازمانی</span>
              <h2>برای تیم‌های بزرگ‌تر برنامه‌ی اختصاصی می‌خواهی؟</h2>
              <p>
                سهمیه‌ی اختصاصی، استقرار On-Premise، SLA و آموزش تیم. فرم را پر کن؛ کارشناس فروش در اولین فرصت با تو تماس
                می‌گیرد.
              </p>
              <ul class="contact-points">
                <li><app-icon name="shield" [size]="15" /> قرارداد و فاکتور رسمی</li>
                <li><app-icon name="users" [size]="15" /> پنل مدیریت متمرکز برای کل سازمان</li>
                <li><app-icon name="clock" [size]="15" /> پشتیبانی ۲۴/۷ با SLA</li>
              </ul>
            </div>

            <form class="contact-form" (ngSubmit)="submitLead()" novalidate>
              @if (leadSent()) {
                <div class="lead-success" role="status">
                  <app-icon name="check" [size]="18" />
                  <div>
                    <strong>درخواستت ثبت شد</strong>
                    <p>تیم فروش به‌زودی با تو تماس می‌گیرد.</p>
                  </div>
                </div>
              } @else {
                <div class="form-row">
                  <div class="field">
                    <label class="label" for="lead-name">نام و نام خانوادگی</label>
                    <input id="lead-name" name="name" class="input" [(ngModel)]="lead.name" placeholder="مثلاً سارا محمدی" autocomplete="name" required />
                  </div>
                  <div class="field">
                    <label class="label" for="lead-email">ایمیل کاری</label>
                    <input id="lead-email" name="email" type="email" class="input ltr" [(ngModel)]="lead.email" placeholder="you@company.com" autocomplete="email" required />
                  </div>
                </div>
                <div class="form-row">
                  <div class="field">
                    <label class="label" for="lead-company">نام شرکت</label>
                    <input id="lead-company" name="company" class="input" [(ngModel)]="lead.company" placeholder="شرکت شما" autocomplete="organization" required />
                  </div>
                  <div class="field">
                    <label class="label" for="lead-phone">شماره تماس</label>
                    <input id="lead-phone" name="phone" type="tel" class="input ltr" [(ngModel)]="lead.phone" placeholder="09121234567" autocomplete="tel" required />
                  </div>
                </div>
                <div class="field">
                  <label class="label" for="lead-message">توضیح کوتاه (اختیاری)</label>
                  <textarea id="lead-message" name="message" class="textarea" rows="3" [(ngModel)]="lead.message" placeholder="تعداد کاربران، نیازها یا زمان‌بندی مدنظرت"></textarea>
                </div>
                @if (leadError()) {
                  <div class="lead-error" role="alert"><app-icon name="alert" [size]="15" /> {{ leadError() }}</div>
                }
                <button type="submit" class="btn btn-primary btn-lg submit" [disabled]="leadLoading()">
                  @if (leadLoading()) {
                    <span class="spinner"></span>
                  } @else {
                    <app-icon name="send" [size]="16" />
                  }
                  ارسال درخواست
                </button>
              }
            </form>
          </div>
        </section>

        <!-- دعوت نهایی -->
        <section class="cta-band">
          <h2>همین حالا اولین گفت‌وگو را شروع کن</h2>
          <p>ثبت‌نام رایگان است و چند ثانیه بیشتر طول نمی‌کشد.</p>
          <a class="btn btn-primary btn-lg" [href]="signupUrl"><app-icon name="arrow-left" [size]="17" /> شروع رایگان در رایوانا</a>
        </section>
      </main>

      <footer class="footer">
        <div class="footer-inner">
          <div class="footer-brand">
            <span class="brand-logo"><app-icon name="sparkles" [size]="16" /></span>
            <div>
              <strong>رایوانا</strong>
              <small>دستیار هوشمند فارسی‌زبان برای تیم‌ها و کسب‌وکارها</small>
            </div>
          </div>
          <nav class="footer-links" aria-label="لینک‌های فوتر">
            <a [href]="chatUrl">ورود به چت</a>
            <a href="#pricing">قیمت‌ها</a>
            <a href="#faq">سوالات متداول</a>
            <a href="#contact">فروش سازمانی</a>
          </nav>
          <p class="copyright">© ۲۰۲۶ رایوانا — همه‌ی حقوق محفوظ است.</p>
        </div>
      </footer>
    </div>
  `,
  styles: `
    .landing {
      min-height: 100dvh;
      display: flex;
      flex-direction: column;
      color: var(--ink-900);
    }
    .nav {
      position: sticky;
      top: 0;
      z-index: 30;
      backdrop-filter: blur(12px);
      background: color-mix(in srgb, var(--cream-50) 86%, transparent);
      border-bottom: 1px solid color-mix(in srgb, var(--cream-300) 70%, transparent);
    }
    .nav-inner {
      max-width: 1120px;
      margin: 0 auto;
      padding: 12px 20px;
      display: flex;
      align-items: center;
      gap: 18px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 9px;
      color: inherit;
      text-decoration: none;
    }
    .brand-logo {
      width: 34px;
      height: 34px;
      border-radius: 11px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: white;
      background: linear-gradient(135deg, var(--clay-400), var(--clay-600));
      box-shadow: 0 5px 14px rgb(194 95 64 / 0.3);
      flex-shrink: 0;
    }
    .brand-text strong {
      display: block;
      font-size: 15px;
      font-weight: 800;
      line-height: 1.3;
    }
    .brand-text small {
      display: block;
      font-size: 10.5px;
      color: var(--ink-400);
      line-height: 1.2;
      letter-spacing: 0.06em;
    }
    .nav-links {
      display: flex;
      align-items: center;
      gap: 4px;
      margin-inline-start: auto;
    }
    .nav-links a {
      padding: 6px 11px;
      border-radius: 9px;
      color: var(--ink-600);
      font-size: 13px;
      font-weight: 600;
      text-decoration: none;
    }
    .nav-links a:hover {
      background: var(--cream-200);
      color: var(--ink-900);
    }
    .nav-cta {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    main {
      flex: 1;
    }
    .announce {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 9px 16px;
      background: var(--clay-500);
      color: #fff;
      font-size: 13px;
      font-weight: 700;
    }
    .hero {
      max-width: 1120px;
      margin: 0 auto;
      padding: 56px 20px 36px;
      display: grid;
      grid-template-columns: 1.05fr 0.95fr;
      gap: 40px;
      align-items: center;
    }
    .eyebrow {
      margin-bottom: 14px;
    }
    .hero h1 {
      font-size: clamp(28px, 4.4vw, 46px);
      font-weight: 800;
      line-height: 1.35;
      letter-spacing: -0.01em;
    }
    .accent {
      color: var(--clay-600);
    }
    .lead {
      margin-top: 16px;
      font-size: 15.5px;
      line-height: 2;
      color: var(--ink-500);
      max-width: 54ch;
    }
    .hero-cta {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 24px;
    }
    .trust-list {
      list-style: none;
      display: flex;
      flex-wrap: wrap;
      gap: 8px 18px;
      margin: 22px 0 0;
      padding: 0;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--ink-500);
    }
    .trust-list li {
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .trust-list app-icon {
      color: var(--green-500);
    }
    .mock {
      overflow: hidden;
      box-shadow: var(--shadow-lg);
      border-color: var(--cream-300);
    }
    .mock-head {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 11px 15px;
      border-bottom: 1px solid var(--cream-200);
      background: var(--cream-100);
    }
    .mock-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--clay-500);
    }
    .mock-title {
      font-size: 12.5px;
      font-weight: 700;
      color: var(--ink-700);
    }
    .mock-model {
      margin-inline-start: auto;
      font-size: 10.5px;
      font-family: var(--font-mono);
      color: var(--ink-400);
      background: white;
      border: 1px solid var(--cream-300);
      border-radius: 999px;
      padding: 2px 8px;
    }
    .mock-body {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      background: white;
    }
    .bubble {
      max-width: 86%;
      padding: 10px 14px;
      border-radius: 16px;
      font-size: 13.5px;
      line-height: 1.9;
    }
    .bubble.user {
      align-self: flex-start;
      background: var(--clay-500);
      color: white;
      border-bottom-right-radius: 4px;
    }
    .bubble.bot {
      align-self: flex-end;
      background: var(--cream-100);
      border: 1px solid var(--cream-200);
      border-bottom-left-radius: 4px;
      color: var(--ink-800);
    }
    .bubble.bot .typing-dots {
      height: 18px;
    }
    .mock-input {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin: 0 14px 14px;
      padding: 9px 9px 9px 14px;
      border: 1px solid var(--cream-300);
      border-radius: 12px;
      font-size: 12.5px;
      color: var(--ink-300);
      background: white;
    }
    .mock-send {
      width: 28px;
      height: 28px;
      border-radius: 9px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--clay-500);
      color: white;
    }
    .strip {
      max-width: 1120px;
      margin: 0 auto;
      padding: 6px 20px 10px;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px 18px;
    }
    .strip-label {
      font-size: 12px;
      font-weight: 700;
      color: var(--ink-400);
    }
    .strip-items {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .provider-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 12px;
      border-radius: 999px;
      background: white;
      border: 1px solid var(--cream-300);
      font-size: 12px;
      font-weight: 600;
      color: var(--ink-600);
    }
    .section {
      max-width: 1120px;
      margin: 0 auto;
      padding: 54px 20px 10px;
      display: flex;
      flex-direction: column;
      gap: 26px;
    }
    .section-head {
      text-align: center;
      max-width: 640px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }
    .section-head h2,
    .cta-band h2 {
      font-size: clamp(21px, 2.8vw, 29px);
      font-weight: 800;
      line-height: 1.5;
    }
    .section-head p {
      font-size: 13.5px;
      line-height: 1.9;
      color: var(--ink-500);
    }
    .feature-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
      gap: 16px;
    }
    .feature {
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .feature-icon {
      width: 40px;
      height: 40px;
      border-radius: 12px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--clay-50);
      color: var(--clay-600);
      border: 1px solid var(--clay-100);
    }
    .feature h3,
    .step h3 {
      font-size: 15px;
      font-weight: 800;
    }
    .feature p,
    .step p {
      font-size: 13px;
      line-height: 1.9;
      color: var(--ink-500);
    }
    .steps {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
      gap: 16px;
    }
    .step {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .step-n {
      width: 34px;
      height: 34px;
      border-radius: 999px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--clay-500);
      color: white;
      font-weight: 800;
      font-size: 15px;
      box-shadow: 0 5px 14px rgb(194 95 64 / 0.3);
    }
    .plans {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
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
    .plan h3 {
      font-size: 16px;
      font-weight: 800;
    }
    .price {
      display: flex;
      align-items: baseline;
      gap: 6px;
    }
    .price strong {
      font-size: 23px;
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
      gap: 7px;
      flex: 1;
      font-size: 12.5px;
      color: var(--ink-600);
    }
    .features li {
      display: flex;
      align-items: flex-start;
      gap: 6px;
      line-height: 1.8;
    }
    .features app-icon {
      color: var(--green-500);
      flex-shrink: 0;
      margin-top: 3px;
    }
    .plan-btn {
      width: 100%;
      margin-top: 4px;
    }
    .faq-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-width: 760px;
      width: 100%;
      margin: 0 auto;
    }
    .faq summary {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      cursor: pointer;
      font-weight: 700;
      font-size: 14px;
      list-style: none;
    }
    .faq summary::-webkit-details-marker {
      display: none;
    }
    .faq summary app-icon {
      color: var(--ink-400);
      transition: transform 0.2s;
      flex-shrink: 0;
    }
    .faq[open] summary app-icon {
      transform: rotate(180deg);
    }
    .faq p {
      margin-top: 10px;
      font-size: 13px;
      line-height: 2;
      color: var(--ink-500);
      border-top: 1px solid var(--cream-200);
      padding-top: 10px;
    }
    .contact {
      display: grid;
      grid-template-columns: 0.9fr 1.1fr;
      gap: 30px;
      padding: 28px;
    }
    .contact-copy {
      display: flex;
      flex-direction: column;
      gap: 10px;
      align-items: flex-start;
    }
    .contact-copy h2 {
      font-size: clamp(19px, 2.4vw, 24px);
      font-weight: 800;
      line-height: 1.55;
    }
    .contact-copy p {
      font-size: 13.5px;
      line-height: 1.95;
      color: var(--ink-500);
    }
    .contact-points {
      list-style: none;
      margin: 6px 0 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 7px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--ink-600);
    }
    .contact-points li {
      display: flex;
      align-items: center;
      gap: 7px;
    }
    .contact-points app-icon {
      color: var(--clay-500);
    }
    .contact-form {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .form-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .field {
      display: flex;
      flex-direction: column;
    }
    .submit {
      align-self: flex-start;
    }
    .lead-error {
      display: flex;
      align-items: center;
      gap: 7px;
      padding: 9px 12px;
      border-radius: 10px;
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: var(--red-600);
      font-size: 12.5px;
      font-weight: 600;
    }
    .lead-success {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 16px;
      border-radius: 14px;
      background: #f0fdf4;
      border: 1px solid #bbf7d0;
      color: var(--green-600);
    }
    .lead-success strong {
      display: block;
      font-size: 14px;
    }
    .lead-success p {
      font-size: 12.5px;
      color: var(--ink-600);
      margin-top: 2px;
    }
    .cta-band {
      max-width: 1120px;
      margin: 56px auto 0;
      padding: 36px 20px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }
    .cta-band p {
      font-size: 13.5px;
      color: var(--ink-500);
    }
    .cta-band .btn {
      margin-top: 8px;
    }
    .footer {
      border-top: 1px solid var(--cream-300);
      margin-top: 44px;
      background: color-mix(in srgb, var(--cream-100) 70%, transparent);
    }
    .footer-inner {
      max-width: 1120px;
      margin: 0 auto;
      padding: 24px 20px 28px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 14px 28px;
    }
    .footer-brand {
      display: flex;
      align-items: center;
      gap: 9px;
    }
    .footer-brand strong {
      display: block;
      font-size: 13.5px;
      font-weight: 800;
    }
    .footer-brand small {
      display: block;
      font-size: 11px;
      color: var(--ink-400);
    }
    .footer-links {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 16px;
      margin-inline-start: auto;
    }
    .footer-links a {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--ink-600);
      text-decoration: none;
    }
    .footer-links a:hover {
      color: var(--clay-600);
    }
    .copyright {
      width: 100%;
      font-size: 11.5px;
      color: var(--ink-400);
      border-top: 1px solid var(--cream-200);
      padding-top: 14px;
    }
    @media (max-width: 900px) {
      .hero {
        grid-template-columns: 1fr;
        padding-top: 36px;
        gap: 28px;
      }
      .contact {
        grid-template-columns: 1fr;
        padding: 20px;
      }
      .nav-links {
        display: none;
      }
      .nav-cta {
        margin-inline-start: auto;
      }
    }
    @media (max-width: 560px) {
      .form-row {
        grid-template-columns: 1fr;
      }
      .hero h1 {
        font-size: 27px;
      }
    }
  `,
})
export class LandingPageComponent implements OnInit {
  private readonly api = inject(ApiService);

  protected readonly features = FEATURES;
  protected readonly steps = STEPS;
  protected readonly faqs = FAQS;
  protected readonly providers = signal<Capability[]>(FALLBACK_PROVIDERS);
  protected readonly plans = signal<PlanInfo[]>(FALLBACK_PLANS);

  protected readonly leadSent = signal(false);
  protected readonly leadLoading = signal(false);
  protected readonly leadError = signal("");
  /** اعلان سراسری که مالک سایت از پنل کنترل تنظیم می‌کند */
  protected readonly announcement = signal<{ enabled: boolean; text: string } | null>(null);
  protected lead = { name: "", email: "", company: "", phone: "", message: "" };

  /** لینک‌های بین‌دامنه‌ای: چت روی دامنه‌ی مستقل خودش سرو می‌شود */
  protected readonly chatUrl = CHAT_URL;
  protected readonly loginUrl = `${CHAT_URL}/login`;
  protected readonly signupUrl = `${CHAT_URL}/login?mode=register`;

  constructor() {
    // اگر کاربر مستقیم به /pricing یا /features آمده باشد، به همان بخش اسکرول می‌شود
    afterNextRender(() => {
      const path = window.location.pathname.replace(/^\//, "");
      const target = path === "pricing" || path === "features" || path === "faq" || path === "contact"
        ? path
        : window.location.hash.replace(/^#/, "");
      if (target) document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "start" });
      else window.scrollTo({ top: 0 });
    });
  }

  ngOnInit(): void {
    void this.loadPlans();
    void this.loadCapabilities();
    void this.loadUi();
  }

  private async loadUi(): Promise<void> {
    try {
      const res = await this.api.get<{ announcement?: { enabled: boolean; text: string } }>("/api/public/ui");
      if (res.announcement?.enabled && res.announcement.text) this.announcement.set(res.announcement);
    } catch {
      /* اعلان اختیاری است */
    }
  }

  private async loadPlans(): Promise<void> {
    try {
      const res = await this.api.get<{ plans: PlanInfo[] }>("/api/public/plans");
      if (Array.isArray(res.plans) && res.plans.length > 0) this.plans.set(res.plans);
    } catch {
      /* پلن‌های پشتیبان نمایش داده می‌شوند */
    }
  }

  private async loadCapabilities(): Promise<void> {
    try {
      const res = await this.api.get<{ providers: Capability[] }>("/api/public/capabilities");
      if (Array.isArray(res.providers) && res.providers.length > 0) this.providers.set(res.providers);
    } catch {
      /* فهرست پشتیبان نمایش داده می‌شود */
    }
  }

  protected fmt(n: number): string {
    return n.toLocaleString("fa-IR");
  }

  protected async submitLead(): Promise<void> {
    if (this.leadLoading()) return;
    this.leadError.set("");

    const name = this.lead.name.trim();
    const email = this.lead.email.trim().toLowerCase();
    const company = this.lead.company.trim();
    const phone = this.lead.phone.trim();

    if (name.length < 2) return this.leadError.set("نام و نام خانوادگی را کامل وارد کن");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return this.leadError.set("ایمیل معتبر وارد کن");
    if (company.length < 2) return this.leadError.set("نام شرکت را وارد کن");
    if (phone.length < 5) return this.leadError.set("شماره تماس معتبر وارد کن");

    this.leadLoading.set(true);
    try {
      await this.api.post("/api/public/contact-sales", {
        name,
        email,
        company,
        phone,
        message: this.lead.message.trim(),
      });
      this.leadSent.set(true);
    } catch (err) {
      this.leadError.set(AuthService.errorMessage(err));
    } finally {
      this.leadLoading.set(false);
    }
  }
}
