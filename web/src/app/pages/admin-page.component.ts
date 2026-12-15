import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ApiService } from "../core/api.service";
import { AuthService } from "../core/auth.service";
import { ToastService } from "../core/toast.service";
import { IconComponent } from "../shared/icon.component";
import type { AdminOverview, AdminUser, AuditEntry } from "../core/models";

@Component({
  selector: "app-admin-page",
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>مدیریت سیستم</h1>
          <p>نمای کلی کسب‌وکار، کاربران، مصرف و رخدادهای حسابرسی.</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" (click)="reload()" [disabled]="loading()">
          <app-icon name="refresh" [size]="14" /> بروزرسانی
        </button>
      </div>

      @if (loading() && !overview()) {
        <div class="loading"><span class="spinner" style="color: var(--clay-500)"></span> در حال بارگذاری…</div>
      } @else if (error()) {
        <div class="error-box"><app-icon name="alert" [size]="17" /> {{ error() }}</div>
      }

      @if (overview(); as o) {
        <section class="kpis">
          <div class="kpi card card-pad">
            <span class="kpi-label">کاربران</span>
            <strong>{{ fmt(o.users) }}</strong>
            <small>{{ fmt(o.activeUsers7d) }} فعال در ۷ روز اخیر</small>
          </div>
          <div class="kpi card card-pad">
            <span class="kpi-label">گفت‌وگوها</span>
            <strong>{{ fmt(o.conversations) }}</strong>
            <small>{{ fmt(o.messages) }} پیام</small>
          </div>
          <div class="kpi card card-pad">
            <span class="kpi-label">توکن این ماه</span>
            <strong>{{ fmt(o.tokensThisMonth) }}</strong>
            <small>{{ fmt(o.requestsThisMonth) }} درخواست</small>
          </div>
          <div class="kpi card card-pad" [class.has-error]="o.errors24h > 0">
            <span class="kpi-label">خطاهای ۲۴ ساعت</span>
            <strong>{{ fmt(o.errors24h) }}</strong>
            <small>{{ o.errors24h === 0 ? "همه‌چیز سالم است" : "نیاز به بررسی دارد" }}</small>
          </div>
        </section>

        <div class="two-col">
          <section class="card card-pad">
            <div class="section-head"><h2><app-icon name="chart" [size]="17" /> مصرف ۱۴ روز اخیر</h2></div>
            @if (o.daily.length === 0) {
              <p class="muted">داده‌ای برای نمایش نیست.</p>
            } @else {
              <div class="chart">
                @for (d of o.daily; track d.day) {
                  <div class="chart-col" [title]="d.day + ' — ' + d.tokens + ' توکن'">
                    <div class="chart-bar" [style.height.%]="barHeight(d.tokens)"></div>
                    <span class="chart-x ltr">{{ shortDay(d.day) }}</span>
                  </div>
                }
              </div>
            }
          </section>

          <section class="card card-pad">
            <div class="section-head"><h2><app-icon name="globe" [size]="17" /> سهم سرویس‌دهنده‌ها</h2></div>
            @if (o.byProvider.length === 0) {
              <p class="muted">داده‌ای برای نمایش نیست.</p>
            } @else {
              @for (p of o.byProvider; track p.provider) {
                <div class="prow">
                  <div class="prow-head">
                    <strong class="ltr">{{ p.provider }}</strong>
                    <span class="ltr">{{ fmt(p.tokens) }} توکن · {{ fmt(p.requests) }} درخواست</span>
                  </div>
                  <div class="bar"><span [style.width.%]="providerShare(p.tokens)"></span></div>
                </div>
              }
            }
          </section>
        </div>

        <!-- کاربران -->
        <section class="card card-pad">
          <div class="section-head between">
            <h2><app-icon name="users" [size]="17" /> کاربران</h2>
            <div class="search-mini">
              <app-icon name="search" [size]="14" />
              <input placeholder="جستجوی ایمیل یا نام…" [(ngModel)]="query" (keyup.enter)="loadUsers()" />
            </div>
          </div>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>کاربر</th>
                  <th>نقش</th>
                  <th>پلن</th>
                  <th>مصرف / سهمیه</th>
                  <th>وضعیت</th>
                  <th>آخرین ورود</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                @for (u of users(); track u.id) {
                  <tr>
                    <td>
                      <div class="user-cell">
                        <span class="avatar">{{ u.name.slice(0, 1) }}</span>
                        <div>
                          <strong>{{ u.name }}</strong>
                          <small class="ltr">{{ u.email }}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <select class="select select-sm" [ngModel]="u.role" (ngModelChange)="updateUser(u, { role: $event })" [disabled]="u.id === auth.user()?.id">
                        <option value="member">عضو</option>
                        <option value="admin">مدیر</option>
                      </select>
                    </td>
                    <td>
                      <select class="select select-sm" [ngModel]="u.plan" (ngModelChange)="updateUser(u, { plan: $event })">
                        <option value="free">رایگان</option>
                        <option value="pro">حرفه‌ای</option>
                        <option value="team">تیمی</option>
                        <option value="enterprise">سازمانی</option>
                      </select>
                    </td>
                    <td class="ltr">
                      @if (u.workspace) {
                        {{ fmt(u.workspace.tokensUsed) }} / {{ fmt(u.workspace.monthlyTokenQuota) }}
                      } @else {
                        —
                      }
                    </td>
                    <td>
                      <span class="badge" [class.badge-green]="u.status === 'active'" [class.badge-red]="u.status !== 'active'">
                        {{ u.status === "active" ? "فعال" : "غیرفعال" }}
                      </span>
                    </td>
                    <td class="ltr">{{ u.lastLoginAt ? time(u.lastLoginAt) : "—" }}</td>
                    <td>
                      @if (u.id !== auth.user()?.id) {
                        <button type="button" class="mini-btn" [title]="u.status === 'active' ? 'غیرفعال کردن' : 'فعال کردن'" (click)="toggleStatus(u)">
                          <app-icon [name]="u.status === 'active' ? 'eye-off' : 'eye'" [size]="15" />
                        </button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>

        <!-- رخدادهای حسابرسی -->
        <section class="card card-pad">
          <div class="section-head"><h2><app-icon name="shield" [size]="17" /> رخدادهای اخیر (Audit)</h2></div>
          @if (audit().length === 0) {
            <p class="muted">رخدادی ثبت نشده است.</p>
          } @else {
            <ul class="audit-list">
              @for (a of audit(); track a.id) {
                <li>
                  <span class="audit-action ltr">{{ a.action }}</span>
                  <span class="audit-meta ltr">{{ a.actorEmail ?? "system" }} → {{ a.target ?? "-" }}</span>
                  <span class="audit-time ltr">{{ time(a.createdAt) }}</span>
                </li>
              }
            </ul>
          }
        </section>
      }
    </div>
  `,
  styles: `
    .page {
      flex: 1;
      overflow-y: auto;
      padding: 24px;
      max-width: 1160px;
      width: 100%;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .page-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .page-head h1 {
      font-size: 20px;
      font-weight: 800;
      color: var(--ink-900);
    }
    .page-head p {
      font-size: 13px;
      color: var(--ink-500);
      margin-top: 4px;
    }
    .loading {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 30px;
      color: var(--ink-400);
      font-size: 13px;
    }
    .error-box {
      display: flex;
      align-items: center;
      gap: 8px;
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: var(--red-600);
      border-radius: 12px;
      padding: 12px 14px;
      font-size: 13px;
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 14px;
    }
    .kpi {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .kpi-label {
      font-size: 11.5px;
      font-weight: 700;
      color: var(--ink-400);
    }
    .kpi strong {
      font-size: 24px;
      font-weight: 800;
      color: var(--ink-900);
      line-height: 1.2;
    }
    .kpi small {
      font-size: 11.5px;
      color: var(--ink-400);
    }
    .kpi.has-error strong {
      color: var(--red-600);
    }
    .two-col {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
      gap: 16px;
      align-items: start;
    }
    .section-head {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 14px;
    }
    .section-head.between {
      justify-content: space-between;
      flex-wrap: wrap;
    }
    .section-head h2 {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 14.5px;
      font-weight: 800;
      color: var(--ink-900);
    }
    .chart {
      display: flex;
      align-items: flex-end;
      gap: 6px;
      height: 150px;
      padding-top: 10px;
    }
    .chart-col {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 5px;
      height: 100%;
      justify-content: flex-end;
      min-width: 0;
    }
    .chart-bar {
      width: 100%;
      max-width: 26px;
      background: linear-gradient(180deg, var(--clay-400), var(--clay-600));
      border-radius: 6px 6px 2px 2px;
      min-height: 3px;
      transition: height 0.4s;
    }
    .chart-x {
      font-size: 9px;
      color: var(--ink-400);
      white-space: nowrap;
    }
    .prow {
      margin-bottom: 12px;
    }
    .prow-head {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      color: var(--ink-600);
      margin-bottom: 4px;
    }
    .prow-head strong {
      color: var(--ink-800);
    }
    .bar {
      height: 7px;
      border-radius: 999px;
      background: var(--cream-200);
      overflow: hidden;
    }
    .bar span {
      display: block;
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--clay-400), var(--clay-600));
      transition: width 0.5s;
    }
    .muted {
      font-size: 12.5px;
      color: var(--ink-400);
    }
    .search-mini {
      position: relative;
      display: flex;
      align-items: center;
    }
    .search-mini app-icon {
      position: absolute;
      right: 10px;
      color: var(--ink-400);
      pointer-events: none;
    }
    .search-mini input {
      padding: 6px 30px 6px 10px;
      border: 1px solid var(--cream-300);
      border-radius: 9px;
      background: var(--cream-50);
      font-size: 12px;
      width: 200px;
    }
    .table-wrap {
      overflow-x: auto;
    }
    .table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .table th {
      text-align: right;
      font-weight: 700;
      color: var(--ink-500);
      padding: 8px 10px;
      background: var(--cream-100);
      border-bottom: 1px solid var(--cream-300);
      white-space: nowrap;
    }
    .table td {
      padding: 8px 10px;
      border-bottom: 1px solid var(--cream-200);
      color: var(--ink-700);
      vertical-align: middle;
      white-space: nowrap;
    }
    .user-cell {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .user-cell div {
      display: flex;
      flex-direction: column;
      line-height: 1.4;
    }
    .user-cell strong {
      font-size: 12.5px;
      color: var(--ink-900);
    }
    .user-cell small {
      font-size: 10.5px;
      color: var(--ink-400);
    }
    .avatar {
      width: 30px;
      height: 30px;
      border-radius: 9px;
      background: var(--clay-100);
      color: var(--clay-700);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      font-weight: 800;
      flex-shrink: 0;
    }
    .select-sm {
      padding: 4px 8px;
      font-size: 11.5px;
      border-radius: 8px;
      width: auto;
      min-width: 92px;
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
    }
    .mini-btn:hover {
      background: var(--cream-200);
      color: var(--ink-800);
    }
    .audit-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
    }
    .audit-list li {
      display: flex;
      gap: 10px;
      align-items: center;
      padding: 8px 4px;
      border-bottom: 1px solid var(--cream-200);
      font-size: 11.5px;
      flex-wrap: wrap;
    }
    .audit-action {
      font-family: var(--font-mono);
      font-weight: 700;
      color: var(--clay-700);
      background: var(--clay-50);
      padding: 2px 8px;
      border-radius: 6px;
    }
    .audit-meta {
      flex: 1;
      color: var(--ink-500);
      min-width: 120px;
    }
    .audit-time {
      color: var(--ink-400);
    }
    @media (max-width: 640px) {
      .page {
        padding: 16px;
      }
    }
  `,
})
export class AdminPageComponent implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  protected readonly loading = signal(true);
  protected readonly error = signal("");
  protected readonly overview = signal<AdminOverview | null>(null);
  protected readonly users = signal<AdminUser[]>([]);
  protected readonly audit = signal<AuditEntry[]>([]);
  protected readonly updatingId = signal<string | null>(null);

  query = "";

  readonly maxTokens = computed(() => Math.max(1, ...(this.overview()?.daily.map((d) => d.tokens) ?? [1])));

  ngOnInit(): void {
    void this.reload();
  }

  async reload(): Promise<void> {
    this.loading.set(true);
    this.error.set("");
    try {
      const [overview, users, audit] = await Promise.all([
        this.api.get<AdminOverview>("/api/admin/overview"),
        this.api.get<{ items: AdminUser[] }>(`/api/admin/users?limit=50${this.query ? `&q=${encodeURIComponent(this.query)}` : ""}`),
        this.api.get<{ items: AuditEntry[] }>("/api/admin/audit?limit=20"),
      ]);
      this.overview.set(overview);
      this.users.set(users.items);
      this.audit.set(audit.items);
    } catch (err) {
      this.error.set(AuthService.errorMessage(err));
    } finally {
      this.loading.set(false);
    }
  }

  async loadUsers(): Promise<void> {
    try {
      const users = await this.api.get<{ items: AdminUser[] }>(
        `/api/admin/users?limit=50${this.query ? `&q=${encodeURIComponent(this.query)}` : ""}`,
      );
      this.users.set(users.items);
    } catch (err) {
      this.toast.error(AuthService.errorMessage(err));
    }
  }

  async updateUser(u: AdminUser, patch: Partial<{ role: string; status: string; plan: string }>): Promise<void> {
    this.updatingId.set(u.id);
    try {
      await this.api.patch(`/api/admin/users/${u.id}`, patch);
      this.toast.success("تغییرات کاربر ذخیره شد");
      await this.loadUsers();
    } catch (err) {
      this.toast.error(AuthService.errorMessage(err));
      await this.loadUsers();
    } finally {
      this.updatingId.set(null);
    }
  }

  async toggleStatus(u: AdminUser): Promise<void> {
    const next = u.status === "active" ? "disabled" : "active";
    await this.updateUser(u, { status: next });
  }

  barHeight(tokens: number): number {
    return Math.max(3, Math.round((tokens / this.maxTokens()) * 100));
  }

  providerShare(tokens: number): number {
    const total = (this.overview()?.byProvider ?? []).reduce((a, p) => a + p.tokens, 0);
    if (total <= 0) return 0;
    return Math.max(3, Math.round((tokens / total) * 100));
  }

  shortDay(day: string): string {
    return day.slice(5);
  }

  fmt(n: number): string {
    return n.toLocaleString("fa-IR");
  }

  time(iso: string): string {
    try {
      return new Date(iso).toLocaleString("fa-IR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch {
      return iso;
    }
  }
}
