import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ADMIN_EMAIL, DEMO_PASSWORD, createTestContext, login, type Session, type TestContext } from "./helpers.js";

let ctx: TestContext;
let admin: Session;

beforeAll(async () => {
  ctx = await createTestContext();
  admin = await login(ctx.app, ADMIN_EMAIL, DEMO_PASSWORD);
});

afterAll(async () => {
  await ctx.close();
});

describe("public landing API", () => {
  it("serves plans without authentication", async () => {
    const res = await request(ctx.app).get("/api/public/plans");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.plans)).toBe(true);
    expect(res.body.plans.map((p: { id: string }) => p.id)).toEqual(["free", "pro", "team", "enterprise"]);
  });

  it("serves capabilities without leaking server key configuration", async () => {
    const res = await request(ctx.app).get("/api/public/capabilities");
    expect(res.status).toBe(200);
    expect(res.body.providers.length).toBeGreaterThan(0);
    for (const p of res.body.providers) {
      expect(p).not.toHaveProperty("serverConfigured");
    }
  });

  it("accepts a public sales lead and records it in the audit log", async () => {
    const lead = await request(ctx.app).post("/api/public/contact-sales").send({
      name: "سارا محمدی",
      email: "Sara@Example.com",
      company: "شرکت نمونه",
      phone: "09121234567",
      message: "برای ۵۰ کاربر نیاز داریم",
    });
    expect(lead.status).toBe(201);
    expect(lead.body.ok).toBe(true);

    const audit = await request(ctx.app).get("/api/admin/audit?limit=50").set("Cookie", admin.cookie);
    expect(audit.status).toBe(200);
    const entry = audit.body.items.find((a: { action: string }) => a.action === "sales.lead.public");
    expect(entry).toBeTruthy();
    expect(entry.meta.email).toBe("sara@example.com");
    expect(entry.meta.company).toBe("شرکت نمونه");
    expect(entry.meta.message).toBe("برای ۵۰ کاربر نیاز داریم");
  });

  it("validates public lead input", async () => {
    const bad = await request(ctx.app).post("/api/public/contact-sales").send({ name: "x", email: "nope" });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("validation_error");
  });
});
