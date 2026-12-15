import { Injectable, signal } from "@angular/core";

export interface Toast {
  id: number;
  message: string;
  kind: "success" | "error" | "info";
}

@Injectable({ providedIn: "root" })
export class ToastService {
  readonly toasts = signal<Toast[]>([]);
  private seq = 0;

  show(message: string, kind: Toast["kind"] = "success", durationMs = 3200): void {
    const id = ++this.seq;
    this.toasts.update((list) => [...list, { id, message, kind }]);
    window.setTimeout(() => this.dismiss(id), durationMs);
  }
  success(message: string): void {
    this.show(message, "success");
  }
  error(message: string): void {
    this.show(message, "error", 5000);
  }
  dismiss(id: number): void {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }
}
