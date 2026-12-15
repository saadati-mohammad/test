import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ApiService } from "../core/api.service";
import { AuthService } from "../core/auth.service";
import { ToastService } from "../core/toast.service";
import { IconComponent } from "../shared/icon.component";
import type { UsageSummary, WorkspaceInfo } from "../core/models";

@Component({
  selector: "app-workspace-page",
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>فضای کاری و مصرف</h1>
          <p>مدیریت اعضای تیم، سهمیه‌ی توکن و گزارش استفاده.</p>
        </div>
      </div>

      @if (loading()) {
        <div class="loading"><span class="spinner" style="color: var(--clay-500)"></span> در حال بارگذاری…</div>
      } @else if (error()) {
        <div class="error-box"><app-icon name="alert" [size]="17" /> {{ error() }}</div>
      } @else {
        @if (workspace(); as w) {
          <!-- کارت‌های خلاصه -->
          <section class="stats">
            <div class="stat-card card card-pad">
              <span class="stat-label">پلن فعلی</span>
              <div class="stat-value-row">
                <strong>{{ w.workspace.planName }}</strong>
                <span class="badge badge-clay">{{ w.myRole === "owner" ? "مالک" : w.myRole === "admin" ? "مدیر" : "عضو" }}</span>
              </div>
              <small>فضای کاری: {{ w.workspace.name }}</small>
            </div>
            <div class="stat-card card card-pad">
              <span class="stat-label">مصرف این ماه</span>
              <strong class="stat-num ltr">{{ fmt(w.workspace.tokensUsed) }} <small>/ {{ fmt(w.workspace.monthlyTokenQuota) }} توکن</small></strong>
              <div class="bar"><span [style.width.%]="percent()"></span></div>
              <small>{{ percent() }}٪ از سهمیه مصرف شده</small>
            </div>
            <div class="stat-card card card-pad">
              <span class="stat-label">اعضای فضای کاری</span>
              <strong class="stat-num ltr">{{ w.members.length }} <small>عضو</small></strong>
              <small>دعوت اعضا فقط برای ایمیل‌های ثبت‌نام‌شده در رایان‌ای‌آی</small>
            </div>
            <div class="stat-card card card-pad">
              <span class="stat-label">سهمیه‌ی پلن</span>
              <strong class="stat-num">{{ w.plan.nameFa }}</strong>
              <small>{{ w.plan.priceMonthlyTomans > 0 ? fmt(w.plan.priceMonthlyTomans) + " تومان / ماه" : "رایگان" }}</small>
            </div>
          </section>

          <div class="two-col">
            <!-- اعضا -->
            <section class="card card-pad">
              <div class="section-head">
                <h2><app-icon name="users" [size]="17" /> اعضای تیم</h2>
              </div>
              <ul class="members">
                @for (m of w.members; track m.userId) {
                  <li class="member-row">
                    <span class="avatar">{{ initial(m.name) }}</span>
                    <div class="member-meta">
                      <strong>{{ m.name }}</strong>
                      <small class="ltr">{{ m.email }}</small>
                    </div>
                    <span class="badge" [class.badge-clay]="m.role === 'owner'" [class.badge-gray]="m.role !== 'owner'">
                      {{ roleFa(m.role) }}
                    </span>
                    @if (canManage() && m.role !== "owner" && m.userId !== auth.user()?.id) {
                      <button type="button" class="mini-btn danger" (click)="removeMember(m.userId, m.name)" title="حذف عضو">
                        <app-icon name="trash" [size]="14" />
                      </button>
                    }
                  </li>
                }
              </ul>

              @if (canManage()) {
                <form class="invite-form" (ngSubmit)="invite()">
                  <input class="input" type="email" placeholder="ایمیل عضو جدید" [(ngModel)]="inviteEmail" name="inviteEmail" dir="ltr" required />
                  <select class="select" [(ngModel)]="inviteRole" name="inviteRole">
                    <option value="member">عضو</option>
                    <option value="admin">مدیر</option>
                  </select>
                  <button type="submit" class="btn btn-primary" [disabled]="inviting() || !inviteEmail">
                    @if (inviting()) { <span class="spinner"></span> } @else { <app-icon name="plus" [size]="15" /> }
                    افزودن
                  </button>
                </form>
              }
            </section>

            <!-- مصرف به تفکیک سرویس -->
            <section class="card card-pad">
              <div class="section-head">
                <h2><app-icon name="chart" [size]="17" /> مصرف به تفکیک سرویس</h2>
              </div>
              @if (usage(); as u) {
                @if (u.byProvider.length === 0) {
                  <p class="muted">هنوز مصرفی در این ماه ثبت نشده است.</p>
                } @else {
                  <div class="provider-bars">
                    @for (p of u.byProvider; track p.provider) {
                      <div class="pbar-row">
                        <div class="pbar-head">
                          <strong>{{ p.provider }}</strong>
                          <span class="ltr">{{ fmt(p.tokens) }} توکن · {{ p.requests }} درخواست</span>
                        </div>
                        <div class="bar"><span [style.width.%]="providerPercent(p.tokens)"></span></div>
                      </div>
                    }
                  </div>
                }

                <div class="section-head" style="margin-top: 22px">
                  <h2><app-icon name="clock" [size]="17" /> آخرین درخواست‌ها</h2>
                </div>
                @if (u.recent.length === 0) {
                  <p class="muted">هنوز درخواستی ثبت نشده است.</p>
                } @else {
                  <div class="table-wrap">
                    <table class="table">
                      <thead>
                        <tr>
                          <th>زمان</th>
                          <th>سرویس / مدل</th>
                          <th>توکن ورودی</th>
                          <th>توکن خروجی</th>
                          <th>تأخیر</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (r of u.recent.slice(0, 10); track r.id) {
                          <tr>
                            <td class="ltr">{{ time(r.createdAt) }}</td>
                            <td class="ltr">{{ r.provider }} · {{ r.model }}</td>
                            <td class="ltr">{{ fmt(r.inputTokens) }}</td>
                            <td class="ltr">{{ fmt(r.outputTokens) }}</td>
                            <td class="ltr">{{ r.latencyMs }}ms</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }
              }
            </section>
          </div>

          <!-- تنظیمات فضای کاری -->
          @if (canManage()) {
            <section class="card card-pad">
              <div class="section-head"><h2><app-icon name="building" [size]="17" /> نام فضای کاری</h2></div>
              <form class="rename-form" (ngSubmit)="rename()">
                <input class="input" [(ngModel)]="workspaceName" name="workspaceName" placeholder="نام فضای کاری" />
                <button type="submit" class="btn btn-secondary" [disabled]="saving() || !workspaceName.trim()">
                  <app-icon name="check" [size]="15" /> ذخیره
                </button>
              </form>
            </section>
          }
        }
      }
    </div>
  `,
  styles: `
    .page {
      flex: 1;
      overflow-y: auto;
      padding: 24px;
      max-width: 1120px;
      width: 100%;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 18px;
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
      padding: 40px;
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
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 14px;
    }
    .stat-card {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .stat-label {
      font-size: 11.5px;
      font-weight: 700;
      color: var(--ink-400);
    }
    .stat-value-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .stat-card strong {
      font-size: 18px;
      font-weight: 800;
      color: var(--ink-900);
    }
    .stat-num {
      font-size: 20px !important;
    }
    .stat-num small {
      font-size: 12px;
      font-weight: 500;
      color: var(--ink-400);
    }
    .stat-card small {
      font-size: 11px;
      color: var(--ink-400);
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
    .two-col {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
      gap: 16px;
      align-items: start;
    }
    .section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 14px;
    }
    .section-head h2 {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 14.5px;
      font-weight: 800;
      color: var(--ink-900);
    }
    .members {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .member-row {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 10px;
      border-radius: 12px;
      background: var(--cream-50);
      border: 1px solid var(--cream-200);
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
    .member-meta {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      line-height: 1.4;
    }
    .member-meta strong {
      font-size: 13px;
      font-weight: 700;
      color: var(--ink-800);
    }
    .member-meta small {
      font-size: 11px;
      color: var(--ink-400);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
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
    .mini-btn.danger:hover {
      background: #fee2e2;
      color: var(--red-600);
    }
    .invite-form {
      display: grid;
      grid-template-columns: 1fr 110px auto;
      gap: 8px;
      margin-top: 14px;
    }
    .provider-bars {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .pbar-head {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      margin-bottom: 4px;
      color: var(--ink-600);
    }
    .pbar-head strong {
      color: var(--ink-800);
      font-weight: 700;
    }
    .muted {
      font-size: 12.5px;
      color: var(--ink-400);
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
      white-space: nowrap;
    }
    .rename-form {
      display: flex;
      gap: 10px;
      max-width: 480px;
    }
    @media (max-width: 640px) {
      .page {
        padding: 16px;
      }
      .invite-form {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class WorkspacePageComponent implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  protected readonly loading = signal(true);
  protected readonly error = signal("");
  protected readonly workspace = signal<WorkspaceInfo | null>(null);
  protected readonly usage = signal<UsageSummary | null>(null);
  protected readonly saving = signal(false);
  protected readonly inviting = signal(false);

  inviteEmail = "";
  inviteRole: "member" | "admin" = "member";
  workspaceName = "";

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set("");
    try {
      const [ws, usage] = await Promise.all([
        this.api.get<WorkspaceInfo>("/api/workspace"),
        this.api.get<UsageSummary>("/api/usage"),
      ]);
      this.workspace.set(ws);
      this.usage.set(usage);
      this.workspaceName = ws.workspace.name;
    } catch (err) {
      this.error.set(AuthService.errorMessage(err));
    } finally {
      this.loading.set(false);
    }
  }

  canManage(): boolean {
    const role = this.workspace()?.myRole;
    return role === "owner" || role === "admin";
  }

  percent(): number {
    const w = this.workspace()?.workspace;
    if (!w || w.monthlyTokenQuota <= 0) return 0;
    return Math.min(100, Math.round((w.tokensUsed / w.monthlyTokenQuota) * 100));
  }

  providerPercent(tokens: number): number {
    const total = this.usage()?.byProvider.reduce((a, p) => a + p.tokens, 0) ?? 0;
    if (total <= 0) return 0;
    return Math.max(2, Math.round((tokens / total) * 100));
  }

  async invite(): Promise<void> {
    if (this.inviting() || !this.inviteEmail.trim()) return;
    this.inviting.set(true);
    try {
      await this.api.post("/api/workspace/members", { email: this.inviteEmail.trim(), role: this.inviteRole });
      this.toast.success("عضو به فضای کاری اضافه شد");
      this.inviteEmail = "";
      await this.load();
    } catch (err) {
      this.toast.error(AuthService.errorMessage(err));
    } finally {
      this.inviting.set(false);
    }
  }

  async removeMember(userId: string, name: string): Promise<void> {
    if (!window.confirm(`«${name}» از فضای کاری حذف شود؟`)) return;
    try {
      await this.api.delete(`/api/workspace/members/${userId}`);
      this.toast.success("عضو حذف شد");
      await this.load();
    } catch (err) {
      this.toast.error(AuthService.errorMessage(err));
    }
  }

  async rename(): Promise<void> {
    if (this.saving() || !this.workspaceName.trim()) return;
    this.saving.set(true);
    try {
      await this.api.patch("/api/workspace", { name: this.workspaceName.trim() });
      this.toast.success("نام فضای کاری ذخیره شد");
      await this.load();
    } catch (err) {
      this.toast.error(AuthService.errorMessage(err));
    } finally {
      this.saving.set(false);
    }
  }

  initial(name: string): string {
    return name.trim().slice(0, 1);
  }

  roleFa(role: string): string {
    return { owner: "مالک", admin: "مدیر", member: "عضو" }[role] ?? role;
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
