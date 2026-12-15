import { z } from "zod";

/** بازبینی فیلترها و تنظیمات زمان‌اجرا در فایل جدا برای خوانایی بیشتر */
const filterRuleSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    label: z.string().trim().max(120).default(""),
    pattern: z.string().max(600),
    flags: z.string().trim().max(8).default("gi"),
    replacement: z.string().max(600).default(""),
    action: z.enum(["replace", "block"]).default("replace"),
    scope: z.enum(["input", "output", "both"]).default("both"),
    enabled: z.boolean().default(true),
  })
  .strict();

const filterScopeSchema = z
  .object({
    enabled: z.boolean().optional(),
    blockedWords: z.array(z.string().trim().min(1).max(120)).max(1000).optional(),
    blockMessage: z.string().trim().max(500).optional(),
    rules: z.array(filterRuleSchema).max(200).optional(),
  })
  .strict();

export const runtimeSettingsPatchSchema = z
  .object({
    prompts: z
      .object({
        systemPrompt: z.string().max(20_000).optional(),
      })
      .strict()
      .optional(),
    generation: z
      .object({
        temperature: z.number().min(0).max(1).nullable().optional(),
        maxTokens: z.number().int().min(64).max(32_000).nullable().optional(),
        thinking: z.boolean().nullable().optional(),
        disableExternalProviders: z.boolean().optional(),
      })
      .strict()
      .optional(),
    filters: z
      .object({
        input: filterScopeSchema.optional(),
        output: filterScopeSchema.optional(),
      })
      .strict()
      .optional(),
    model: z
      .object({
        provider: z.enum(["demo", "local", "anthropic", "openai", "google", "openrouter"]).optional(),
        model: z.string().trim().min(1).max(120).optional(),
        label: z.string().trim().min(1).max(80).optional(),
      })
      .strict()
      .optional(),
    access: z
      .object({
        registrationOpen: z.boolean().optional(),
        maintenance: z
          .object({
            enabled: z.boolean().optional(),
            message: z.string().trim().max(500).optional(),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
    announcement: z
      .object({
        enabled: z.boolean().optional(),
        text: z.string().trim().max(500).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
