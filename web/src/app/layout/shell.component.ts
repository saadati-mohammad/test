import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from "@angular/router";
import { AuthService } from "../core/auth.service";
import { AppStore } from "../core/app.store";
import { ChatService } from "../core/chat.service";
import { ToastService } from "../core/toast.service";
import { IconComponent } from "../shared/icon.component";
import type { Conversation } from "../core/models";
import { landingHref } from "../core/site";

@Component({
  selector: "app-shell",
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="shell" dir="rtl">
      <!-- پرده‌ی موبایل -->
      @if (store.sidebarOpen()) {
        <div class="overlay" (click)="store.sidebarOpen.set(false)" aria-hidden="true"></div>
      }

      <aside class="sidebar" [class.open]="store.sidebarOpen()">
        <div class="brand-row">
          <a class="brand" routerLink="/">
            <span class="brand-logo"><app-icon name="sparkles" [size]="18" /></span>
            <span class="brand-text">
              <strong>رایوانا</strong>
              <small>دستیار هوشمند فارسی</small>
            </span>
          </a>
          <button type="button" class="icon-btn only-mobile" (click)="store.sidebarOpen.set(false)" aria-label="بستن نوار کناری">
            <app-icon name="panel-close" [size]="18" />
          </button>
        </div>

        <div class="side-actions">
          <button type="button" class="btn btn-primary new-chat-btn" (click)="newChat()">
            <app-icon name="plus" [size]="17" />
            گفت‌وگوی جدید
          </button>
        </div>

        <nav class="nav-links" aria-label="مسیرهای اصلی">
          <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }" class="nav-link" (click)="go('/')">
            <app-icon name="message" [size]="16" />
            گفت‌وگو
          </a>
          <a routerLink="/workspace" routerLinkActive="active" class="nav-link" (click)="closeOnMobile()">
            <app-icon name="building" [size]="16" />
            فضای کاری و مصرف
          </a>
          <a routerLink="/pricing" routerLinkActive="active" class="nav-link" (click)="closeOnMobile()">
            <app-icon name="credit" [size]="16" />
            پلن‌ها و قیمت
          </a>
          @if (auth.isAdmin()) {
            <a routerLink="/admin" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }" class="nav-link" (click)="closeOnMobile()">
              <app-icon name="shield" [size]="16" />
              مدیریت سیستم
            </a>
            <a routerLink="/admin/control" routerLinkActive="active" class="nav-link" (click)="closeOnMobile()">
              <app-icon name="settings" [size]="16" />
              کنترل رایوانا
            </a>
          }
          <a [href]="landingUrl" class="nav-link nav-external" target="_blank" rel="noopener">
            <app-icon name="globe" [size]="16" />
            صفحه‌ی اصلی رایوانا
          </a>
        </nav>

        <div class="search-wrap">
          <app-icon name="search" [size]="15" class="search-icon" />
          <input
            type="search"
            class="input search-input"
            placeholder="جستجو در گفت‌وگوها…"
            [value]="query()"
            (input)="onSearch($event)"
            aria-label="جستجو در گفت‌وگوها"
          />
        </div>

        <div class="conv-list">
          @if (store.conversationsLoading() && store.conversations().length === 0) {
            <div class="conv-empty">در حال بارگذاری…</div>
          } @else if (store.conversations().length === 0) {
            <div class="conv-empty">
              <app-icon name="message" [size]="26" />
              <span>{{ query() ? "نتیجه‌ای پیدا نشد" : "هنوز گفت‌وگویی نداری" }}</span>
              <small>{{ query() ? "عبارت دیگری را امتحان کن" : "اولین سؤالت را بپرس تا شروع کنیم." }}</small>
            </div>
          } @else {
            @for (c of store.conversations(); track c.id) {
              <div class="conv-row" [class.active]="c.id === store.activeId()">
                <button type="button" class="conv-btn" (click)="openConversation(c)">
                  <app-icon name="message" [size]="14" />
                  <span class="conv-title">{{ c.title }}</span>
                  @if (c.pinned) {
                    <app-icon name="pin" [size]="12" class="pin-ic" />
                  }
                </button>
                <div class="conv-actions">
                  <button type="button" class="mini-btn" title="سنجاق" (click)="togglePin(c, $event)">
                    <app-icon name="pin" [size]="13" />
                  </button>
                  <button type="button" class="mini-btn danger" title="حذف" (click)="removeConversation(c, $event)">
                    <app-icon name="trash" [size]="13" />
                  </button>
                </div>
              </div>
            }
          }
        </div>

        <div class="side-footer">
          @if (auth.workspaces().length > 1) {
            <div class="ws-switcher-wrap">
              <button type="button" class="ws-switcher" (click)="wsMenuOpen.set(!wsMenuOpen())" [attr.aria-expanded]="wsMenuOpen()">
                <span class="ws-ic"><app-icon name="building" [size]="14" /></span>
                <span class="ws-meta">
                  <small>فضای کاری فعال</small>
                  <strong>{{ auth.user()?.workspace?.name }}</strong>
                </span>
                <app-icon name="chevron-down" [size]="14" class="ws-caret" [class.flip]="wsMenuOpen()" />
              </button>
              @if (wsMenuOpen()) {
                <div class="ws-menu">
                  @for (w of auth.workspaces(); track w.id) {
                    <button type="button" class="ws-item" [class.active]="w.id === auth.user()?.workspace?.id" [disabled]="switching()" (click)="switchWorkspace(w.id)">
                      <span class="ws-item-meta">
                        <strong>{{ w.name }}</strong>
                        <small>{{ w.planName }} · {{ roleFa(w.role) }} · {{ w.memberCount }} عضو</small>
                      </span>
                      @if (w.id === auth.user()?.workspace?.id) {
                        <app-icon name="check" [size]="14" class="ws-check" />
                      }
                    </button>
                  }
                </div>
              }
            </div>
          }

          <div class="quota">
            <div class="quota-head">
              <span>مصرف ماه</span>
              <span class="ltr">{{ usagePercent() }}%</span>
            </div>
            <div class="quota-bar"><span [style.width.%]="usagePercent()"></span></div>
            <small>{{ formatNum(auth.user()?.usage?.tokensUsed ?? 0) }} از {{ formatNum(auth.user()?.usage?.monthlyTokenQuota ?? 0) }} توکن</small>
          </div>

          <div class="user-row">
            <span class="avatar">{{ initials() }}</span>
            <div class="user-meta">
              <strong>{{ auth.user()?.name }}</strong>
              <small class="ltr">{{ auth.user()?.email }}</small>
            </div>
            <button type="button" class="mini-btn" title="خروج" (click)="logout()" aria-label="خروج">
              <app-icon name="logout" [size]="15" />
            </button>
          </div>
        </div>
      </aside>

      <main class="main">
        <header class="topbar">
          <button type="button" class="icon-btn only-mobile" (click)="store.sidebarOpen.set(true)" aria-label="باز کردن منو">
            <app-icon name="menu" [size]="19" />
          </button>
          <div class="topbar-title">
            <h2>{{ pageTitle() }}</h2>
          </div>
          <div class="topbar-right">
            <a routerLink="/workspace" class="plan-chip" title="مصرف و اشتراک">
              <app-icon name="zap" [size]="13" />
              <span>{{ planName() }}</span>
            </a>
            <span class="server-dot" [class.ok]="hasKey()" [title]="hasKey() ? 'سرویس‌دهنده فعال' : 'کلید API روی سرور ثبت نشده'"></span>
          </div>
        </header>

        @if (store.ui()?.announcement?.enabled && store.ui()?.announcement?.text) {
          <div class="announce-banner" role="status">
            <app-icon name="zap" [size]="15" />
            <span>{{ store.ui()?.announcement?.text }}</span>
          </div>
        }
        @if (store.runtime()?.ephemeralStorage) {
          <div class="env-banner" role="status">
            <app-icon name="alert" [size]="15" />
            <span>حالت نمایشی: دیتابیس موقت است و داده‌ها ممکن است با بازراه‌اندازی پاک شوند. برای ماندگاری، <code class="ltr">DATABASE_URL</code> را روی سرور تنظیم کن.</span>
          </div>
        }
        <div class="content">
          <router-outlet />
        </div>
      </main>
    </div>
  `,
  styles: `
    .shell {
      display: flex;
      height: 100dvh;
      overflow: hidden;
      background: var(--cream-50);
    }
    .overlay {
      position: fixed;
      inset: 0;
      background: rgb(27 26 23 / 0.4);
      backdrop-filter: blur(2px);
      z-index: 30;
    }
    .sidebar {
      width: 292px;
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      background: var(--cream-100);
      border-left: 1px solid var(--cream-300);
      z-index: 40;
      transition: transform 0.3s ease;
    }
    .brand-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 16px 16px 10px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
      color: inherit;
    }
    .brand-logo {
      width: 36px;
      height: 36px;
      border-radius: 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: white;
      background: linear-gradient(135deg, var(--clay-400), var(--clay-600));
      box-shadow: 0 4px 12px rgb(194 95 64 / 0.3);
    }
    .brand-text {
      display: flex;
      flex-direction: column;
      line-height: 1.3;
    }
    .brand-text strong {
      font-size: 16px;
      font-weight: 800;
      color: var(--ink-900);
    }
    .brand-text small {
      font-size: 10.5px;
      color: var(--ink-400);
      font-weight: 500;
    }
    .side-actions {
      padding: 6px 16px 10px;
    }
    .new-chat-btn {
      width: 100%;
      padding: 11px;
      border-radius: 13px;
    }
    .nav-links {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 0 12px 10px;
      border-bottom: 1px solid var(--cream-300);
      margin-bottom: 10px;
    }
    .nav-link {
      display: flex;
      align-items: center;
      gap: 9px;
      padding: 8px 10px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 600;
      color: var(--ink-600);
      text-decoration: none;
      transition: background 0.15s, color 0.15s;
    }
    .nav-link:hover {
      background: var(--cream-200);
      text-decoration: none;
    }
    .nav-link.active {
      background: white;
      color: var(--clay-700);
      box-shadow: var(--shadow-sm);
    }
    .nav-external {
      border-top: 1px dashed var(--cream-300);
      border-radius: 0 0 10px 10px;
      margin-top: 4px;
      padding-top: 10px;
      color: var(--ink-500);
      font-size: 12.5px;
    }
    .search-wrap {
      position: relative;
      padding: 0 16px 10px;
    }
    .search-icon {
      position: absolute;
      right: 28px;
      top: 11px;
      color: var(--ink-400);
      pointer-events: none;
    }
    .search-input {
      padding-right: 34px;
      font-size: 12.5px;
      background: var(--cream-50);
      padding-top: 8px;
      padding-bottom: 8px;
    }
    .conv-list {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: 0 10px 10px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .conv-empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      padding: 34px 12px;
      text-align: center;
      color: var(--ink-400);
      font-size: 13px;
      font-weight: 600;
    }
    .conv-empty small {
      font-weight: 400;
      font-size: 11.5px;
      line-height: 1.8;
    }
    .conv-row {
      display: flex;
      align-items: center;
      border-radius: 10px;
      transition: background 0.15s;
    }
    .conv-row:hover {
      background: var(--cream-200);
    }
    .conv-row.active {
      background: var(--clay-100);
    }
    .conv-btn {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 9px 10px;
      border: none;
      background: transparent;
      font-size: 12.5px;
      font-weight: 500;
      color: var(--ink-700);
      text-align: right;
      border-radius: 10px;
    }
    .conv-row.active .conv-btn {
      color: var(--clay-800);
      font-weight: 700;
    }
    .conv-title {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pin-ic {
      color: var(--clay-500);
    }
    .conv-actions {
      display: none;
      gap: 2px;
      padding-left: 4px;
    }
    .conv-row:hover .conv-actions,
    .conv-row:focus-within .conv-actions {
      display: flex;
    }
    .mini-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      border-radius: 8px;
      border: none;
      background: transparent;
      color: var(--ink-400);
      transition: background 0.15s, color 0.15s;
    }
    .mini-btn:hover {
      background: var(--cream-300);
      color: var(--ink-800);
    }
    .mini-btn.danger:hover {
      background: #fee2e2;
      color: var(--red-600);
    }
    .side-footer {
      border-top: 1px solid var(--cream-300);
      padding: 12px 14px 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .quota {
      background: var(--cream-50);
      border: 1px solid var(--cream-300);
      border-radius: 12px;
      padding: 10px 12px;
    }
    .quota-head {
      display: flex;
      justify-content: space-between;
      font-size: 11.5px;
      font-weight: 700;
      color: var(--ink-600);
      margin-bottom: 6px;
    }
    .quota-bar {
      height: 6px;
      background: var(--cream-300);
      border-radius: 999px;
      overflow: hidden;
      margin-bottom: 6px;
    }
    .quota-bar span {
      display: block;
      height: 100%;
      background: linear-gradient(90deg, var(--clay-400), var(--clay-600));
      border-radius: 999px;
      transition: width 0.4s;
    }
    .quota small {
      font-size: 10.5px;
      color: var(--ink-400);
    }
    .ws-switcher-wrap {
      position: relative;
      margin-bottom: 10px;
    }
    .ws-switcher {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 12px;
      border: 1px solid var(--cream-300);
      background: var(--cream-50);
      text-align: right;
      transition: border-color 0.15s, background 0.15s;
    }
    .ws-switcher:hover {
      border-color: var(--clay-300);
      background: var(--white);
    }
    .ws-ic {
      width: 28px;
      height: 28px;
      border-radius: 8px;
      background: var(--clay-100);
      color: var(--clay-700);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .ws-meta {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      line-height: 1.35;
    }
    .ws-meta small {
      font-size: 9.5px;
      color: var(--ink-400);
      font-weight: 600;
    }
    .ws-meta strong {
      font-size: 12px;
      font-weight: 700;
      color: var(--ink-800);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ws-caret {
      color: var(--ink-400);
      transition: transform 0.15s;
      flex-shrink: 0;
    }
    .ws-caret.flip {
      transform: rotate(180deg);
    }
    .ws-menu {
      position: absolute;
      bottom: calc(100% + 6px);
      right: 0;
      left: 0;
      background: var(--white);
      border: 1px solid var(--cream-300);
      border-radius: 13px;
      box-shadow: 0 14px 40px rgb(60 45 30 / 0.16);
      padding: 6px;
      z-index: 40;
      max-height: 260px;
      overflow-y: auto;
      animation: fade-up 0.16s ease-out both;
    }
    .ws-item {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 9px;
      border: none;
      background: transparent;
      border-radius: 9px;
      text-align: right;
    }
    .ws-item:hover {
      background: var(--cream-100);
    }
    .ws-item.active {
      background: var(--clay-50);
    }
    .ws-item:disabled {
      opacity: 0.6;
    }
    .ws-item-meta {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      line-height: 1.4;
    }
    .ws-item-meta strong {
      font-size: 11.5px;
      font-weight: 700;
      color: var(--ink-800);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ws-item-meta small {
      font-size: 10px;
      color: var(--ink-400);
    }
    .ws-check {
      color: var(--clay-600);
      flex-shrink: 0;
    }
    .user-row {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .avatar {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      background: var(--ink-800);
      color: var(--cream-50);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      font-weight: 800;
      flex-shrink: 0;
    }
    .user-meta {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      line-height: 1.4;
    }
    .user-meta strong {
      font-size: 12.5px;
      font-weight: 700;
      color: var(--ink-800);
    }
    .user-meta small {
      font-size: 10.5px;
      color: var(--ink-400);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .main {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      background: var(--cream-50);
    }
    .topbar {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 20px;
      border-bottom: 1px solid var(--cream-300);
      background: var(--cream-50);
      flex-shrink: 0;
    }
    .topbar-title {
      flex: 1;
      min-width: 0;
    }
    .topbar-title h2 {
      font-size: 14.5px;
      font-weight: 700;
      color: var(--ink-800);
    }
    .topbar-right {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .plan-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px;
      border-radius: 999px;
      background: var(--clay-50);
      border: 1px solid var(--clay-200);
      color: var(--clay-700);
      font-size: 11.5px;
      font-weight: 700;
      text-decoration: none;
    }
    .plan-chip:hover {
      background: var(--clay-100);
      text-decoration: none;
    }
    .server-dot {
      width: 9px;
      height: 9px;
      border-radius: 999px;
      background: var(--amber-500);
      box-shadow: 0 0 0 3px rgb(217 119 6 / 0.15);
    }
    .server-dot.ok {
      background: var(--green-500);
      box-shadow: 0 0 0 3px rgb(22 163 74 / 0.15);
    }
    .announce-banner {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 14px;
      background: var(--clay-50);
      border-bottom: 1px solid var(--clay-200);
      color: var(--clay-800);
      font-size: 12.5px;
      font-weight: 600;
    }

    .env-banner {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 16px;
      background: #fffbeb;
      border-bottom: 1px solid #fde68a;
      color: #92400e;
      font-size: 11.5px;
      line-height: 1.8;
      flex-shrink: 0;
    }
    .env-banner code {
      font-family: var(--font-mono);
      background: #fef3c7;
      padding: 1px 5px;
      border-radius: 5px;
    }
    .content {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 36px;
      height: 36px;
      border-radius: 10px;
      border: none;
      background: transparent;
      color: var(--ink-500);
    }
    .icon-btn:hover {
      background: var(--cream-200);
      color: var(--ink-800);
    }
    .only-mobile {
      display: none;
    }
    @media (max-width: 1024px) {
      .sidebar {
        position: fixed;
        inset-block: 0;
        right: 0;
        transform: translateX(100%);
      }
      .sidebar.open {
        transform: translateX(0);
      }
      .only-mobile {
        display: inline-flex;
      }
    }
  `,
})
export class ShellComponent {
  /** لینک صفحه‌ی لندینگ: در پروداکشن به دامنه‌ی مستقل، در توسعه‌ی محلی به /landing */
  protected readonly landingUrl = landingHref("/");

  protected readonly auth = inject(AuthService);
  protected readonly store = inject(AppStore);
  private readonly chat = inject(ChatService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly query = signal("");
  protected readonly wsMenuOpen = signal(false);
  protected readonly switching = signal(false);

  constructor() {
    void this.store.loadRuntime();
    void this.store.loadUi();
    void this.store.loadCatalog();
    void this.store.loadConversations();
  }

  usagePercent(): number {
    const u = this.auth.user()?.usage;
    if (!u || u.monthlyTokenQuota <= 0) return 0;
    return Math.min(100, Math.round((u.tokensUsed / u.monthlyTokenQuota) * 100));
  }

  initials(): string {
    const name = this.auth.user()?.name ?? "?";
    return name
      .split(" ")
      .slice(0, 2)
      .map((p) => p[0] ?? "")
      .join("");
  }

  planName(): string {
    const plan = this.auth.user()?.plan ?? "free";
    return { free: "رایگان", pro: "حرفه‌ای", team: "تیمی", enterprise: "سازمانی" }[plan] ?? plan;
  }

  hasKey(): boolean {
    const s = this.store.settings();
    const p = this.store.providers().find((x) => x.id === s.provider);
    return p ? p.serverConfigured : true;
  }

  pageTitle(): string {
    const url = this.router.url;
    if (url.startsWith("/workspace")) return "فضای کاری و مصرف";
    if (url.startsWith("/pricing")) return "پلن‌ها و قیمت‌گذاری";
    if (url.startsWith("/admin/control")) return "کنترل رایوانا";
    if (url.startsWith("/admin")) return "مدیریت سیستم";
    return this.store.activeConversation()?.title ?? "گفت‌وگوی جدید";
  }

  async newChat(): Promise<void> {
    this.chat.newConversation();
    this.store.sidebarOpen.set(false);
    if (this.router.url !== "/") await this.router.navigateByUrl("/");
  }

  async openConversation(c: Conversation): Promise<void> {
    if (this.router.url !== "/") await this.router.navigateByUrl("/");
    await this.chat.openConversation(c.id);
    this.store.sidebarOpen.set(false);
  }

  closeOnMobile(): void {
    this.store.sidebarOpen.set(false);
  }

  async go(path: string): Promise<void> {
    this.store.sidebarOpen.set(false);
    await this.router.navigateByUrl(path);
  }

  onSearch(e: Event): void {
    const value = (e.target as HTMLInputElement).value;
    this.query.set(value);
    void this.store.loadConversations(value);
  }

  async togglePin(c: Conversation, e: Event): Promise<void> {
    e.stopPropagation();
    try {
      const res = await fetch(`/api/conversations/${c.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pinned: !c.pinned }),
      });
      if (res.ok) {
        this.toast.success(c.pinned ? "سنجاق برداشته شد" : "گفت‌وگو سنجاق شد");
        await this.store.loadConversations(this.query());
      } else {
        this.toast.error("عملیات ناموفق بود");
      }
    } catch {
      this.toast.error("عملیات ناموفق بود");
    }
  }

  async removeConversation(c: Conversation, e: Event): Promise<void> {
    e.stopPropagation();
    if (!window.confirm(`گفت‌وگوی «${c.title}» حذف شود؟`)) return;
    try {
      await fetch(`/api/conversations/${c.id}`, { method: "DELETE", credentials: "include" });
      const wasActive = this.store.activeId() === c.id;
      this.store.removeConversation(c.id);
      if (wasActive) await this.chat.openConversation(this.store.activeId());
      this.toast.success("گفت‌وگو حذف شد");
    } catch {
      this.toast.error("حذف ناموفق بود");
    }
  }

  roleFa(role: string): string {
    return { owner: "مالک", admin: "مدیر", member: "عضو" }[role] ?? role;
  }

  async switchWorkspace(id: string): Promise<void> {
    if (this.switching() || id === this.auth.user()?.workspace?.id) {
      this.wsMenuOpen.set(false);
      return;
    }
    this.switching.set(true);
    try {
      await this.auth.switchWorkspace(id);
      this.wsMenuOpen.set(false);
      // گفت‌وگوهای فضای کاری جدید بارگذاری شوند و صفحه‌ی فعلی ریست شود
      this.chat.newConversation();
      await this.store.loadConversations(this.query());
      await this.store.loadCatalog();
      this.toast.success(`فضای کاری «${this.auth.user()?.workspace?.name}» فعال شد`);
      if (this.router.url !== "/") await this.router.navigateByUrl("/");
    } catch (err) {
      this.toast.error(AuthService.errorMessage(err));
    } finally {
      this.switching.set(false);
    }
  }

  async logout(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl("/login");
  }

  formatNum(n: number): string {
    return n.toLocaleString("fa-IR");
  }
}
