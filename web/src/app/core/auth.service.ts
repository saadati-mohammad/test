import { Injectable, computed, inject, signal } from "@angular/core";
import { ApiService, HttpApiError } from "./api.service";
import type { User, WorkspaceList, WorkspaceMembership } from "./models";

interface AuthResponse {
  user: User | null;
}

@Injectable({ providedIn: "root" })
export class AuthService {
  private readonly api = inject(ApiService);

  readonly user = signal<User | null>(null);
  readonly loaded = signal(false);
  readonly isAuthenticated = computed(() => this.user() !== null);
  readonly isAdmin = computed(() => this.user()?.role === "admin");
  /** فضاهای کاری که کاربر عضو آن‌هاست */
  readonly workspaces = signal<WorkspaceMembership[]>([]);
  /** فضای کاری فعال کاربر owner/admin است؟ */
  readonly canManageActiveWorkspace = computed(() => {
    const role = this.user()?.workspace.role;
    return role === "owner" || role === "admin";
  });

  /** در startup برنامه صدا زده می‌شود */
  async restore(): Promise<void> {
    try {
      const res = await this.api.get<AuthResponse>("/api/auth/me");
      this.user.set(res.user);
    } catch {
      this.user.set(null);
    } finally {
      this.loaded.set(true);
    }
    if (this.user()) void this.loadWorkspaces();
  }

  async login(email: string, password: string): Promise<void> {
    const res = await this.api.post<AuthResponse>("/api/auth/login", { email, password });
    this.user.set(res.user);
    void this.loadWorkspaces();
  }

  async register(name: string, email: string, password: string): Promise<void> {
    const res = await this.api.post<AuthResponse>("/api/auth/register", { name, email, password });
    this.user.set(res.user);
    void this.loadWorkspaces();
  }

  /** فهرست فضاهای کاری کاربر برای سوییچر */
  async loadWorkspaces(): Promise<void> {
    if (!this.user()) {
      this.workspaces.set([]);
      return;
    }
    try {
      const res = await this.api.get<WorkspaceList>("/api/workspace/list");
      this.workspaces.set(res.items);
    } catch {
      this.workspaces.set([]);
    }
  }

  /** تغییر فضای کاری فعال؛ پس از آن اطلاعات کاربر و گفت‌وگوها باید بازخوانی شوند */
  async switchWorkspace(workspaceId: string): Promise<void> {
    await this.api.post("/api/workspace/switch", { workspaceId });
    await this.restore();
    await this.loadWorkspaces();
  }

  async logout(): Promise<void> {
    try {
      await this.api.post("/api/auth/logout");
    } finally {
      this.user.set(null);
      this.workspaces.set([]);
    }
  }

  async updateProfile(patch: { name?: string; currentPassword?: string; newPassword?: string }): Promise<boolean> {
    const res = await this.api.patch<AuthResponse & { requiresReauth?: boolean }>("/api/auth/me", patch);
    this.user.set(res.user);
    return !res.requiresReauth;
  }

  refreshUsage(tokensUsed: number): void {
    const u = this.user();
    if (u) this.user.set({ ...u, usage: { ...u.usage, tokensUsed } });
  }

  static errorMessage(err: unknown): string {
    if (err instanceof HttpApiError) return err.apiError.message;
    if (err instanceof Error) return err.message;
    return "خطای ناشناخته رخ داد";
  }
}
