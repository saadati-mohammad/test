import { randomUUID } from "node:crypto";
import type { DbClient } from "../db/index.js";
import { notFound } from "../http/errors.js";
import type { Attachment } from "../ai/types.js";

export interface ConversationRow {
  id: string;
  user_id: string;
  workspace_id: string;
  title: string;
  model: string;
  provider: string;
  pinned: boolean;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  message_count?: number;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  model: string | null;
  provider: string | null;
  stop_reason: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  latency_ms: number | null;
  attachments: Attachment[];
  created_at: string;
}

function iso(v: unknown): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

function serializeConversation(row: ConversationRow) {
  return {
    id: row.id,
    title: row.title,
    model: row.model,
    provider: row.provider,
    pinned: row.pinned,
    archived: Boolean(row.archived_at),
    messageCount: row.message_count ?? 0,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function serializeMessage(row: MessageRow) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    model: row.model,
    provider: row.provider,
    stopReason: row.stop_reason,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    latencyMs: row.latency_ms,
    attachments: row.attachments ?? [],
    createdAt: iso(row.created_at),
  };
}

export class ConversationService {
  constructor(private readonly db: DbClient) {}

  async list(userId: string, opts: { query?: string; archived?: boolean; limit: number; offset: number }) {
    const params: unknown[] = [userId];
    const where: string[] = ["user_id = $1"];
    if (opts.archived === true) where.push("archived_at IS NOT NULL");
    else if (opts.archived === false) where.push("archived_at IS NULL");
    if (opts.query) {
      params.push(`%${opts.query.replace(/[%_]/g, (m) => "\\" + m)}%`);
      where.push(`(title ILIKE $${params.length} OR EXISTS (
        SELECT 1 FROM messages m WHERE m.conversation_id = conversations.id AND m.content ILIKE $${params.length}
      ))`);
    }
    const whereSql = where.join(" AND ");
    const total = await this.db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM conversations WHERE ${whereSql}`,
      params,
    );
    params.push(opts.limit, opts.offset);
    const { rows } = await this.db.query<ConversationRow>(
      `SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
         FROM conversations c
        WHERE ${whereSql}
        ORDER BY pinned DESC, updated_at DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return {
      items: rows.map(serializeConversation),
      total: Number(total.rows[0]?.count ?? 0),
    };
  }

  async getOwned(userId: string, id: string) {
    const { rows } = await this.db.query<ConversationRow>(
      `SELECT * FROM conversations WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    const row = rows[0];
    if (!row) throw notFound("گفت‌وگو پیدا نشد");
    return row;
  }

  async getWithMessages(userId: string, id: string) {
    const conv = await this.getOwned(userId, id);
    const { rows } = await this.db.query<MessageRow>(
      `SELECT * FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC, id ASC`,
      [id],
    );
    return {
      conversation: serializeConversation({ ...conv, message_count: rows.length }),
      messages: rows.map(serializeMessage),
    };
  }

  async create(userId: string, workspaceId: string, input: { title?: string; provider?: string; model?: string }) {
    const id = randomUUID();
    const { rows } = await this.db.query<ConversationRow>(
      `INSERT INTO conversations (id, user_id, workspace_id, title, provider, model)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [id, userId, workspaceId, input.title ?? "گفت‌وگوی جدید", input.provider ?? "demo", input.model ?? "rayanai-demo-1"],
    );
    return serializeConversation(rows[0]!);
  }

  async update(
    userId: string,
    id: string,
    patch: { title?: string; pinned?: boolean; archived?: boolean; provider?: string; model?: string },
  ) {
    await this.getOwned(userId, id);
    const sets: string[] = [];
    const params: unknown[] = [id, userId];
    const add = (col: string, val: unknown) => {
      params.push(val);
      sets.push(`${col} = $${params.length}`);
    };
    if (patch.title !== undefined) add("title", patch.title);
    if (patch.pinned !== undefined) add("pinned", patch.pinned);
    if (patch.archived !== undefined) add("archived_at", patch.archived ? new Date() : null);
    if (patch.provider !== undefined) add("provider", patch.provider);
    if (patch.model !== undefined) add("model", patch.model);
    if (sets.length === 0) return serializeConversation(await this.getOwned(userId, id));
    sets.push("updated_at = now()");
    const { rows } = await this.db.query<ConversationRow>(
      `UPDATE conversations SET ${sets.join(", ")} WHERE id = $1 AND user_id = $2 RETURNING *`,
      params,
    );
    return serializeConversation(rows[0]!);
  }

  async remove(userId: string, id: string) {
    await this.getOwned(userId, id);
    await this.db.query(`DELETE FROM conversations WHERE id = $1 AND user_id = $2`, [id, userId]);
  }

  async appendMessage(
    conversationId: string,
    msg: {
      role: "user" | "assistant";
      content: string;
      model?: string | null;
      provider?: string | null;
      attachments?: Attachment[];
      stopReason?: string | null;
      inputTokens?: number | null;
      outputTokens?: number | null;
      latencyMs?: number | null;
    },
  ) {
    const id = randomUUID();
    const { rows } = await this.db.query<MessageRow>(
      `INSERT INTO messages (id, conversation_id, role, content, model, provider, attachments, stop_reason, input_tokens, output_tokens, latency_ms)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11) RETURNING *`,
      [
        id,
        conversationId,
        msg.role,
        msg.content,
        msg.model ?? null,
        msg.provider ?? null,
        JSON.stringify(msg.attachments ?? []),
        msg.stopReason ?? null,
        msg.inputTokens ?? null,
        msg.outputTokens ?? null,
        msg.latencyMs ?? null,
      ],
    );
    await this.db.query(`UPDATE conversations SET updated_at = now() WHERE id = $1`, [conversationId]);
    return serializeMessage(rows[0]!);
  }

  async touchTitleIfDefault(userId: string, id: string, title: string) {
    await this.db.query(
      `UPDATE conversations SET title = $3
        WHERE id = $1 AND user_id = $2 AND (title = 'گفت‌وگوی جدید' OR title = '')`,
      [id, userId, title.slice(0, 200)],
    );
  }

  async messagesForModel(conversationId: string, limit = 60) {
    const { rows } = await this.db.query<MessageRow>(
      `SELECT * FROM (SELECT * FROM messages WHERE conversation_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2) t
       ORDER BY created_at ASC, id ASC`,
      [conversationId, limit],
    );
    return rows.map(serializeMessage);
  }
}

export function deriveTitle(text: string): string {
  const clean = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`~-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "گفت‌وگوی جدید";
  const words = clean.split(" ").slice(0, 7).join(" ");
  return words.length > 44 ? words.slice(0, 44).trim() + "…" : words;
}
