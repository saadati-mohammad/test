export interface User {
  id: string;
  email: string;
  name: string;
  role: "admin" | "member";
  plan: string;
  workspace: {
    id: string;
    name: string;
    role: "owner" | "admin" | "member";
  };
  usage: {
    tokensUsed: number;
    monthlyTokenQuota: number;
  };
}

export interface Attachment {
  name: string;
  mime: string;
  size: number;
  content: string;
  isImage?: boolean;
}

export interface Message {
  id: string;
  conversationId: string;
  role: "user" | "assistant" | "system";
  content: string;
  model: string | null;
  provider: string | null;
  stopReason: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number | null;
  attachments: Attachment[];
  createdAt: string;
}

export interface Conversation {
  id: string;
  title: string;
  model: string;
  provider: string;
  pinned: boolean;
  archived: boolean;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderInfo {
  id: "demo" | "local" | "anthropic" | "openai" | "google" | "openrouter";
  name: string;
  nameFa: string;
  description: string;
  requiresKey: boolean;
  supportsVision: boolean;
  models: string[];
  docsUrl: string;
  serverConfigured: boolean;
}

export interface PlanInfo {
  id: "free" | "pro" | "team" | "enterprise";
  nameFa: string;
  priceMonthlyTomans: number;
  tokenQuota: number;
  features: string[];
}

export interface UsageSummary {
  tokensUsed: number;
  monthlyTokenQuota: number;
  periodStart: string;
  byProvider: Array<{ provider: string; tokens: number; requests: number }>;
  recent: Array<{
    id: string;
    provider: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    latencyMs: number;
    createdAt: string;
  }>;
}

export interface WorkspaceInfo {
  workspace: {
    id: string;
    name: string;
    slug: string;
    plan: string;
    planName: string;
    tokensUsed: number;
    monthlyTokenQuota: number;
    periodStart: string;
    createdAt: string;
  };
  members: Array<{
    userId: string;
    email: string;
    name: string;
    role: string;
    joinedAt: string;
  }>;
  plan: PlanInfo;
  myRole: "owner" | "admin" | "member";
}

export interface RuntimeInfo {
  demoMode?: boolean;
  ephemeralStorage?: boolean;
}

export interface WorkspaceMembership {
  id: string;
  name: string;
  slug: string;
  plan: string;
  planName: string;
  role: "owner" | "admin" | "member";
  tokensUsed: number;
  monthlyTokenQuota: number;
  memberCount: number;
}

export interface WorkspaceList {
  activeWorkspaceId: string;
  items: WorkspaceMembership[];
}

export interface AdminOverview {
  users: number;
  activeUsers7d: number;
  conversations: number;
  messages: number;
  tokensThisMonth: number;
  requestsThisMonth: number;
  errors24h: number;
  byProvider: Array<{ provider: string; tokens: number; requests: number }>;
  daily: Array<{ day: string; tokens: number; requests: number }>;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  plan: string;
  createdAt: string;
  lastLoginAt: string | null;
  workspace: { id: string; name: string; tokensUsed: number; monthlyTokenQuota: number } | null;
}

export interface AuditEntry {
  id: string;
  actorEmail: string | null;
  action: string;
  target: string | null;
  ip: string | null;
  meta: Record<string, unknown>;
  createdAt: string;
}

export type StreamEvent =
  | { type: "meta"; conversationId: string | null; userMessageId: string }
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | { type: "error"; message: string }
  | { type: "done"; stopReason?: string; inputTokens?: number; outputTokens?: number };

export interface ApiError {
  code: string;
  message: string;
  details?: Array<{ path: string; message: string }>;
  requestId?: string;
}

export interface FilterRuleModel {
  id: string;
  label: string;
  pattern: string;
  flags: string;
  replacement: string;
  action: "replace" | "block";
  scope: "input" | "output" | "both";
  enabled: boolean;
}

export interface FilterScopeModel {
  enabled: boolean;
  blockedWords: string[];
  blockMessage: string;
  rules: FilterRuleModel[];
}

export interface RuntimeSettings {
  prompts: { systemPrompt: string };
  generation: {
    temperature: number | null;
    maxTokens: number | null;
    thinking: boolean | null;
    disableExternalProviders: boolean;
  };
  filters: { input: FilterScopeModel; output: FilterScopeModel };
  model: { provider: string; model: string; label: string };
  access: { registrationOpen: boolean; maintenance: { enabled: boolean; message: string } };
  announcement: { enabled: boolean; text: string };
}

export interface RuntimeSettingsResponse {
  settings: RuntimeSettings;
  defaults: RuntimeSettings;
  updatedAt: string | null;
  updatedByEmail: string | null;
}

export interface PublicUiSettings {
  announcement: { enabled: boolean; text: string };
  maintenance: { enabled: boolean };
  registrationOpen: boolean;
  modelLabel: string;
}
