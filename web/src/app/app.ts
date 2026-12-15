import { ChangeDetectionStrategy, Component, inject, signal, OnInit } from "@angular/core";
import { RouterOutlet } from "@angular/router";
import { AuthService } from "./core/auth.service";
import { ToastService } from "./core/toast.service";
import { IconComponent } from "./shared/icon.component";

@Component({
  selector: "app-root",
  standalone: true,
  imports: [RouterOutlet, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!auth.loaded()) {
      <div class="bg-paper boot-screen">
        <div class="boot-logo"><app-icon name="sparkles" [size]="26" /></div>
        <span>در حال آماده‌سازی رایان‌ای‌آی…</span>
      </div>
    } @else {
      <router-outlet />
    }

    <!-- اعلان‌ها -->
    <div class="toast-stack" role="status" aria-live="polite">
      @for (t of toast.toasts(); track t.id) {
        <div class="toast" [class.toast-error]="t.kind === 'error'" [class.toast-success]="t.kind === 'success'">
          <app-icon [name]="t.kind === 'error' ? 'alert' : 'check'" [size]="15" />
          <span>{{ t.message }}</span>
          <button type="button" class="toast-x" (click)="toast.dismiss(t.id)" aria-label="بستن">
            <app-icon name="x" [size]="13" />
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    .boot-screen {
      height: 100dvh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 14px;
      color: var(--ink-400);
      font-size: 14px;
      font-weight: 500;
    }
    .boot-logo {
      width: 56px;
      height: 56px;
      border-radius: 18px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: white;
      background: linear-gradient(135deg, var(--clay-400), var(--clay-600));
      box-shadow: 0 10px 30px rgb(194 95 64 / 0.35);
      animation: pulse 1.4s ease-in-out infinite;
    }
    @keyframes pulse {
      50% {
        transform: scale(0.94);
        opacity: 0.85;
      }
    }
    .toast-stack {
      position: fixed;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%);
      display: flex;
      flex-direction: column;
      gap: 8px;
      z-index: 200;
      pointer-events: none;
    }
    .toast {
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 16px;
      border-radius: 999px;
      background: var(--ink-900);
      color: var(--cream-50);
      font-size: 13.5px;
      font-weight: 600;
      box-shadow: var(--shadow-lg);
      animation: fade-up 0.25s ease-out both;
      max-width: min(92vw, 520px);
    }
    .toast-error {
      background: var(--red-600);
    }
    .toast-x {
      background: transparent;
      border: none;
      color: inherit;
      opacity: 0.7;
      padding: 2px;
      display: inline-flex;
      margin-inline-start: 4px;
    }
    .toast-x:hover {
      opacity: 1;
    }
  `,
})
export class App implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly toast = inject(ToastService);
  protected readonly ready = signal(false);

  async ngOnInit(): Promise<void> {
    await this.auth.restore();
    this.ready.set(true);
  }
}
