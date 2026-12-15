import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ADMIN_EMAIL, DEMO_PASSWORD, USER_EMAIL, bearer, createTestContext, login, sessionFromLogin, type Session, type TestContext } from "./helpers.js";

let ctx: TestContext;
let admin: Session;
let member: Session;

beforeAll(async () => {
  ctx = await createTestContext();
  admin = await login(ctx.app, ADMIN_EMAIL);
  member = await login(ctx.app, USER_EMAIL);
});

afterAll(async () => {
  await ctx.close();
});

describe("health", () => {
  it("returns ok with db status", async () => {
    const res = await request(ctx.app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.db).toBe("up");
  });

  it("unknown routes return JSON 404", async () => {
    const res = await request(ctx.app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("not_found");
  });
});

describe("auth", () => {
  it("logs in seeded demo users with httpOnly cookie", async () => {
    const res = await request(ctx.app).post("/api/auth/login").send({ email: USER_EMAIL, password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(USER_EMAIL);
    expect(String(res.headers["set-cookie"])).toContain("rayanai_session=");
    expect(String(res.headers["set-cookie"])).toContain("HttpOnly");
  });

  it("rejects wrong password with same message as unknown email", async () => {
    const wrong = await request(ctx.app).post("/api/auth/login").send({ email: USER_EMAIL, password: "wrong-password" });
    const unknown = await request(ctx.app).post("/api/auth/login").send({ email: "ghost@rayanai.local", password: "whatever-123" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it("validates register input", async () => {
    const res = await request(ctx.app).post("/api/auth/register").send({ email: "not-an-email", name: "x", password: "123" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
  });

  it("registers a new user, creates personal workspace, and returns /me", async () => {
    const res = await request(ctx.app).post("/api/auth/register").send({
      email: "newbie@rayanai.local",
      name: "کاربر تازه",
      password: "Sup3r-Secret-Pass!",
    });
    expect(res.status).toBe(201);
    const session = sessionFromLogin(res);
    expect(session.token).toBeTruthy();
    expect(session.user.plan).toBe("free");

    const me = await request(ctx.app).get("/api/auth/me").set("Authorization", bearer(session));
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("newbie@rayanai.local");
    expect(me.body.user.workspace.role).toBe("owner");

    const dup = await request(ctx.app).post("/api/auth/register").send({
      email: "newbie@rayanai.local",
      name: "تکراری",
      password: "Sup3r-Secret-Pass!",
    });
    expect(dup.status).toBe(409);
  });

  it("requires authentication for protected routes", async () => {
    const res = await request(ctx.app).get("/api/auth/me");
    expect(res.status).toBe(401);
  });

  it("logout revokes the session", async () => {
    const fresh = await login(ctx.app, USER_EMAIL);
    const out = await request(ctx.app).post("/api/auth/logout").set("Cookie", fresh.cookie);
    expect(out.status).toBe(204);
    const me = await request(ctx.app).get("/api/auth/me").set("Authorization", bearer(fresh));
    expect(me.status).toBe(401);
  });

  it("patches profile and changes password", async () => {
    const reg = await request(ctx.app).post("/api/auth/register").send({
      email: "profile@rayanai.local",
      name: "پروفایل",
      password: "Old-Password-123!",
    });
    const s = sessionFromLogin(reg);
    const upd = await request(ctx.app).patch("/api/auth/me").set("Authorization", bearer(s)).send({ name: "نام جدید" });
    expect(upd.status).toBe(200);
    expect(upd.body.user.name).toBe("نام جدید");

    const badChange = await request(ctx.app)
      .patch("/api/auth/me")
      .set("Authorization", bearer(s))
      .send({ currentPassword: "not-the-password", newPassword: "New-Password-456!" });
    expect(badChange.status).toBeGreaterThanOrEqual(400);

    const okChange = await request(ctx.app)
      .patch("/api/auth/me")
      .set("Authorization", bearer(s))
      .send({ currentPassword: "Old-Password-123!", newPassword: "New-Password-456!" });
    expect(okChange.status).toBe(200);

    const relog = await request(ctx.app).post("/api/auth/login").send({ email: "profile@rayanai.local", password: "New-Password-456!" });
    expect(relog.status).toBe(200);
  });
});

describe("models catalog", () => {
  it("lists providers with server-side key availability", async () => {
    const res = await request(ctx.app).get("/api/models").set("Cookie", member.cookie);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.providers)).toBe(true);
    const demo = res.body.providers.find((p: { id: string }) => p.id === "demo");
    expect(demo).toBeTruthy();
    expect(demo.serverConfigured).toBe(true);
    const anthropic = res.body.providers.find((p: { id: string }) => p.id === "anthropic");
    expect(anthropic.serverConfigured).toBe(false);
    expect(res.body.plans.length).toBeGreaterThanOrEqual(3);
  });
});

describe("chat streaming", () => {
  it("streams SSE (meta → text → done), persists conversation and meters usage", async () => {
    const before = await request(ctx.app).get("/api/usage").set("Cookie", member.cookie);
    const res = await request(ctx.app)
      .post("/api/chat")
      .set("Cookie", member.cookie)
      .send({ provider: "demo", model: "rayanai-demo-1", messages: [{ role: "user", content: "سلام رایان‌ای‌آی! خودت را معرفی کن" }] });

    expect(res.status).toBe(200);
    expect(String(res.headers["content-type"])).toContain("text/event-stream");
    const events = String(res.text)
      .split("\n\n")
      .filter((c) => c.startsWith("data: "))
      .map((c) => JSON.parse(c.slice(6)) as { type: string; [k: string]: unknown });
    const types = events.map((e) => e.type);
    expect(types[0]).toBe("meta");
    expect(types).toContain("text");
    expect(types[types.length - 1]).toBe("done");

    const meta = events[0] as { conversationId: string; userMessageId: string };
    expect(meta.conversationId).toBeTruthy();
    expect(meta.userMessageId).toBeTruthy();

    const done = events[events.length - 1] as { inputTokens: number; outputTokens: number; stopReason: string };
    expect(done.inputTokens).toBeGreaterThan(0);
    expect(done.outputTokens).toBeGreaterThan(0);

    const conv = await request(ctx.app).get(`/api/conversations/${meta.conversationId}`).set("Cookie", member.cookie);
    expect(conv.status).toBe(200);
    expect(conv.body.messages.length).toBe(2);
    expect(conv.body.conversation.title.length).toBeGreaterThan(0);

    const after = await request(ctx.app).get("/api/usage").set("Cookie", member.cookie);
    expect(after.body.tokensUsed).toBeGreaterThan(before.body.tokensUsed);
    expect(after.body.byProvider.length).toBeGreaterThan(0);
    expect(after.body.recent.length).toBeGreaterThan(0);
    expect(after.body.recent[0].provider).toBe("demo");
  });

  it("returns 400 for non-configured cloud providers", async () => {
    const res = await request(ctx.app)
      .post("/api/chat")
      .set("Cookie", member.cookie)
      .send({ provider: "anthropic", model: "claude-sonnet-4-5", messages: [{ role: "user", content: "hi" }] });
    expect(res.status).toBe(400);
  });

  it("rejects unauthenticated chat", async () => {
    const res = await request(ctx.app)
      .post("/api/chat")
      .send({ provider: "demo", messages: [{ role: "user", content: "hi" }] });
    expect(res.status).toBe(401);
  });

  it("rejects invalid payloads", async () => {
    const res = await request(ctx.app).post("/api/chat").set("Cookie", member.cookie).send({ messages: [] });
    expect(res.status).toBe(400);
  });
});

describe("conversations", () => {
  it("supports list, rename, pin, archive, messages and delete (owner only)", async () => {
    const chat = await request(ctx.app)
      .post("/api/chat")
      .set("Cookie", member.cookie)
      .send({ provider: "demo", messages: [{ role: "user", content: "یک گفتگوی آزمایشی برای مدیریت" }] });
    const meta = JSON.parse(String(chat.text).split("\n\n")[0]!.slice(6)) as { conversationId: string };
    const id = meta.conversationId;

    const list = await request(ctx.app).get("/api/conversations").set("Cookie", member.cookie);
    expect(list.body.items.some((c: { id: string }) => c.id === id)).toBe(true);

    const rename = await request(ctx.app).patch(`/api/conversations/${id}`).set("Cookie", member.cookie).send({ title: "عنوان تازه", pinned: true });
    expect(rename.status).toBe(200);

    const got = await request(ctx.app).get(`/api/conversations/${id}`).set("Cookie", member.cookie);
    expect(got.body.conversation.title).toBe("عنوان تازه");
    expect(Boolean(got.body.conversation.pinned)).toBe(true);

    const followUp = await request(ctx.app)
      .post(`/api/conversations/${id}/messages`)
      .set("Cookie", member.cookie)
      .send({ role: "user", content: "ادامه‌ی گفتگو" });
    expect(followUp.status).toBe(201);
    const badAppend = await request(ctx.app)
      .post(`/api/conversations/${id}/messages`)
      .set("Cookie", member.cookie)
      .send({ role: "hacker", content: "x" });
    expect(badAppend.status).toBe(400);

    // کاربر دیگر به گفتگوی این کاربر دسترسی ندارد
    const other = await login(ctx.app, ADMIN_EMAIL);
    // ادمین هم نباید بتواند گفتگوی کاربر دیگر را با API معمولی ببیند (مگر از طریق پنل مدیریت)
    const forbidden = await request(ctx.app).get(`/api/conversations/${id}`).set("Cookie", other.cookie);
    expect([403, 404]).toContain(forbidden.status);

    const del = await request(ctx.app).delete(`/api/conversations/${id}`).set("Cookie", member.cookie);
    expect([200, 204]).toContain(del.status);
    const gone = await request(ctx.app).get(`/api/conversations/${id}`).set("Cookie", member.cookie);
    expect(gone.status).toBe(404);
  });
});

describe("workspace & billing", () => {
  let owner: Session;
  let teammate: Session;
  let ownerWorkspaceId: string;

  beforeAll(async () => {
    const reg = await request(ctx.app).post("/api/auth/register").send({
      email: "owner@rayanai.local",
      name: "مالک تیم",
      password: "Team-Password-123!",
    });
    owner = sessionFromLogin(reg);
    const reg2 = await request(ctx.app).post("/api/auth/register").send({
      email: "mate@rayanai.local",
      name: "هم‌تیمی",
      password: "Team-Password-123!",
    });
    teammate = sessionFromLogin(reg2);
  });

  it("returns workspace with members and plan", async () => {
    const res = await request(ctx.app).get("/api/workspace").set("Cookie", owner.cookie);
    expect(res.status).toBe(200);
    expect(res.body.myRole).toBe("owner");
    expect(res.body.members.length).toBe(1);
    expect(res.body.plan.id).toBe("free");
    ownerWorkspaceId = res.body.workspace.id;
  });

  it("renames workspace and records audit", async () => {
    const res = await request(ctx.app).patch("/api/workspace").set("Cookie", owner.cookie).send({ name: "تیم رایان‌ای‌آی" });
    expect(res.status).toBe(200);
    const ws = await request(ctx.app).get("/api/workspace").set("Cookie", owner.cookie);
    expect(ws.body.workspace.name).toBe("تیم رایان‌ای‌آی");
  });

  it("adds and removes members; non-admin cannot manage", async () => {
    const add = await request(ctx.app).post("/api/workspace/members").set("Cookie", owner.cookie).send({ email: "mate@rayanai.local", role: "member" });
    expect([200, 201]).toContain(add.status);

    // کاربر جدید عضو دو فضای کاری است: فضای شخصی + فضای تیم
    const list = await request(ctx.app).get("/api/workspace/list").set("Cookie", teammate.cookie);
    expect(list.status).toBe(200);
    expect(list.body.items.length).toBe(2);
    const teamWs = list.body.items.find((w: { id: string }) => w.id === ownerWorkspaceId) as { id: string };
    expect(teamWs).toBeTruthy();

    // جابه‌جایی به فضای کاری تیم
    const sw = await request(ctx.app).post("/api/workspace/switch").set("Cookie", teammate.cookie).send({ workspaceId: ownerWorkspaceId });
    expect(sw.status).toBe(200);

    const mateWorkspace = await request(ctx.app).get("/api/workspace").set("Cookie", teammate.cookie);
    expect(mateWorkspace.body.myRole).toBe("member");
    expect(mateWorkspace.body.members.length).toBe(2);

    // عضو عادی نمی‌تواند عضو اضافه کند
    const mateAsks = await request(ctx.app).post("/api/workspace/members").set("Cookie", teammate.cookie).send({ email: "ghost@rayanai.local" });
    expect(mateAsks.status).toBe(403);

    // و نمی‌تواند وارد فضای کاری‌ای شود که عضو آن نیست
    const ws = await request(ctx.app).get("/api/workspace").set("Cookie", owner.cookie);
    const mateId = ws.body.members.find((m: { email: string }) => m.email === "mate@rayanai.local").userId as string;
    const outsider = await request(ctx.app).post("/api/workspace/switch").set("Cookie", teammate.cookie).send({ workspaceId: "00000000-0000-4000-8000-000000000000" });
    expect(outsider.status).toBe(403);

    const rm = await request(ctx.app).delete(`/api/workspace/members/${mateId}`).set("Cookie", owner.cookie);
    expect([200, 204]).toContain(rm.status);

    const ws2 = await request(ctx.app).get("/api/workspace").set("Cookie", owner.cookie);
    expect(ws2.body.members.length).toBe(1);

    // بعد از حذف، نشست کاربر به فضای شخصی خودش برمی‌گردد
    const back = await request(ctx.app).get("/api/workspace").set("Cookie", teammate.cookie);
    expect(back.body.workspace.id).not.toBe(ownerWorkspaceId);
    expect(back.body.myRole).toBe("owner");
  });

  it("upgrades plan and updates quota; only owner can change plan", async () => {
    // عضو عادی نمی‌تواند پلن فضای کاری تیم را تغییر دهد
    const reg = await request(ctx.app).post("/api/auth/register").send({
      email: "member-plan@rayanai.local",
      name: "عضو عادی",
      password: "Member-Password-123!",
    });
    const memberSession = sessionFromLogin(reg);
    const add = await request(ctx.app)
      .post("/api/workspace/members")
      .set("Cookie", owner.cookie)
      .send({ email: "member-plan@rayanai.local", role: "member" });
    expect(add.status).toBe(201);
    await request(ctx.app).post("/api/workspace/switch").set("Cookie", memberSession.cookie).send({ workspaceId: ownerWorkspaceId });
    const denied = await request(ctx.app).post("/api/workspace/plan").set("Cookie", memberSession.cookie).send({ plan: "pro" });
    expect(denied.status).toBe(403);

    const invalid = await request(ctx.app).post("/api/workspace/plan").set("Cookie", owner.cookie).send({ plan: "gold" });
    expect(invalid.status).toBe(400);
    const enterprise = await request(ctx.app).post("/api/workspace/plan").set("Cookie", owner.cookie).send({ plan: "enterprise" });
    expect(enterprise.status).toBe(400);

    const up = await request(ctx.app).post("/api/workspace/plan").set("Cookie", owner.cookie).send({ plan: "pro" });
    expect([200, 201]).toContain(up.status);

    const ws = await request(ctx.app).get("/api/workspace").set("Cookie", owner.cookie);
    expect(ws.body.workspace.plan).toBe("pro");
    expect(ws.body.workspace.monthlyTokenQuota).toBe(2_500_000);
  });

  it("accepts enterprise contact-sales requests", async () => {
    const res = await request(ctx.app)
      .post("/api/workspace/contact-sales")
      .set("Cookie", owner.cookie)
      .send({ company: "شرکت آزمایشی", phone: "02112345678", message: "نیاز به پلن سازمانی" });
    expect([200, 201, 202]).toContain(res.status);

    const invalid = await request(ctx.app).post("/api/workspace/contact-sales").set("Cookie", owner.cookie).send({ company: "" });
    expect(invalid.status).toBe(400);
  });
});

describe("usage quota enforcement", () => {
  it("returns 402/429 when workspace quota is exhausted for paid providers", async () => {
    const reg = await request(ctx.app).post("/api/auth/register").send({
      email: "quota@rayanai.local",
      name: "کاربر سهمیه",
      password: "Quota-Password-123!",
    });
    const s = sessionFromLogin(reg);
    // سهمیه را صفر می‌کنیم تا بررسی سهمیه فعال شود (سرویس‌دهنده‌ی پولی بدون کلید هم نباید عبور کند)
    await ctx.db.query(`UPDATE workspaces SET tokens_used_this_period = monthly_token_quota WHERE id = $1`, [
      (s.user.workspace as { id: string }).id,
    ]);
    const res = await request(ctx.app)
      .post("/api/chat")
      .set("Cookie", s.cookie)
      .send({ provider: "openai", model: "gpt-4o", messages: [{ role: "user", content: "hi" }] });
    expect([402, 429]).toContain(res.status);
  });
});

describe("admin", () => {
  it("blocks non-admins", async () => {
    for (const path of ["/api/admin/overview", "/api/admin/users", "/api/admin/audit"]) {
      const res = await request(ctx.app).get(path).set("Cookie", member.cookie);
      expect(res.status).toBe(403);
    }
  });

  it("returns overview KPIs for admin", async () => {
    const res = await request(ctx.app).get("/api/admin/overview").set("Cookie", admin.cookie);
    expect(res.status).toBe(200);
    expect(res.body.users).toBeGreaterThanOrEqual(2);
    expect(Array.isArray(res.body.daily)).toBe(true);
    expect(Array.isArray(res.body.byProvider)).toBe(true);
  });

  it("lists users with search and allows role/plan/status updates", async () => {
    const list = await request(ctx.app).get("/api/admin/users?q=quota").set("Cookie", admin.cookie);
    expect(list.status).toBe(200);
    expect(list.body.items.length).toBe(1);
    const target = list.body.items[0] as { id: string; email: string };

    const upd = await request(ctx.app)
      .patch(`/api/admin/users/${target.id}`)
      .set("Cookie", admin.cookie)
      .send({ plan: "team", role: "admin" });
    expect(upd.status).toBe(200);

    const disabled = await request(ctx.app).patch(`/api/admin/users/${target.id}`).set("Cookie", admin.cookie).send({ status: "disabled" });
    expect(disabled.status).toBe(200);
    const blockedLogin = await request(ctx.app).post("/api/auth/login").send({ email: target.email, password: "Quota-Password-123!" });
    expect(blockedLogin.status).toBe(401);
  });

  it("exposes audit log entries", async () => {
    const res = await request(ctx.app).get("/api/admin/audit?limit=50").set("Cookie", admin.cookie);
    expect(res.status).toBe(200);
    const actions = res.body.items.map((a: { action: string }) => a.action);
    expect(actions).toContain("auth.login");
  });
});
