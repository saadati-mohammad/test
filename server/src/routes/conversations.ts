import { Router } from "express";
import { z } from "zod";
import type { DbClient } from "../db/index.js";
import { requireAuth } from "../http/context.js";
import { badRequest } from "../http/errors.js";
import { parseOrThrow, conversationCreateSchema, conversationUpdateSchema } from "../http/validation.js";
import { ConversationService } from "../services/conversations.js";

const listQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  archived: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export function createConversationsRouter(db: DbClient): Router {
  const router = Router();
  const service = new ConversationService(db);

  router.get("/", async (req, res) => {
    const user = requireAuth(req);
    const q = parseOrThrow(listQuerySchema, req.query);
    const result = await service.list(user.id, {
      query: q.q,
      archived: q.archived === undefined ? false : q.archived === "true",
      limit: q.limit,
      offset: q.offset,
    });
    res.json(result);
  });

  router.post("/", async (req, res) => {
    const user = requireAuth(req);
    const body = parseOrThrow(conversationCreateSchema, req.body ?? {});
    const conv = await service.create(user.id, user.workspaceId, { title: body.title });
    res.status(201).json({ conversation: conv });
  });

  router.get("/:id", async (req, res) => {
    const user = requireAuth(req);
    const id = String(req.params["id"]);
    const data = await service.getWithMessages(user.id, id);
    res.json(data);
  });

  router.patch("/:id", async (req, res) => {
    const user = requireAuth(req);
    const id = String(req.params["id"]);
    const body = parseOrThrow(conversationUpdateSchema, req.body ?? {});
    const conv = await service.update(user.id, id, body);
    res.json({ conversation: conv });
  });

  router.delete("/:id", async (req, res) => {
    const user = requireAuth(req);
    const id = String(req.params["id"]);
    await service.remove(user.id, id);
    res.status(204).end();
  });

  router.post("/:id/messages", async (req, res) => {
    // افزودن دستی پیام (مثلاً برای import) — مسیر اصلی چت از /api/chat است
    const user = requireAuth(req);
    const id = String(req.params["id"]);
    const body = req.body as { role?: string; content?: string };
    if (body.role !== "user" && body.role !== "assistant") throw badRequest("نقش پیام نامعتبر است");
    await service.getOwned(user.id, id);
    const msg = await service.appendMessage(id, {
      role: body.role,
      content: typeof body.content === "string" ? body.content.slice(0, 100_000) : "",
    });
    res.status(201).json({ message: msg });
  });

  return router;
}
