import { DEFAULT_SYSTEM_PROMPT } from "./providers";
import type { Conversation, Settings } from "./types";

const CONV_KEY = "rayan.conversations.v1";
const SETTINGS_KEY = "rayan.settings.v1";
const ACTIVE_KEY = "rayan.active.v1";

export const DEFAULT_SETTINGS: Settings = {
  provider: "demo",
  model: "rayan-demo-1",
  apiKeys: {},
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  temperature: 0.7,
  maxTokens: 4096,
  streaming: true,
  thinking: false,
};

export function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function loadConversations(): Conversation[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CONV_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Conversation[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((c) => c && typeof c.id === "string" && Array.isArray(c.messages));
  } catch {
    return [];
  }
}

export function saveConversations(conversations: Conversation[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CONV_KEY, JSON.stringify(conversations));
  } catch {
    /* quota exceeded — ignore */
  }
}

export function loadSettings(): Settings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      apiKeys: { ...DEFAULT_SETTINGS.apiKeys, ...(parsed.apiKeys ?? {}) },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Settings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
}

export function loadActiveId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

export function saveActiveId(id: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (id) window.localStorage.setItem(ACTIVE_KEY, id);
    else window.localStorage.removeItem(ACTIVE_KEY);
  } catch {
    /* ignore */
  }
}

export function newConversation(): Conversation {
  const now = Date.now();
  return {
    id: uid(),
    title: "گفت‌وگوی جدید",
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function deriveTitle(text: string): string {
  const clean = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`~\-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "گفت‌وگوی جدید";
  const words = clean.split(" ").slice(0, 7).join(" ");
  return words.length > 44 ? words.slice(0, 44).trim() + "…" : words;
}

/** فایل‌ها را به پیوست قابل ارسال تبدیل می‌کند */
export async function fileToAttachment(file: File): Promise<{
  name: string;
  mime: string;
  size: number;
  content: string;
  isImage: boolean;
}> {
  const mime = file.type || "";
  const isImage = mime.startsWith("image/");
  const textLike =
    mime.startsWith("text/") ||
    mime === "application/json" ||
    mime === "application/xml" ||
    /\.(md|txt|json|js|ts|tsx|jsx|py|java|c|cpp|h|cs|go|rs|rb|php|html|css|scss|sql|yml|yaml|toml|sh|xml|csv|log)$/i.test(
      file.name,
    );

  if (isImage) {
    const content = await readAsDataURL(file);
    return { name: file.name, mime, size: file.size, content, isImage: true };
  }
  if (textLike) {
    const content = await file.text();
    return { name: file.name, mime: mime || "text/plain", size: file.size, content, isImage: false };
  }
  const content = await file.text().catch(() => "");
  return {
    name: file.name,
    mime: mime || "application/octet-stream",
    size: file.size,
    content: content || "(محتوای این فایل قابل خواندن به‌صورت متنی نیست)",
    isImage: false,
  };
}

function readAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("خواندن فایل ناموفق بود"));
    reader.readAsDataURL(file);
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
