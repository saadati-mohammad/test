import type { DbClient } from "../db/index.js";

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

export async function recordUsage(
  db: DbClient,
  entry: {
    userId: string;
    workspaceId: string;
    conversationId?: string | null;
    provider: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    latencyMs: number;
    error?: string | null;
  },
): Promise<void> {
  const total = entry.inputTokens + entry.outputTokens;
  await db.query(
    `INSERT INTO usage_events (user_id, workspace_id, conversation_id, provider, model, input_tokens, output_tokens, latency_ms, error)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      entry.userId,
      entry.workspaceId,
      entry.conversationId ?? null,
      entry.provider,
      entry.model,
      entry.inputTokens,
      entry.outputTokens,
      entry.latencyMs,
      entry.error ?? null,
    ],
  );
  if (total > 0 && !entry.error) {
    await db.query(
      `UPDATE workspaces
          SET tokens_used_this_period = CASE
                WHEN date_trunc('month', quota_period_start) < date_trunc('month', now())
                  THEN $2
                ELSE tokens_used_this_period + $2
              END,
              quota_period_start = CASE
                WHEN date_trunc('month', quota_period_start) < date_trunc('month', now())
                  THEN date_trunc('month', now())
                ELSE quota_period_start
              END
        WHERE id = $1`,
      [entry.workspaceId, total],
    );
  }
}

export async function getUsageSummary(
  db: DbClient,
  userId: string,
  workspaceId: string,
): Promise<UsageSummary> {
  const ws = await db.query<{
    tokens_used_this_period: string;
    monthly_token_quota: string;
    quota_period_start: Date;
  }>(`SELECT tokens_used_this_period, monthly_token_quota, quota_period_start FROM workspaces WHERE id = $1`, [
    workspaceId,
  ]);

  const byProvider = await db.query<{ provider: string; tokens: string; requests: string }>(
    `SELECT provider, SUM(input_tokens + output_tokens) AS tokens, COUNT(*) AS requests
       FROM usage_events
      WHERE workspace_id = $1 AND created_at >= date_trunc('month', now())
      GROUP BY provider ORDER BY tokens DESC`,
    [workspaceId],
  );

  const recent = await db.query<{
    id: string;
    provider: string;
    model: string;
    input_tokens: number;
    output_tokens: number;
    latency_ms: number;
    created_at: Date;
  }>(
    `SELECT id, provider, model, input_tokens, output_tokens, latency_ms, created_at
       FROM usage_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT 25`,
    [userId],
  );

  const w = ws.rows[0];
  return {
    tokensUsed: Number(w?.tokens_used_this_period ?? 0),
    monthlyTokenQuota: Number(w?.monthly_token_quota ?? 0),
    periodStart: w?.quota_period_start ? new Date(w.quota_period_start).toISOString() : new Date().toISOString(),
    byProvider: byProvider.rows.map((r) => ({
      provider: r.provider,
      tokens: Number(r.tokens),
      requests: Number(r.requests),
    })),
    recent: recent.rows.map((r) => ({
      id: r.id,
      provider: r.provider,
      model: r.model,
      inputTokens: r.input_tokens,
      outputTokens: r.output_tokens,
      latencyMs: r.latency_ms,
      createdAt: new Date(r.created_at).toISOString(),
    })),
  };
}
