import { z } from "zod";
import { HttpError } from "./errors.js";

export const idSchema = z.string().uuid();

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email("ایمیل معتبر وارد کن").max(320),
  name: z.string().trim().min(2, "نام باید حداقل ۲ کاراکتر باشد").max(120),
  password: z.string().min(8, "رمز عبور باید حداقل ۸ کاراکتر باشد").max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("ایمیل معتبر وارد کن"),
  password: z.string().min(1, "رمز عبور را وارد کن").max(128),
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  currentPassword: z.string().max(128).optional(),
  newPassword: z.string().min(8).max(128).optional(),
});

export const attachmentSchema = z.object({
  name: z.string().max(255),
  mime: z.string().max(120),
  size: z.number().int().min(0).max(10 * 1024 * 1024),
  content: z.string().max(2_000_000),
  isImage: z.boolean().optional(),
});

export const providerIdSchema = z.enum(["demo", "local", "anthropic", "openai", "google", "openrouter"]);

export const chatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(100_000),
  attachments: z.array(attachmentSchema).max(6).optional(),
});

export const chatRequestSchema = z.object({
  conversationId: idSchema.nullable().optional(),
  provider: providerIdSchema.default("demo"),
  model: z.string().trim().min(1).max(120).default("rayvana-demo-1"),
  messages: z.array(chatMessageSchema).min(1).max(200),
  temperature: z.number().min(0).max(1).default(0.7),
  maxTokens: z.number().int().min(64).max(32_000).default(4096),
  thinking: z.boolean().default(false),
});

export const conversationCreateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
});

export const conversationUpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  pinned: z.boolean().optional(),
  archived: z.boolean().optional(),
});

export const modelsRequestSchema = z.object({
  provider: providerIdSchema,
});

export const inviteMemberSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(["admin", "member"]).default("member"),
});

export const workspaceUpdateSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
});

export const planSchema = z.enum(["free", "pro", "team", "enterprise"]);

export const contactSalesSchema = z.object({
  company: z.string().trim().min(2, "نام شرکت را وارد کن").max(200),
  phone: z.string().trim().min(5, "شماره تماس معتبر وارد کن").max(40),
  message: z.string().trim().max(2000).optional().default(""),
});

/** فرم تماس صفحه‌ی لندینگ عمومی (بدون ورود) */
export const publicLeadSchema = contactSalesSchema.extend({
  name: z.string().trim().min(2, "نام و نام خانوادگی را وارد کن").max(120),
  email: z.string().trim().toLowerCase().email("ایمیل معتبر وارد کن").max(320),
});

export const adminUserUpdateSchema = z.object({
  role: z.enum(["admin", "member"]).optional(),
  status: z.enum(["active", "disabled"]).optional(),
  plan: planSchema.optional(),
  monthlyTokenQuota: z.number().int().min(0).max(100_000_000_000).optional(),
});

export function parseOrThrow<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const first = result.error.issues[0];
    const message = first?.message ?? "داده‌های ورودی نامعتبر است";
    const details = result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    throw new HttpError(400, "validation_error", message, details);
  }
  return result.data;
}
