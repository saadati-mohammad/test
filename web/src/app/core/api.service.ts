import { Injectable } from "@angular/core";
import { Observable, Subject } from "rxjs";
import type { ApiError, StreamEvent } from "./models";

export class HttpApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly apiError: ApiError,
  ) {
    super(apiError.message);
  }
}

@Injectable({ providedIn: "root" })
export class ApiService {
  private async request<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        credentials: "include",
        signal,
        headers: {
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
          "x-requested-with": "rayvana-web",
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      if ((err as Error).name === "AbortError") throw err;
      throw new HttpApiError(0, { code: "network_error", message: "ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کن." });
    }

    if (res.status === 204) return undefined as T;

    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }

    if (!res.ok) {
      const apiError =
        (json as { error?: ApiError } | undefined)?.error ??
        { code: "http_error", message: `خطای سرور (${res.status})` };
      throw new HttpApiError(res.status, apiError);
    }
    return json as T;
  }

  get<T>(url: string): Promise<T> {
    return this.request<T>("GET", url);
  }
  post<T>(url: string, body?: unknown): Promise<T> {
    return this.request<T>("POST", url, body ?? {});
  }
  patch<T>(url: string, body?: unknown): Promise<T> {
    return this.request<T>("PATCH", url, body ?? {});
  }
  delete<T>(url: string): Promise<T> {
    return this.request<T>("DELETE", url);
  }

  /**
   * استریم SSE از /api/chat — هر رخداد را روی Observable می‌فرستد.
   * با unsubscribe کردن، درخواست Abort می‌شود و تولید متوقف می‌گردد.
   */
  streamChat(body: unknown): Observable<StreamEvent> {
    const subject = new Subject<StreamEvent>();
    const controller = new AbortController();

    void (async () => {
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          credentials: "include",
          signal: controller.signal,
          headers: { "content-type": "application/json", "x-requested-with": "rayvana-web" },
          body: JSON.stringify(body),
        });

        if (!res.ok) {
          let apiError: ApiError = { code: "http_error", message: `خطای سرور (${res.status})` };
          try {
            const j = (await res.json()) as { error?: ApiError };
            if (j.error) apiError = j.error;
          } catch {
            /* ignore */
          }
          subject.next({ type: "error", message: apiError.message });
          subject.complete();
          return;
        }

        const reader = res.body?.getReader();
        if (!reader) {
          subject.next({ type: "error", message: "پاسخ سرور قابل خواندن نبود." });
          subject.complete();
          return;
        }

        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx: number;
          while ((idx = buffer.indexOf("\n")) !== -1) {
            const line = buffer.slice(0, idx).trim();
            buffer = buffer.slice(idx + 1);
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === "[DONE]") continue;
            try {
              subject.next(JSON.parse(payload) as StreamEvent);
            } catch {
              /* خط ناقص */
            }
          }
        }
        subject.complete();
      } catch (err) {
        if ((err as Error).name === "AbortError") {
          subject.complete();
        } else {
          subject.next({ type: "error", message: "ارتباط با سرور قطع شد." });
          subject.complete();
        }
      }
    })();

    return new Observable<StreamEvent>((subscriber) => {
      const sub = subject.subscribe(subscriber);
      return () => {
        sub.unsubscribe();
        controller.abort();
      };
    });
  }
}
